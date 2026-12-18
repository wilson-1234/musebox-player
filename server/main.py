"""
MuseBox 方案 A — Python FastAPI 個人主機跨裝置音樂串流與歌單同步伺服器
支援：
- 自動掃描本機音樂資料夾（預設讀取專案根目錄下的音樂資料夾，或透過環境變數 MUSEBOX_MUSIC_DIR 指定）
- 與前端一致的「創作者／語言」智慧分類與三層防重複機制
- 12 Bytes 檔案魔數偵測（自動校正副檔名為 .mp3 實為 MP4/WebM 的音檔 Content-Type）
- 完整 HTTP 206 Partial Content Range 串流（秒速快進／快退 10 秒與拖曳進度條）
- SQLite 持久化儲存自訂歌單順序、最愛、播放次數、手動分類與 .lrc 動態歌詞，跨 Windows 與 Android 即時同步！
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

AUDIO_EXTENSIONS = {
    ".mp3",
    ".flac",
    ".wav",
    ".m4a",
    ".aac",
    ".ogg",
    ".opus",
    ".webm",
    ".weba",
    ".oga",
    ".m4b",
}

DOWNLOADER_PREFIX = re.compile(
    r"^(?:yt1s\.com|y2mate\.com|ytmp3\.cc|savefrom\.net|loader\.to)\s*[-_]\s*",
    re.IGNORECASE,
)
NOISE_SUFFIXES = [
    re.compile(r"_(?:64|96|128|160|192|256|320)k$", re.IGNORECASE),
    re.compile(r"\s+[\(\（](?:[1-9]|[12]\d)[\)\）]$"),
    re.compile(
        r"\s*[\(\[（【](?:youtube|official\s*(?:music\s*)?(?:video|audio|mv|lyric\s*video)|mv|hd|hq|4k|lyrics?|動態歌詞\s*lyrics?|動態歌詞|歌詞版|歌词版|完整版|高音質|無劇情版|pinyin\s*lyrics?|audio|\d{3,4}p|\d{2,3}kbps)[\)\]）】]\s*",
        re.IGNORECASE,
    ),
]
INSTRUMENTAL_RE = re.compile(
    r"\b(?:instrumental|inst\.?|off\s*vocal|karaoke|bgm|piano\s*ver\.?|type\s*beat)\b|(?:純音樂|伴奏|無人聲|演奏版|配樂)",
    re.IGNORECASE,
)
GENERIC_BASENAME_RE = re.compile(
    r"^(?:videoplayback|audio|track|music|song|download|recording|untitled|file|output|stream)(?:\s*[\(\[\-_#（]?\s*\d+[\)\]）]?)?$",
    re.IGNORECASE,
)
KNOWN_JP_ARTISTS = {
    "yoasobi",
    "lisa",
    "aimer",
    "ado",
    "eve",
    "vaundy",
    "kenshi yonezu",
    "米津玄師",
    "king gnu",
    "radwimps",
    "one ok rock",
    "yorushika",
    "藤井風",
    "fujii kaze",
    "優里",
    "澤野弘之",
    "久石讓",
    "坂本龍一",
}


def resolve_default_music_dir() -> Path:
    env_dir = os.environ.get("MUSEBOX_MUSIC_DIR")
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    project_root = Path(__file__).resolve().parent.parent
    for candidate in sorted(project_root.glob("期末專題音樂整理*")):
        if candidate.is_dir():
            return candidate
    return project_root


MUSIC_DIR = resolve_default_music_dir()
DB_PATH = Path(__file__).resolve().parent / "musebox_server.db"


def sniff_audio_mime(file_path: Path) -> str:
    try:
        with file_path.open("rb") as f:
            head = f.read(12)
    except OSError:
        return "audio/mpeg"

    if len(head) >= 8 and head[4:8] == b"ftyp":
        return "audio/mp4"
    if len(head) >= 4:
        if head[:4] == b"\x1a\x45\xdf\xa3":
            return "audio/webm"
        if head[:4] == b"OggS":
            return "audio/ogg"
        if head[:4] == b"fLaC":
            return "audio/flac"
        if head[:4] == b"RIFF":
            return "audio/wav"
    if len(head) >= 3 and head[:3] == b"ID3":
        return "audio/mpeg"
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0:
        return "audio/mpeg"
    return "audio/mpeg"


def extract_artist_title(file_name: str) -> tuple[str, str]:
    base = Path(file_name).stem.strip()
    cleaned = DOWNLOADER_PREFIX.sub("", base)
    cleaned = re.sub(r"^\d{1,3}\s*[\.\-_]\s*", "", cleaned).strip()
    for pat in NOISE_SUFFIXES:
        cleaned = pat.sub(" ", cleaned).strip()
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()

    parts = re.split(r"\s+[-–—－]\s+|(?<=\S)[-–—－]\s+", cleaned)
    if len(parts) >= 2 and parts[0].strip() and parts[1].strip():
        return parts[0].strip(), " - ".join(p.strip() for p in parts[1:])

    m = re.match(r"^【([^】]{1,30})】\s*(.+)$", cleaned)
    if m:
        return m.group(1).strip(), m.group(2).strip()

    return "未知創作者", cleaned or base


def detect_language(title: str, artist: str, album: str = "") -> str:
    if INSTRUMENTAL_RE.search(f"{title} {album}"):
        return "instrumental"
    combined = f"{title} {artist} {album}"
    if re.search(r"[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]", combined):
        return "ko"
    if (
        re.search(r"[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\uFF66-\uFF9F々ヶ]", combined)
        or artist.strip().lower() in KNOWN_JP_ARTISTS
    ):
        return "ja"
    if re.search(r"[\u4E00-\u9FFF\u3400-\u4DBF]", combined):
        return "zh"
    if re.search(r"[\u0400-\u04FF\u0E00-\u0E7F\u0600-\u06FF\u1EA0-\u1EF9]", combined):
        return "other"
    if re.search(r"[A-Za-z]", combined):
        return "en"
    return "other"


def smart_dedupe_key(file_name: str) -> str:
    stem = Path(file_name).stem.strip()
    if GENERIC_BASENAME_RE.match(stem):
        return f"exact:{file_name.strip().lower()}"
    norm = re.sub(r"(?:\s+|_)[\(\（](?:[1-9]|[12]\d)[\)\）]$", "", stem)
    norm = DOWNLOADER_PREFIX.sub("", norm)
    for pat in NOISE_SUFFIXES:
        norm = pat.sub(" ", norm)
    norm = re.sub(r"[\s\-–—－_·•.,，。!！?？'’\"“”]+", " ", norm.lower()).strip()
    return f"smart:{norm}" if len(norm) >= 2 else f"exact:{file_name.strip().lower()}"


def init_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS track_overrides (
            id TEXT PRIMARY KEY,
            title TEXT,
            artist TEXT,
            album TEXT,
            language TEXT,
            lyrics TEXT,
            is_favorite INTEGER DEFAULT 0,
            play_count INTEGER DEFAULT 0,
            last_played_at INTEGER,
            is_deleted INTEGER DEFAULT 0
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            track_ids TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )
        """
    )
    conn.commit()
    return conn


db_conn = init_db()
TRACK_FILE_INDEX: Dict[str, Path] = {}
TRACK_CACHE: List[Dict[str, Any]] = []


def scan_music_directory() -> List[Dict[str, Any]]:
    global TRACK_FILE_INDEX, TRACK_CACHE
    TRACK_FILE_INDEX = {}
    tracks: List[Dict[str, Any]] = []

    if not MUSIC_DIR.exists():
        TRACK_CACHE = []
        return []

    overrides_rows = db_conn.execute("SELECT * FROM track_overrides").fetchall()
    overrides = {row["id"]: dict(row) for row in overrides_rows}

    seen_dedupe: set[str] = set()
    all_files: List[Path] = []
    for root, _, filenames in os.walk(MUSIC_DIR):
        for fname in filenames:
            p = Path(root) / fname
            if p.suffix.lower() in AUDIO_EXTENSIONS:
                all_files.append(p)

    # 乾淨檔名優先於 " (1)" 複本
    all_files.sort(
        key=lambda p: (
            1 if re.search(r"(?:\s+|_)[\(\（](?:[1-9]|[12]\d)[\)\）]$", p.stem) else 0,
            p.name.lower(),
        )
    )

    for p in all_files:
        try:
            st = p.stat()
        except OSError:
            continue
        if st.st_size < 512:
            continue

        dkey = smart_dedupe_key(p.name)
        if dkey in seen_dedupe:
            continue
        seen_dedupe.add(dkey)

        rel_str = str(p.relative_to(MUSIC_DIR)).replace("\\", "/")
        tid = "remote_" + hashlib.sha1(rel_str.encode("utf-8")).hexdigest()[:16]
        ov = overrides.get(tid, {})
        if ov.get("is_deleted"):
            continue

        artist, title = extract_artist_title(p.name)
        folder_name = p.parent.name if p.parent != MUSIC_DIR else "本機主機資料夾"
        lang = detect_language(title, artist, folder_name)

        # 自動尋找同名 .lrc 動態歌詞檔
        lrc_text = ov.get("lyrics")
        if not lrc_text:
            lrc_candidate = p.with_suffix(".lrc")
            if lrc_candidate.exists():
                try:
                    lrc_text = lrc_candidate.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    lrc_text = None

        TRACK_FILE_INDEX[tid] = p
        tracks.append(
            {
                "id": tid,
                "title": ov.get("title") or title,
                "artist": ov.get("artist") or artist,
                "album": ov.get("album") or folder_name,
                "language": ov.get("language") or lang,
                "duration": 0,
                "fileName": p.name,
                "fileSize": st.st_size,
                "fileDate": int(st.st_mtime * 1000),
                "fileDateSynced": True,
                "addedAt": int(st.st_ctime * 1000),
                "mimeType": "audio/mpeg",
                "lyrics": lrc_text,
                "playCount": int(ov.get("play_count") or 0),
                "lastPlayedAt": ov.get("last_played_at"),
                "isFavorite": bool(ov.get("is_favorite")),
                "sourceType": "remote",
            }
        )

    TRACK_CACHE = tracks
    return tracks


app = FastAPI(title="MuseBox Personal Music Server (Option A)", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    scan_music_directory()


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "musicDir": str(MUSIC_DIR),
        "trackCount": len(TRACK_CACHE),
    }


@app.post("/api/rescan")
def rescan() -> Dict[str, Any]:
    tracks = scan_music_directory()
    return {"status": "ok", "trackCount": len(tracks)}


@app.get("/api/tracks")
def list_tracks() -> List[Dict[str, Any]]:
    if not TRACK_CACHE:
        scan_music_directory()
    return TRACK_CACHE


@app.get("/api/stream/{track_id}")
def stream_track(track_id: str, request: Request):
    file_path = TRACK_FILE_INDEX.get(track_id)
    if not file_path or not file_path.exists():
        raise HTTPException(status_code=404, detail="Track not found")

    file_size = file_path.stat().st_size
    mime_type = sniff_audio_mime(file_path)
    range_header = request.headers.get("range")

    def iter_range(start: int, end: int, chunk_size: int = 256 * 1024):
        with file_path.open("rb") as f:
            f.seek(start)
            remaining = end - start + 1
            while remaining > 0:
                chunk = f.read(min(chunk_size, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    if range_header:
        match = re.match(r"bytes=(\d+)-(\d*)", range_header)
        if match:
            start = int(match.group(1))
            end = int(match.group(2)) if match.group(2) else file_size - 1
            end = min(end, file_size - 1)
            if start <= end < file_size:
                headers = {
                    "Content-Range": f"bytes {start}-{end}/{file_size}",
                    "Accept-Ranges": "bytes",
                    "Content-Length": str(end - start + 1),
                }
                return StreamingResponse(
                    iter_range(start, end),
                    status_code=206,
                    media_type=mime_type,
                    headers=headers,
                )

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
    }
    return StreamingResponse(
        iter_range(0, file_size - 1),
        status_code=200,
        media_type=mime_type,
        headers=headers,
    )


@app.patch("/api/tracks/{track_id}")
async def patch_track(track_id: str, request: Request) -> Dict[str, Any]:
    patch = await request.json()
    existing_row = db_conn.execute(
        "SELECT * FROM track_overrides WHERE id = ?", (track_id,)
    ).fetchone()
    current = dict(existing_row) if existing_row else {"id": track_id}

    field_map = {
        "title": "title",
        "artist": "artist",
        "album": "album",
        "language": "language",
        "lyrics": "lyrics",
        "isFavorite": "is_favorite",
        "playCount": "play_count",
        "lastPlayedAt": "last_played_at",
    }
    for js_key, col in field_map.items():
        if js_key in patch:
            val = int(bool(patch[js_key])) if col == "is_favorite" else patch[js_key]
            current[col] = val

    db_conn.execute(
        """
        INSERT INTO track_overrides (id, title, artist, album, language, lyrics, is_favorite, play_count, last_played_at, is_deleted)
        VALUES (:id, :title, :artist, :album, :language, :lyrics, :is_favorite, :play_count, :last_played_at, 0)
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title,
            artist=excluded.artist,
            album=excluded.album,
            language=excluded.language,
            lyrics=excluded.lyrics,
            is_favorite=excluded.is_favorite,
            play_count=excluded.play_count,
            last_played_at=excluded.last_played_at
        """,
        {
            "id": track_id,
            "title": current.get("title"),
            "artist": current.get("artist"),
            "album": current.get("album"),
            "language": current.get("language"),
            "lyrics": current.get("lyrics"),
            "is_favorite": current.get("is_favorite", 0),
            "play_count": current.get("play_count", 0),
            "last_played_at": current.get("last_played_at"),
        },
    )
    db_conn.commit()

    # 同步更新記憶體快取
    for t in TRACK_CACHE:
        if t["id"] == track_id:
            for k in ("title", "artist", "album", "language", "lyrics", "isFavorite", "playCount", "lastPlayedAt"):
                if k in patch:
                    t[k] = patch[k]
            return t

    raise HTTPException(status_code=404, detail="Track not found")


@app.delete("/api/tracks/{track_id}")
def delete_track(track_id: str) -> Dict[str, str]:
    db_conn.execute(
        "INSERT INTO track_overrides (id, is_deleted) VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET is_deleted = 1",
        (track_id,),
    )
    db_conn.commit()
    TRACK_CACHE[:] = [t for t in TRACK_CACHE if t["id"] != track_id]
    return {"status": "deleted"}


@app.get("/api/playlists")
def list_playlists() -> List[Dict[str, Any]]:
    rows = db_conn.execute("SELECT * FROM playlists ORDER BY created_at ASC").fetchall()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "description": r["description"] or "",
            "trackIds": json.loads(r["track_ids"]),
            "createdAt": r["created_at"],
            "updatedAt": r["updated_at"],
        }
        for r in rows
    ]


@app.put("/api/playlists/{playlist_id}")
async def upsert_playlist(playlist_id: str, request: Request) -> Dict[str, Any]:
    pl = await request.json()
    now = int(time.time() * 1000)
    db_conn.execute(
        """
        INSERT INTO playlists (id, name, description, track_ids, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            name=excluded.name,
            description=excluded.description,
            track_ids=excluded.track_ids,
            updated_at=excluded.updated_at
        """,
        (
            playlist_id,
            pl.get("name", "未命名歌單"),
            pl.get("description", ""),
            json.dumps(pl.get("trackIds", []), ensure_ascii=False),
            int(pl.get("createdAt") or now),
            now,
        ),
    )
    db_conn.commit()
    return {"status": "saved", "id": playlist_id}


@app.delete("/api/playlists/{playlist_id}")
def remove_playlist(playlist_id: str) -> Dict[str, str]:
    db_conn.execute("DELETE FROM playlists WHERE id = ?", (playlist_id,))
    db_conn.commit()
    return {"status": "deleted"}


@app.get("/api/backup/export")
def export_backup():
    payload = {
        "version": 2,
        "exportedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "playlists": list_playlists(),
        "trackOverrides": TRACK_CACHE,
    }
    return PlainTextResponse(
        json.dumps(payload, ensure_ascii=False, indent=2),
        media_type="application/json",
    )


@app.post("/api/backup/import")
async def import_backup(request: Request):
    data = await request.json()
    imported_pl = 0
    for pl in data.get("playlists", []):
        if pl.get("id") and pl.get("name"):
            now = int(time.time() * 1000)
            db_conn.execute(
                """
                INSERT INTO playlists (id, name, description, track_ids, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET name=excluded.name, track_ids=excluded.track_ids, updated_at=excluded.updated_at
                """,
                (
                    pl["id"],
                    pl["name"],
                    pl.get("description", ""),
                    json.dumps(pl.get("trackIds", []), ensure_ascii=False),
                    int(pl.get("createdAt") or now),
                    now,
                ),
            )
            imported_pl += 1
    db_conn.commit()
    return JSONResponse({"playlistsImported": imported_pl, "tracksUpdated": 0})


# v1.14：直接託管已建置的前端靜態網頁 (dist/)，讓 Android 手機透過區網或 Tailscale 直連 http://IP:8000，
# 徹底避開 HTTPS -> HTTP Mixed Content 阻擋，開網頁即自動串流 1,784+ 首曲庫！
DIST_DIR = Path(__file__).resolve().parent.parent / "dist"
if DIST_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("MUSEBOX_PORT", "8000"))
    print(f"MuseBox 方案 A 主機啟動中 | 音樂目錄：{MUSIC_DIR} | Port: {port}")
    if DIST_DIR.is_dir():
        print(f"已同時託管前端播放器頁面：{DIST_DIR}")
    uvicorn.run(app, host="0.0.0.0", port=port)
