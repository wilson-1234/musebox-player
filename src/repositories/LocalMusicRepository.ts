import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { Playlist, Track } from '../types/music';
import {
  FastHandleEntry,
  buildHandleTrackId,
  buildLocalTrackId,
  buildTrackFromNameInstant,
  isDuplicateFolderName,
  isInDuplicateFolder,
  isSupportedAudioFile,
  parseAudioHeaderEnrichment,
  sniffAudioMimeFromBytes,
  withTimeout,
} from '../utils/audioParser';
import {
  getAllDedupeKeysForFileName,
  hasDuplicateCopySuffix,
} from '../utils/dedupe';
import { LazyZipTrackEntry } from '../utils/zipExtractor';
import { IMusicRepository, ImportResult, TrackEditablePatch } from './IMusicRepository';

interface MuseBoxDB extends DBSchema {
  tracks: {
    key: string;
    value: Track;
  };
  audioBlobs: {
    key: string;
    value: {
      id: string;
      blob: Blob;
    };
  };
  audioHandles: {
    key: string;
    value: {
      id: string;
      handle: FileSystemFileHandle;
      /** 相對於 primary_music_dir 的路徑（v1.16 起保存，供 Android 以資料夾權限一次解鎖全部曲目） */
      relativePath?: string;
    };
  };
  dirHandles: {
    key: string;
    value: {
      id: string;
      handle: FileSystemDirectoryHandle;
    };
  };
  playlists: {
    key: string;
    value: Playlist;
  };
}

const DB_NAME = 'musebox-local-db';
const DB_VERSION = 3;

const MAX_PERSIST_BLOB_COUNT = 25;
const MAX_PERSIST_BLOB_BYTES = 180 * 1024 * 1024;

/** v1.18：同名歌詞配對鍵（相對路徑去掉副檔名、不分大小寫） */
function sidecarKeyForFile(file: File): string {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
  return rel.replace(/\.[^./]+$/, '').toLowerCase();
}

function earliestDate(a?: number, b?: number): number {
  const ok = [a, b].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  return ok.length ? Math.min(...ok) : 0;
}

const SITE_PREFIX_RE = /^(?:yt1s\.com|y2mate\.com|vd6s\.net)[\s\-_]*/i;

/** 讓乾淨原檔名排在 yt1s 前綴或 " (1)" 複本檔之前，優先保留乾淨主檔 */
function compareCleanFileNamePriority(nameA: string, nameB: string): number {
  const score = (n: string) =>
    (hasDuplicateCopySuffix(n) ? 2 : 0) + (/^(?:yt1s|y2mate|ytmp3)/i.test(n) ? 1 : 0);
  return score(nameA) - score(nameB);
}

export class LocalMusicRepository implements IMusicRepository {
  public readonly mode = 'local' as const;
  private dbPromise: Promise<IDBPDatabase<MuseBoxDB>> | null = null;
  private sessionBlobLoaders = new Map<string, () => Promise<Blob>>();
  /** v1.18：本次匯入時一併選到的同名 .lrc 歌詞檔（以曲目 id 對應） */
  private sessionLrcFiles = new Map<string, File>();
  /** v1.18：本次執行已找過但沒有同名 .lrc 的曲目，避免重複查找 */
  private sidecarLyricsMisses = new Set<string>();

  private getDb(): Promise<IDBPDatabase<MuseBoxDB>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<MuseBoxDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('tracks')) {
            db.createObjectStore('tracks', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('audioBlobs')) {
            db.createObjectStore('audioBlobs', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('audioHandles')) {
            db.createObjectStore('audioHandles', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('dirHandles')) {
            db.createObjectStore('dirHandles', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('playlists')) {
            db.createObjectStore('playlists', { keyPath: 'id' });
          }
        },
      });
    }
    return this.dbPromise;
  }

  async init(): Promise<void> {
    await this.getDb();
  }

  async getAllTracks(): Promise<Track[]> {
    const db = await this.getDb();
    return db.getAll('tracks');
  }

  /** 建立現有曲庫的三層防重複指紋索引表（涵蓋 ID、純檔名與去除 (1)/下載前綴後的標準化歌名指紋） */
  private buildDedupeMap(existingTracks: Track[]): Map<string, Track> {
    const index = new Map<string, Track>();
    for (const track of existingTracks) {
      index.set(track.id, track);
      for (const key of getAllDedupeKeysForFileName(track.fileName)) {
        if (!index.has(key)) {
          index.set(key, track);
        }
      }
    }
    return index;
  }

  private findExistingDuplicate(
    dedupeMap: Map<string, Track>,
    candidateId: string,
    fileName: string
  ): Track | undefined {
    const byId = dedupeMap.get(candidateId);
    if (byId) return byId;
    for (const key of getAllDedupeKeysForFileName(fileName)) {
      const hit = dedupeMap.get(key);
      if (hit) return hit;
    }
    return undefined;
  }

  private registerTrackInDedupeMap(dedupeMap: Map<string, Track>, track: Track): void {
    dedupeMap.set(track.id, track);
    for (const key of getAllDedupeKeysForFileName(track.fileName)) {
      if (!dedupeMap.has(key)) {
        dedupeMap.set(key, track);
      }
    }
  }

  /**
   * 【千首歌秒速匯入 ＋ 三層防重複 ＋ 0-byte 壞檔自動修復】
   */
  async importFastHandles(
    entries: FastHandleEntry[],
    rootDirHandle?: FileSystemDirectoryHandle,
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    if (entries.length === 0) return { added: [], skipped: 0, failed: 0 };

    // 排序讓乾淨檔名優先於 " (1)" 複本受檢
    const sortedEntries = [...entries].sort((a, b) =>
      compareCleanFileNamePriority(a.name, b.name)
    );
    const total = sortedEntries.length;

    const db = await this.getDb();
    if (rootDirHandle) {
      await withTimeout(
        db.put('dirHandles', { id: 'primary_music_dir', handle: rootDirHandle }),
        2000,
        ''
      );
    }

    const existingTracks = await db.getAll('tracks');
    const dedupeMap = this.buildDedupeMap(existingTracks);
    // 改名對照（public/echo-renames.json：舊相對路徑 → 新相對路徑），讓改名後的檔案沿用舊曲目（收藏／歌單／播放紀錄）
    const oldRelsByNew = new Map<string, string[]>();
    let renameMap: Record<string, string> = {};
    try {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
      const res = await fetch(`${base}echo-renames.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const map = (await res.json()) as Record<string, string>;
        renameMap = map;
        for (const [o, n] of Object.entries(map)) {
          const list = oldRelsByNew.get(n);
          if (list) list.push(o);
          else oldRelsByNew.set(n, [o]);
        }
      }
    } catch {
      // 沒有對照檔就略過
    }
    const acceptedHandles = new Map<string, FileSystemFileHandle>();

    const added: Track[] = [];
    let skipped = 0;
    let failed = 0;

    const CHUNK_SIZE = 120;
    for (let start = 0; start < total; start += CHUNK_SIZE) {
      const chunk = sortedEntries.slice(start, start + CHUNK_SIZE);

      // 先於交易外檢查少數發生指紋碰撞的檔案是否為「0-byte 損毀原檔 vs 正常 (1) 複本檔」
      const toInsert: { track: Track; handle: FileSystemFileHandle; relativePath: string }[] = [];
      const toRebindHandle: {
        id: string;
        handle: FileSystemFileHandle;
        relativePath: string;
        updatedTrack?: Track;
      }[] = [];

      for (const item of chunk) {
        const candidateId = buildHandleTrackId(item.relativePath);
        let renamedTrack: Track | undefined;
        for (const oldRel of oldRelsByNew.get(item.relativePath) ?? []) {
          renamedTrack = dedupeMap.get(buildHandleTrackId(oldRel));
          if (renamedTrack) break;
        }
        const dup = renamedTrack ?? this.findExistingDuplicate(dedupeMap, candidateId, item.name);

        if (dup) {
          // 若檔名不同（例如 "跳樓機.mp3" 與 "跳樓機 (1).mp3" 碰撞），花 ~5ms 檢查原檔是否為 0-byte 空檔！
          let replaceWithHealthyCopy = false;
          if (dup.fileName.toLowerCase() !== item.name.toLowerCase()) {
            try {
              const prevHandle =
                acceptedHandles.get(dup.id) || (await db.get('audioHandles', dup.id))?.handle;
              if (prevHandle) {
                const prevFile = await withTimeout(prevHandle.getFile(), 800, null);
                if (prevFile && prevFile.size < 1024) {
                  const newFile = await withTimeout(item.handle.getFile(), 800, null);
                  if (newFile && newFile.size >= 1024) {
                    replaceWithHealthyCopy = true;
                    const healed: Track = {
                      ...dup,
                      fileName: item.name,
                      fileSize: newFile.size,
                      fileDate: newFile.lastModified || dup.fileDate,
                    };
                    this.registerTrackInDedupeMap(dedupeMap, healed);
                    acceptedHandles.set(dup.id, item.handle);
                    toRebindHandle.push({
                      id: dup.id,
                      handle: item.handle,
                      relativePath: item.relativePath,
                      updatedTrack: healed,
                    });
                  }
                }
              }
            } catch {
              // ignore stat check failure
            }
          }

          if (!replaceWithHealthyCopy) {
            // 若是同檔名跨管道／搬移資料夾重綁定，更新該曲目的有效控制代碼；若是多餘的 (1) 複本則直接略過！
            // 檔案被改名去掉下載網站前綴（yt1s.com 等）時，也把舊曲目綁到新檔，保留收藏、歌單與播放紀錄
            const renamedFromPrefix =
              !!renamedTrack ||
              dup.fileName.replace(SITE_PREFIX_RE, '').trim().toLowerCase() ===
                item.name.toLowerCase();
            if (dup.fileName.toLowerCase() === item.name.toLowerCase() || renamedFromPrefix) {
              acceptedHandles.set(dup.id, item.handle);
              let updatedTrack: Track | undefined;
              if (renamedFromPrefix && dup.fileName !== item.name) {
                const fresh = buildTrackFromNameInstant({ id: dup.id, fileName: item.name });
                updatedTrack = {
                  ...dup,
                  fileName: item.name,
                  title: fresh.title,
                  artist: dup.isArtistManual ? dup.artist : fresh.artist,
                  language: dup.isLanguageManual ? dup.language : fresh.language,
                };
                this.registerTrackInDedupeMap(dedupeMap, updatedTrack);
              }
              toRebindHandle.push({
                id: dup.id,
                handle: item.handle,
                relativePath: item.relativePath,
                updatedTrack,
              });
            }
          }
          skipped++;
        } else {
          const folderParts = item.relativePath.split('/');
          const albumHint =
            folderParts.length > 1 ? folderParts[folderParts.length - 2] : undefined;

          const track = buildTrackFromNameInstant({
            id: candidateId,
            fileName: item.name,
            albumHint,
          });
          this.registerTrackInDedupeMap(dedupeMap, track);
          acceptedHandles.set(track.id, item.handle);
          toInsert.push({ track, handle: item.handle, relativePath: item.relativePath });
          added.push(track);
        }
      }

      try {
        if (toInsert.length > 0 || toRebindHandle.length > 0) {
          const tx = db.transaction(['tracks', 'audioHandles'], 'readwrite');
          const trackStore = tx.objectStore('tracks');
          const handleStore = tx.objectStore('audioHandles');

          for (const ins of toInsert) {
            void trackStore.put(ins.track);
            void handleStore.put({
              id: ins.track.id,
              handle: ins.handle,
              relativePath: ins.relativePath,
            });
          }
          for (const reb of toRebindHandle) {
            void handleStore.put({
              id: reb.id,
              handle: reb.handle,
              relativePath: reb.relativePath,
            });
            if (reb.updatedTrack) {
              void trackStore.put(reb.updatedTrack);
            }
          }
          await tx.done;
        }
      } catch {
        failed += toInsert.length;
      }

      onProgress?.(Math.min(total, start + chunk.length), total);
      await new Promise((r) => window.setTimeout(r, 0));
    }

    // v1.28：先前已掃描過改名後檔案時，舊名稱的曲目會殘留成「幽靈」；這裡把它們的收藏／播放紀錄／歌單合併到新名稱曲目後移除
    try {
      await this.mergeRenamedGhosts(renameMap);
    } catch {
      // 合併失敗不影響匯入結果
    }

    // v1.29：完整掃描後，移除「檔案已不存在於已掃描資料夾」的失效曲目（播放必失敗）；歌單中的位置一併清掉
    // v1.30：加上安全閥（掃描不完整、數量過多都不刪），並保留一次復原資料
    let cleanup: ImportResult['cleanup'];
    if (rootDirHandle) {
      try {
        cleanup = await this.removeMissingFileTracks(
          rootDirHandle,
          sortedEntries.map((e) => e.relativePath),
          new Set(acceptedHandles.keys())
        );
      } catch {
        // 清理失敗不影響匯入結果
      }
    }

    return { added, skipped, failed, cleanup };
  }

  /**
   * 只處理「所在資料夾這次有被掃描到」的曲目，避免只掃描子資料夾時誤刪其他資料夾的歌。
   * 安全閥：權限未授予、掃描到的檔案少於 20 個、或掃描結果不到該資料夾範圍內曲目的一半時完全不刪；
   * 要刪的超過曲庫 15% 也不刪（回報 skippedTooMany）；刪除前把完整紀錄存到 localStorage 'echo_last_cleanup' 供復原。
   */
  private async removeMissingFileTracks(
    rootDirHandle: FileSystemDirectoryHandle,
    scannedRels: string[],
    aliveIds: Set<string>
  ): Promise<{ removed: number; skippedTooMany?: boolean }> {
    const MIN_SCANNED = 20;
    const MIN_FOUND_RATIO = 0.5;
    const MAX_DELETE_RATIO = 0.15;

    const perm = await (
      rootDirHandle as unknown as { queryPermission?: (o: { mode: string }) => Promise<string> }
    ).queryPermission?.({ mode: 'read' });
    if (perm !== undefined && perm !== 'granted') return { removed: 0 };

    const dirOf = (rel: string) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
    const scanned = new Set(scannedRels);
    if (scanned.size < MIN_SCANNED) return { removed: 0 };
    const scannedDirs = new Set(scannedRels.map(dirOf));

    const db = await this.getDb();
    const tracks = await db.getAll('tracks');
    const handleRecs = await db.getAll('audioHandles');
    const handleRelById = new Map<string, string>();
    for (const h of handleRecs) if (h.relativePath) handleRelById.set(h.id, h.relativePath);

    let inScope = 0;
    let found = 0;
    const dead: Track[] = [];
    for (const t of tracks) {
      if (!t.id.startsWith('handle_')) continue;
      const rel = t.id.slice('handle_'.length);
      // v1.32：「重複」資料夾裡的曲目一律視為失效（掃描已不再進入該資料夾），只要它上層資料夾這次有被掃描
      if (isInDuplicateFolder(rel)) {
        const parts = rel.split('/');
        const dupAt = parts.findIndex(isDuplicateFolderName);
        const parentDir = parts.slice(0, dupAt).join('/');
        if (scannedDirs.has(parentDir) || [...scannedDirs].some((d) => d.startsWith(`${parentDir}/`))) {
          inScope++;
          dead.push(t);
        }
        continue;
      }
      if (!scannedDirs.has(dirOf(rel))) continue;
      inScope++;
      // 這次有綁到檔案（含改名後沿用舊 id 的曲目），或控制代碼記錄的路徑有被掃描到，都算存在
      const boundRel = handleRelById.get(t.id);
      if (scanned.has(rel) || aliveIds.has(t.id) || (boundRel && scanned.has(boundRel))) {
        found++;
        continue;
      }
      dead.push(t);
    }
    if (dead.length === 0) return { removed: 0 };
    // 掃描結果不到範圍內曲目的一半：多半是掃描失敗或不完整，絕不清理
    if (found < inScope * MIN_FOUND_RATIO) return { removed: 0 };
    if (dead.length > tracks.length * MAX_DELETE_RATIO) return { removed: 0, skippedTooMany: true };

    const deadSet = new Set(dead.map((t) => t.id));
    const playlists = await db.getAll('playlists');
    const touchedPlaylists = playlists.filter((pl) => pl.trackIds.some((id) => deadSet.has(id)));

    // v1.32：「重複」資料夾裡的曲目若有收藏／播放次數／歌單位置，先轉給同檔名的保留曲目（唯一時）
    const keepersByName = new Map<string, Track[]>();
    for (const t of tracks) {
      if (deadSet.has(t.id)) continue;
      const k = t.fileName.toLowerCase();
      keepersByName.set(k, [...(keepersByName.get(k) || []), t]);
    }
    const replaceId = new Map<string, string>();
    const updatedKeepers = new Map<string, Track>();
    for (const d of dead) {
      if (!isInDuplicateFolder(d.id.slice('handle_'.length))) continue;
      const ks = keepersByName.get(d.fileName.toLowerCase()) || [];
      if (ks.length !== 1) continue;
      const k = updatedKeepers.get(ks[0].id) ?? ks[0];
      updatedKeepers.set(k.id, {
        ...k,
        isFavorite: k.isFavorite || d.isFavorite,
        playCount: (k.playCount || 0) + (d.playCount || 0),
        lastPlayedAt: Math.max(k.lastPlayedAt || 0, d.lastPlayedAt || 0) || undefined,
      });
      replaceId.set(d.id, k.id);
    }

    // 一次復原：存不進去就不刪
    try {
      localStorage.setItem(
        'echo_last_cleanup',
        JSON.stringify({
          at: Date.now(),
          ids: [...deadSet],
          tracks: dead,
          handles: handleRecs
            .filter((h) => deadSet.has(h.id))
            .map((h) => ({ id: h.id, relativePath: h.relativePath })),
          playlists: touchedPlaylists.map((pl) => ({ id: pl.id, trackIds: pl.trackIds })),
        })
      );
    } catch {
      return { removed: 0 };
    }

    const tx = db.transaction(['tracks', 'audioBlobs', 'audioHandles', 'playlists'], 'readwrite');
    for (const id of deadSet) {
      void tx.objectStore('tracks').delete(id);
      void tx.objectStore('audioBlobs').delete(id);
      void tx.objectStore('audioHandles').delete(id);
    }
    for (const k of updatedKeepers.values()) void tx.objectStore('tracks').put(k);
    for (const pl of touchedPlaylists) {
      const seen = new Set<string>();
      const trackIds = pl.trackIds
        .map((id) => replaceId.get(id) ?? id)
        .filter((id) => !deadSet.has(id))
        .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
      void tx.objectStore('playlists').put({ ...pl, trackIds, updatedAt: Date.now() });
    }
    await tx.done;
    return { removed: deadSet.size };
  }

  /** v1.32：歌曲檔案位置：「音樂資料夾名稱/相對路徑」；沒有路徑資訊時回傳檔名 */
  async getTrackFileLocation(trackId: string): Promise<string | null> {
    const db = await this.getDb();
    const track = await db.get('tracks', trackId);
    const handleRec = await db.get('audioHandles', trackId);
    let rel = handleRec?.relativePath || (trackId.startsWith('handle_') ? trackId.slice('handle_'.length) : '');
    if (!rel) return track?.fileName ?? null;
    try {
      const root = await db.get('dirHandles', 'primary_music_dir');
      if (root?.handle?.name && trackId.startsWith('handle_')) rel = `${root.handle.name}/${rel}`;
    } catch {
      // 讀不到資料夾名稱就只顯示相對路徑
    }
    return rel;
  }

  /** v1.30：復原上一次清理（曲目紀錄與歌單位置；檔案控制代碼需重新掃描資料夾才會接回） */
  async restoreLastCleanup(): Promise<number> {
    const raw = localStorage.getItem('echo_last_cleanup');
    if (!raw) return 0;
    const data = JSON.parse(raw) as {
      tracks: Track[];
      playlists: { id: string; trackIds: string[] }[];
    };
    const db = await this.getDb();
    const tx = db.transaction(['tracks', 'playlists'], 'readwrite');
    for (const t of data.tracks) void tx.objectStore('tracks').put(t);
    for (const p of data.playlists) {
      const pl = await tx.objectStore('playlists').get(p.id);
      if (pl) void tx.objectStore('playlists').put({ ...pl, trackIds: p.trackIds, updatedAt: Date.now() });
    }
    await tx.done;
    localStorage.removeItem('echo_last_cleanup');
    return data.tracks.length;
  }

  /** 讀取 public/echo-renames.json 並合併改名殘留的幽靈曲目；回傳合併數量（給啟動時與各種匯入後呼叫） */
  async mergeRenamedGhostsFromMap(): Promise<number> {
    try {
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
      const res = await fetch(`${base}echo-renames.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return 0;
      return await this.mergeRenamedGhosts((await res.json()) as Record<string, string>);
    } catch {
      return 0;
    }
  }

  /** 把「舊檔名曲目」合併進「改名後曲目」：保留收藏、播放次數、手動設定與歌單位置，然後刪除舊曲目 */
  private async mergeRenamedGhosts(renameMap: Record<string, string>): Promise<number> {
    const entries = Object.entries(renameMap);
    if (entries.length === 0) return 0;
    const baseOf = (rel: string) => (rel.split('/').pop() || rel).toLowerCase();
    // 依「舊檔名」分組；比對時允許掃描根目錄不同（例如選了 Download 本身，或選了更上層資料夾）
    const pairsByOldBase = new Map<string, [string, string][]>();
    for (const [o, n] of entries) {
      const k = baseOf(o);
      pairsByOldBase.set(k, [...(pairsByOldBase.get(k) || []), [o, n]]);
    }
    const db = await this.getDb();
    const tracks = await db.getAll('tracks');
    const byId = new Map<string, Track>();
    const byName = new Map<string, Track[]>();
    for (const t of tracks) {
      byId.set(t.id, t);
      const k = t.fileName.toLowerCase();
      byName.set(k, [...(byName.get(k) || []), t]);
    }

    /** 舊路徑 rel 對應到新路徑（依 rel 與對照表的根目錄差異換算）；對不上或有歧義就回傳 undefined */
    const mapRel = (rel: string): string[] | undefined => {
      const cands = (pairsByOldBase.get(baseOf(rel)) || []).filter(
        ([o]) => rel === o || rel.endsWith(`/${o}`) || o.endsWith(`/${rel}`)
      );
      if (cands.length !== 1) return undefined;
      const [o, n] = cands[0];
      if (rel === o) return [n];
      if (rel.endsWith(`/${o}`)) return [rel.slice(0, rel.length - o.length) + n];
      // rel 比對照表短（掃描根目錄在更深一層）：新路徑去掉相同層數的開頭資料夾
      const drop = o.split('/').length - rel.split('/').length;
      const nParts = n.split('/');
      return [nParts.slice(Math.min(drop, nParts.length - 1)).join('/'), n];
    };

    const merges: { ghost: Track; target: Track }[] = [];
    for (const g of tracks) {
      const gName = g.fileName.toLowerCase();
      let newRels: string[] | undefined;
      if (g.id.startsWith('handle_')) {
        // 有路徑的曲目：只接受路徑比對（容許根目錄不同），避免把其他資料夾的同名歌曲誤併
        newRels = mapRel(g.id.slice('handle_'.length));
      }
      if (!newRels) {
        // 沒有可用路徑：只有檔名在對照表與曲庫中都唯一時才用檔名比對
        const pairs = pairsByOldBase.get(gName) || [];
        if (pairs.length === 1 && (byName.get(gName) || []).length === 1) newRels = [pairs[0][1]];
      }
      if (!newRels || baseOf(newRels[0]) === gName) continue;
      const sameName = byName.get(baseOf(newRels[0])) || [];
      let target: Track | undefined;
      for (const r of newRels) target = target ?? byId.get(`handle_${r}`);
      target = target ?? (sameName.length === 1 ? sameName[0] : undefined);
      if (target && target.id !== g.id) merges.push({ ghost: g, target });
    }
    if (merges.length === 0) return 0;

    const idMap = new Map<string, string>();
    const merged = new Map<string, Track>();
    for (const { ghost: g, target } of merges) {
      const t = (merged.get(target.id) ?? target) as Track & Record<string, unknown>;
      const gg = g as Track & Record<string, unknown>;
      const next: Track & Record<string, unknown> = {
        ...t,
        isFavorite: t.isFavorite || g.isFavorite,
        playCount: (t.playCount || 0) + (g.playCount || 0),
        lastPlayedAt: Math.max(t.lastPlayedAt || 0, g.lastPlayedAt || 0) || undefined,
        addedAt: earliestDate(t.addedAt, g.addedAt),
      };
      if (g.isArtistManual) {
        next.artist = g.artist;
        next.isArtistManual = true;
      }
      if (g.isLanguageManual) {
        next.language = g.language;
        next.isLanguageManual = true;
      }
      if (gg.isGenreManual) {
        next.genres = gg.genres;
        next.isGenreManual = true;
      }
      if (g.isSeasonManual) {
        next.seasons = g.seasons;
        next.isSeasonManual = true;
      }
      merged.set(target.id, next);
      idMap.set(g.id, target.id);
    }

    const playlists = await db.getAll('playlists');
    const tx = db.transaction(['tracks', 'audioBlobs', 'audioHandles', 'playlists'], 'readwrite');
    for (const t of merged.values()) void tx.objectStore('tracks').put(t);
    for (const gid of idMap.keys()) {
      void tx.objectStore('tracks').delete(gid);
      void tx.objectStore('audioBlobs').delete(gid);
      void tx.objectStore('audioHandles').delete(gid);
    }
    for (const pl of playlists) {
      if (!pl.trackIds.some((id) => idMap.has(id))) continue;
      const seen = new Set<string>();
      const trackIds = pl.trackIds
        .map((id) => idMap.get(id) ?? id)
        .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
      void tx.objectStore('playlists').put({ ...pl, trackIds, updatedAt: Date.now() });
    }
    await tx.done;
    return idMap.size;
  }

  /**
   * 【一般 File 陣列匯入 ＋ 自動剔除 0-byte 壞檔 ＋ 三層跨管道防重複】
   */
  async importFiles(
    files: File[],
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    // v1.18：收集同時選到的 .lrc 歌詞檔，供同名音檔自動載入歌詞
    const lrcIndex = new Map<string, File>();
    for (const f of files) {
      if (/\.lrc$/i.test(f.name)) lrcIndex.set(sidecarKeyForFile(f), f);
    }
    const bindLrc = (audio: File, trackId: string) => {
      const lrc = lrcIndex.get(sidecarKeyForFile(audio));
      if (lrc) {
        this.sessionLrcFiles.set(trackId, lrc);
        this.sidecarLyricsMisses.delete(trackId);
      }
    };

    // 直接過濾非音檔與 < 512 bytes 的 0-byte 損毀空檔！
    const audioFiles = files
      .filter(
        (f) =>
          isSupportedAudioFile(f) &&
          f.size >= 512 &&
          !isInDuplicateFolder((f as File & { webkitRelativePath?: string }).webkitRelativePath || '')
      )
      .sort((a, b) => compareCleanFileNamePriority(a.name, b.name));

    const total = audioFiles.length;
    if (total === 0) return { added: [], skipped: 0, failed: 0 };

    const totalBytes = audioFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    const shouldPersistBlobs =
      total <= MAX_PERSIST_BLOB_COUNT && totalBytes <= MAX_PERSIST_BLOB_BYTES;

    const db = await this.getDb();
    const existingTracks = await db.getAll('tracks');
    const dedupeMap = this.buildDedupeMap(existingTracks);

    const added: Track[] = [];
    let skipped = 0;
    let failed = 0;

    if (!shouldPersistBlobs) {
      const CHUNK_SIZE = 150;
      for (let start = 0; start < total; start += CHUNK_SIZE) {
        const chunk = audioFiles.slice(start, start + CHUNK_SIZE);
        try {
          const tx = db.transaction(['tracks'], 'readwrite');
          const trackStore = tx.objectStore('tracks');

          for (const file of chunk) {
            const candidateId = buildLocalTrackId(file);
            const dup = this.findExistingDuplicate(dedupeMap, candidateId, file.name);

            if (dup) {
              // 綁定當次執行階段音訊來源至既有曲目，避免跨管道重連後無法播放
              if (!this.sessionBlobLoaders.has(dup.id)) {
                this.sessionBlobLoaders.set(dup.id, async () => file);
              }
              bindLrc(file, dup.id);
              skipped++;
            } else {
              const relPath =
                (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
              const relParts = relPath.split('/').filter(Boolean);
              const albumHint = relParts.length > 1 ? relParts[relParts.length - 2] : undefined;

              const track = buildTrackFromNameInstant({
                id: candidateId,
                fileName: file.name,
                albumHint,
                fileSize: file.size,
                fileDate: file.lastModified || 0,
                fileDateSynced: Boolean(file.lastModified),
                mimeType: file.type,
              });
              this.sessionBlobLoaders.set(track.id, async () => file);
              bindLrc(file, track.id);
              this.registerTrackInDedupeMap(dedupeMap, track);
              void trackStore.put(track);
              added.push(track);
            }
          }
          await tx.done;
        } catch {
          failed += chunk.length;
        }

        onProgress?.(Math.min(total, start + chunk.length), total);
        await new Promise((r) => window.setTimeout(r, 0));
      }

      return { added, skipped, failed };
    }

    // 少量檔案持久化模式
    for (let i = 0; i < total; i++) {
      const file = audioFiles[i];
      try {
        const candidateId = buildLocalTrackId(file);
        const dup = this.findExistingDuplicate(dedupeMap, candidateId, file.name);

        const buffer = await withTimeout(file.arrayBuffer(), 6000, null);
        const safeBlob = buffer
          ? new Blob([buffer], { type: file.type || 'audio/mpeg' })
          : file;

        if (dup) {
          this.sessionBlobLoaders.set(dup.id, async () => safeBlob);
          bindLrc(file, dup.id);
          if (dup.fileName.toLowerCase() === file.name.toLowerCase()) {
            await withTimeout(db.put('audioBlobs', { id: dup.id, blob: safeBlob }), 5000, '');
          }
          skipped++;
        } else {
          const baseTrack = buildTrackFromNameInstant({
            id: candidateId,
            fileName: file.name,
            fileSize: file.size,
            fileDate: file.lastModified || 0,
            fileDateSynced: Boolean(file.lastModified),
            mimeType: file.type,
          });
          const enriched = await parseAudioHeaderEnrichment(safeBlob, file.name, true);
          const finalTrack: Track = {
            ...baseTrack,
            title: enriched.title || baseTrack.title,
            artist: enriched.artist || baseTrack.artist,
            album: enriched.album || baseTrack.album,
            language: enriched.language || baseTrack.language,
            duration: enriched.duration || 0,
            coverDataUrl: enriched.coverDataUrl,
          };

          this.sessionBlobLoaders.set(finalTrack.id, async () => safeBlob);
          bindLrc(file, finalTrack.id);
          this.registerTrackInDedupeMap(dedupeMap, finalTrack);

          const tx = db.transaction(['tracks', 'audioBlobs'], 'readwrite');
          await tx.objectStore('tracks').put(finalTrack);
          await tx.objectStore('audioBlobs').put({ id: finalTrack.id, blob: safeBlob });
          await tx.done;

          added.push(finalTrack);
        }
      } catch {
        failed++;
      }

      onProgress?.(i + 1, total);
      await new Promise((r) => window.setTimeout(r, 0));
    }

    // v1.29：一般檔案匯入後也合併改名殘留的幽靈曲目
    if (added.length > 0) await this.mergeRenamedGhostsFromMap();

    return { added, skipped, failed };
  }

  /**
   * 【大型 .zip 音樂包秒速掛載 ＋ 三層防重複】
   */
  async importLazyZipEntries(
    entries: LazyZipTrackEntry[],
    zipLastModified: number,
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    const validEntries = entries
      .filter((e) => e.uncompressedSize >= 512)
      .sort((a, b) => compareCleanFileNamePriority(a.baseName, b.baseName));

    const total = validEntries.length;
    if (total === 0) return { added: [], skipped: 0, failed: 0 };

    const totalBytes = validEntries.reduce((acc, e) => acc + e.uncompressedSize, 0);
    const shouldPersistBlobs =
      total <= MAX_PERSIST_BLOB_COUNT && totalBytes <= MAX_PERSIST_BLOB_BYTES;

    const db = await this.getDb();
    const existingTracks = await db.getAll('tracks');
    const dedupeMap = this.buildDedupeMap(existingTracks);

    const added: Track[] = [];
    let skipped = 0;
    let failed = 0;

    const CHUNK_SIZE = 150;
    for (let start = 0; start < total; start += CHUNK_SIZE) {
      const chunk = validEntries.slice(start, start + CHUNK_SIZE);
      try {
        const tx = db.transaction(['tracks'], 'readwrite');
        const trackStore = tx.objectStore('tracks');

        for (const entry of chunk) {
          const candidateId = buildLocalTrackId({
            name: entry.baseName,
            size: entry.uncompressedSize,
          });
          const dup = this.findExistingDuplicate(dedupeMap, candidateId, entry.baseName);

          if (dup) {
            if (!this.sessionBlobLoaders.has(dup.id)) {
              this.sessionBlobLoaders.set(dup.id, entry.loadBlob);
            }
            skipped++;
          } else {
            const track = buildTrackFromNameInstant({
              id: candidateId,
              fileName: entry.baseName,
              albumHint: entry.folderHint || undefined,
              fileSize: entry.uncompressedSize,
              fileDate: zipLastModified,
              mimeType: entry.mimeType,
            });
            this.sessionBlobLoaders.set(track.id, entry.loadBlob);
            this.registerTrackInDedupeMap(dedupeMap, track);
            void trackStore.put(track);
            added.push(track);
          }
        }
        await tx.done;
      } catch {
        failed += chunk.length;
      }

      onProgress?.(Math.min(total, start + chunk.length), total);
      await new Promise((r) => window.setTimeout(r, 0));
    }

    if (shouldPersistBlobs) {
      for (const track of added) {
        const loader = this.sessionBlobLoaders.get(track.id);
        if (!loader) continue;
        try {
          const blob = await loader();
          await db.put('audioBlobs', { id: track.id, blob });
        } catch {
          // ignore
        }
      }
    }

    return { added, skipped, failed };
  }

  /**
   * 【一鍵掃描並合併現有曲庫重複歌曲】
   * - 自動保留最健康且乾淨的一首（合併最愛與播放次數）
   * - 自動更新所有自訂歌單內的曲目 ID 並消除歌單內重複項，歌單順序完全不遺失！
   */
  async deduplicateExistingLibrary(): Promise<{
    removedCount: number;
    playlistsUpdated: number;
  }> {
    const db = await this.getDb();
    const allTracks = await db.getAll('tracks');
    if (allTracks.length <= 1) {
      return { removedCount: 0, playlistsUpdated: 0 };
    }

    // 乾淨檔名與已標記最愛、播放次數高者優先保留
    const sorted = [...allTracks].sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      const prio = compareCleanFileNamePriority(a.fileName, b.fileName);
      if (prio !== 0) return prio;
      return b.playCount - a.playCount;
    });

    const keyToKeeper = new Map<string, Track>();
    const idRedirectMap = new Map<string, string>();
    const tracksToDelete: Track[] = [];
    const keepersToUpdate = new Map<string, Track>();

    for (const track of sorted) {
      const keys = getAllDedupeKeysForFileName(track.fileName);
      let matchedKeeper: Track | undefined;
      for (const k of keys) {
        const found = keyToKeeper.get(k);
        if (found) {
          matchedKeeper = found;
          break;
        }
      }

      if (!matchedKeeper) {
        for (const k of keys) {
          keyToKeeper.set(k, track);
        }
      } else {
        // 檢查 matchedKeeper 是否不幸指向 0-byte 壞檔，若是則將有效控制代碼轉移給 keeper
        try {
          const keeperHandle = (await db.get('audioHandles', matchedKeeper.id))?.handle;
          const dupHandle = (await db.get('audioHandles', track.id))?.handle;
          if (keeperHandle && dupHandle) {
            const kf = await withTimeout(keeperHandle.getFile(), 600, null);
            if (kf && kf.size < 1024) {
              const df = await withTimeout(dupHandle.getFile(), 600, null);
              if (df && df.size >= 1024) {
                await db.put('audioHandles', { id: matchedKeeper.id, handle: dupHandle });
              }
            }
          }
        } catch {
          // ignore
        }

        const mergedKeeper: Track = {
          ...(keepersToUpdate.get(matchedKeeper.id) || matchedKeeper),
          isFavorite:
            (keepersToUpdate.get(matchedKeeper.id)?.isFavorite ?? matchedKeeper.isFavorite) ||
            track.isFavorite,
          playCount:
            (keepersToUpdate.get(matchedKeeper.id)?.playCount ?? matchedKeeper.playCount) +
            track.playCount,
          duration: matchedKeeper.duration || track.duration,
          coverDataUrl: matchedKeeper.coverDataUrl || track.coverDataUrl,
        };
        keepersToUpdate.set(matchedKeeper.id, mergedKeeper);
        idRedirectMap.set(track.id, matchedKeeper.id);
        tracksToDelete.push(track);
      }
    }

    if (tracksToDelete.length === 0) {
      return { removedCount: 0, playlistsUpdated: 0 };
    }

    const playlists = await db.getAll('playlists');
    let playlistsUpdated = 0;

    const tx = db.transaction(
      ['tracks', 'audioBlobs', 'audioHandles', 'playlists'],
      'readwrite'
    );
    const trackStore = tx.objectStore('tracks');
    const blobStore = tx.objectStore('audioBlobs');
    const handleStore = tx.objectStore('audioHandles');
    const plStore = tx.objectStore('playlists');

    for (const updatedKeeper of keepersToUpdate.values()) {
      void trackStore.put(updatedKeeper);
    }

    for (const dup of tracksToDelete) {
      this.sessionBlobLoaders.delete(dup.id);
      void trackStore.delete(dup.id);
      void blobStore.delete(dup.id);
      void handleStore.delete(dup.id);
    }

    for (const pl of playlists) {
      let changed = false;
      const seenInPlaylist = new Set<string>();
      const nextTrackIds: string[] = [];

      for (const rawId of pl.trackIds) {
        const mappedId = idRedirectMap.get(rawId) ?? rawId;
        if (mappedId !== rawId) changed = true;
        if (!seenInPlaylist.has(mappedId)) {
          seenInPlaylist.add(mappedId);
          nextTrackIds.push(mappedId);
        } else {
          changed = true;
        }
      }

      if (changed) {
        playlistsUpdated++;
        void plStore.put({
          ...pl,
          trackIds: nextTrackIds,
          updatedAt: Date.now(),
        });
      }
    }

    await tx.done;

    return {
      removedCount: tracksToDelete.length,
      playlistsUpdated,
    };
  }

  /**
   * 非阻塞批次同步所有已綁定控制代碼歌曲的真實檔案修改日期 (file.lastModified) 與大小。
   * 僅呼叫 stat (getFile) 讀取時間戳，絕不讀取音檔二進位內容，電腦端 1,800 首約 1～2 秒完成！
   */
  async syncRealFileDates(
    onProgress?: (done: number, total: number) => void,
    onBatchUpdated?: (updatedTracks: Track[]) => void,
    requestPermissionIfNeeded = false
  ): Promise<{ syncedCount: number; needsPermission: boolean }> {
    const db = await this.getDb();
    const allTracks = await db.getAll('tracks');
    const pendingTracks = allTracks.filter((t) => !t.fileDateSynced || t.fileDate <= 0);
    if (pendingTracks.length === 0) {
      return { syncedCount: 0, needsPermission: false };
    }

    const allHandleRecords = await db.getAll('audioHandles');
    const handleMap = new Map(allHandleRecords.map((r) => [r.id, r.handle]));
    const targets = pendingTracks.filter((t) => handleMap.has(t.id));
    if (targets.length === 0) {
      return { syncedCount: 0, needsPermission: false };
    }

    // 確認或申請根目錄讀取權限（授權一次即解鎖全部上千首歌）
    const rootDir = await db.get('dirHandles', 'primary_music_dir');
    const sampleHandle = (rootDir?.handle || handleMap.get(targets[0].id)) as
      | (FileSystemHandle & {
          queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
          requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
        })
      | undefined;

    if (sampleHandle && typeof sampleHandle.queryPermission === 'function') {
      let perm = await sampleHandle.queryPermission({ mode: 'read' });
      if (perm !== 'granted') {
        if (!requestPermissionIfNeeded || typeof sampleHandle.requestPermission !== 'function') {
          return { syncedCount: 0, needsPermission: true };
        }
        perm = await sampleHandle.requestPermission({ mode: 'read' });
        if (perm !== 'granted') {
          return { syncedCount: 0, needsPermission: true };
        }
      }
    }

    const total = targets.length;
    let syncedCount = 0;
    const STAT_CONCURRENCY = 16;
    const COMMIT_BATCH = 64;
    let pendingCommit: Track[] = [];

    const flushCommit = async () => {
      if (pendingCommit.length === 0) return;
      const batch = pendingCommit;
      pendingCommit = [];
      const tx = db.transaction(['tracks'], 'readwrite');
      const store = tx.objectStore('tracks');
      for (const tr of batch) {
        void store.put(tr);
      }
      await tx.done;
      onBatchUpdated?.(batch);
    };

    for (let i = 0; i < total; i += STAT_CONCURRENCY) {
      const slice = targets.slice(i, i + STAT_CONCURRENCY);
      const results = await Promise.all(
        slice.map(async (track) => {
          const handle = handleMap.get(track.id);
          if (!handle) return null;
          try {
            const file = await withTimeout(handle.getFile(), 1200, null);
            if (!file) return null;
            return {
              ...track,
              fileDate: file.lastModified || track.fileDate,
              fileSize: file.size || track.fileSize,
              fileDateSynced: true,
            } as Track;
          } catch {
            return null;
          }
        })
      );

      for (const updated of results) {
        if (updated) {
          pendingCommit.push(updated);
          syncedCount++;
        }
      }

      if (pendingCommit.length >= COMMIT_BATCH) {
        await flushCommit();
      }

      onProgress?.(Math.min(total, i + slice.length), total);
      await new Promise((r) => window.setTimeout(r, 0));
    }

    await flushCommit();
    return { syncedCount, needsPermission: false };
  }

  /**
   * 將目前「單一正在播放的曲目」讀入獨立記憶體 Blob，並依前 12 Bytes 魔數自動校正真實容器 MIME
   * （修復副檔名寫 .mp3 但實際為 MP4/M4A 或 WebM 的音檔播到一半解碼中斷的問題）。
   */
  private async toStablePlaybackObjectUrl(blobOrFile: Blob): Promise<string> {
    if (blobOrFile.size > 0 && blobOrFile.size <= 80 * 1024 * 1024) {
      try {
        const buf = await blobOrFile.arrayBuffer();
        const header = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
        const realMime = sniffAudioMimeFromBytes(header);
        const ownedBlob = new Blob([buf], { type: realMime });
        return URL.createObjectURL(ownedBlob);
      } catch {
        // fallback below
      }
    }
    try {
      const headBuf = await blobOrFile.slice(0, 12).arrayBuffer();
      const realMime = sniffAudioMimeFromBytes(new Uint8Array(headBuf));
      if (realMime && realMime !== blobOrFile.type) {
        return URL.createObjectURL(blobOrFile.slice(0, blobOrFile.size, realMime));
      }
    } catch {
      // ignore
    }
    return URL.createObjectURL(blobOrFile);
  }

  /** 本次開啟期間根資料夾是否已授權（Android 關閉分頁後權限會清空，故僅存在記憶體） */
  private rootDirGranted = false;

  private async getRootDirHandle() {
    const db = await this.getDb();
    const rootRecord = await db.get('dirHandles', 'primary_music_dir');
    return rootRecord?.handle as
      | (FileSystemDirectoryHandle & {
          queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
          requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
        })
      | undefined;
  }

  /** v3.3.3：取得已保存的根音樂資料夾控制代碼，供「重新整理曲庫」免進檔案總管直接重掃 */
  async getSavedRootDirHandle(): Promise<FileSystemDirectoryHandle | null> {
    try {
      return (await this.getRootDirHandle()) ?? null;
    } catch {
      return null;
    }
  }

  /** 【v1.16】Android 滑掉 App 後資料夾權限會被清空：啟動時查詢，供介面顯示「一鍵恢復」橫幅 */
  async getRootPermissionState(): Promise<'none' | 'granted' | 'prompt'> {
    try {
      const root = await this.getRootDirHandle();
      if (!root || typeof root.queryPermission !== 'function') return 'none';
      const perm = await root.queryPermission({ mode: 'read' });
      if (perm === 'granted') {
        this.rootDirGranted = true;
        return 'granted';
      }
      return 'prompt';
    } catch {
      return 'none';
    }
  }

  /** 【v1.16】須由使用者點擊觸發：對根資料夾申請一次讀取權限，之後全部曲目都可直接播放 */
  async ensureRootPermission(): Promise<boolean> {
    try {
      const root = await this.getRootDirHandle();
      if (!root) return false;
      let perm: PermissionState =
        typeof root.queryPermission === 'function'
          ? await root.queryPermission({ mode: 'read' })
          : 'granted';
      if (perm !== 'granted' && typeof root.requestPermission === 'function') {
        perm = await root.requestPermission({ mode: 'read' });
      }
      this.rootDirGranted = perm === 'granted';
      return this.rootDirGranted;
    } catch {
      return false;
    }
  }

  /**
   * 【v1.16 一次授權】Android Chrome 不會把資料夾權限套用到個別保存的檔案控制代碼，
   * 因此先只對 primary_music_dir 申請「一次」權限，再沿相對路徑從資料夾取得檔案，
   * 避免每首歌都跳出授權視窗。沒有根資料夾時才退回單檔授權。
   */
  private async getFileWithSingleGrant(
    trackId: string,
    record: { handle: FileSystemFileHandle; relativePath?: string }
  ): Promise<File | null> {
    type PermHandle = FileSystemHandle & {
      queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
      requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
    };
    const h = record.handle as FileSystemFileHandle & PermHandle;

    // 不支援權限 API（舊瀏覽器）→ 直接讀取
    if (typeof h.queryPermission !== 'function') {
      return await h.getFile();
    }

    // 1) 檔案本身已有權限（電腦版永久授權常見）→ 直接讀取
    if ((await h.queryPermission({ mode: 'read' })) === 'granted') {
      return await h.getFile();
    }

    // 2) 以根資料夾權限一次解鎖
    const db = await this.getDb();
    const rootRecord = await db.get('dirHandles', 'primary_music_dir');
    const root = rootRecord?.handle as (FileSystemDirectoryHandle & PermHandle) | undefined;
    if (root) {
      if (!this.rootDirGranted) {
        let perm: PermissionState =
          typeof root.queryPermission === 'function'
            ? await root.queryPermission({ mode: 'read' })
            : 'granted';
        if (perm !== 'granted' && typeof root.requestPermission === 'function') {
          perm = await root.requestPermission({ mode: 'read' });
        }
        this.rootDirGranted = perm === 'granted';
      }
      if (this.rootDirGranted) {
        // 有些瀏覽器授權資料夾後子檔案會一併生效
        if ((await h.queryPermission({ mode: 'read' })) === 'granted') {
          return await h.getFile();
        }
        const relPath =
          record.relativePath ||
          (trackId.startsWith('handle_') ? trackId.slice('handle_'.length) : '');
        const viaRoot = relPath ? await this.resolveFileFromRoot(root, relPath) : null;
        if (viaRoot) return viaRoot;
      }
      // 根資料夾被拒絕或找不到檔案時，不再逐首跳窗，交由上層顯示錯誤／略過
      return null;
    }

    // 3) 沒有根資料夾（以「選擇檔案」匯入）→ 只能單檔授權
    if (typeof h.requestPermission === 'function') {
      const perm = await h.requestPermission({ mode: 'read' });
      if (perm === 'granted') return await h.getFile();
    }
    return null;
  }

  private async resolveFileFromRoot(
    root: FileSystemDirectoryHandle,
    relativePath: string
  ): Promise<File | null> {
    try {
      const parts = relativePath.split('/').filter(Boolean);
      const fileName = parts.pop();
      if (!fileName) return null;
      let dir = root;
      for (const part of parts) {
        dir = await dir.getDirectoryHandle(part);
      }
      const fh = await dir.getFileHandle(fileName);
      return await fh.getFile();
    } catch {
      return null;
    }
  }

  /**
   * 【v1.18 同名 .lrc 自動載入】若曲目還沒有歌詞，尋找與音檔同名的 .lrc：
   * 1) 本次以「選擇資料夾／檔案」匯入時一併選到的 .lrc
   * 2) 以資料夾控制代碼匯入者，沿相對路徑到同一資料夾找「歌名.lrc」（只用已授權的資料夾，不另跳授權視窗）
   * 找到後永久寫入曲庫，之後不必再讀檔。
   */
  async loadSidecarLyrics(trackId: string): Promise<Track | null> {
    if (this.sidecarLyricsMisses.has(trackId)) return null;
    const db = await this.getDb();
    const existing = await db.get('tracks', trackId);
    if (!existing || existing.lyrics?.trim()) return null;

    let text: string | null = null;
    const sessionLrc = this.sessionLrcFiles.get(trackId);
    if (sessionLrc) {
      text = await withTimeout(sessionLrc.text(), 3000, null);
    }

    if (!text) {
      const handleRecord = await db.get('audioHandles', trackId);
      const relPath =
        handleRecord?.relativePath ||
        (trackId.startsWith('handle_') ? trackId.slice('handle_'.length) : '');
      const rootRecord = await db.get('dirHandles', 'primary_music_dir');
      const root = rootRecord?.handle as
        | (FileSystemDirectoryHandle & {
            queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
          })
        | undefined;
      if (relPath && root) {
        let granted = this.rootDirGranted;
        if (!granted) {
          granted =
            typeof root.queryPermission !== 'function' ||
            (await root.queryPermission({ mode: 'read' })) === 'granted';
        }
        if (granted) {
          const lrcPath = relPath.replace(/\.[^./]+$/, '') + '.lrc';
          const lrcFile = await this.resolveFileFromRoot(root, lrcPath);
          if (lrcFile) text = await withTimeout(lrcFile.text(), 3000, null);
        } else {
          // 尚未授權（例如手機剛開啟）：先不記為找不到，授權後再試
          return null;
        }
      }
    }

    const cleaned = text?.replace(/^\uFEFF/, '').trim();
    if (!cleaned) {
      this.sidecarLyricsMisses.add(trackId);
      return null;
    }
    const updated: Track = { ...existing, lyrics: cleaned };
    await db.put('tracks', updated);
    this.sessionLrcFiles.delete(trackId);
    return updated;
  }

  /** v1.19：避免同時執行多次全庫掃描 */
  private sidecarScanPromise: Promise<number> | null = null;

  /**
   * 【v1.19 背景掃描同名 .lrc】一次替全部「還沒有歌詞」的曲目找同名歌詞：
   * 1) 本次以「選擇資料夾／檔案」匯入時一併選到的 .lrc
   * 2) 已授權的 primary_music_dir：遞迴列出所有 .lrc 後以相對路徑配對（絕不呼叫 requestPermission，不跳視窗）
   * 回傳新寫入歌詞的曲目數。
   */
  scanAllSidecarLyrics(onProgress?: (processed: number, total: number) => void): Promise<number> {
    if (!this.sidecarScanPromise) {
      this.sidecarScanPromise = this.runSidecarScan(onProgress).finally(() => {
        this.sidecarScanPromise = null;
      });
    }
    return this.sidecarScanPromise;
  }

  private async runSidecarScan(
    onProgress?: (processed: number, total: number) => void
  ): Promise<number> {
    const db = await this.getDb();
    const allTracks = await db.getAll('tracks');
    if (allTracks.length === 0) return 0;

    // 已授權的根資料夾 → 列出所有 .lrc（鍵：相對路徑去副檔名、小寫）
    let rootLrc: Map<string, FileSystemFileHandle> | null = null;
    const root = await this.getRootDirHandle();
    if (root) {
      let granted = this.rootDirGranted;
      if (!granted) {
        try {
          granted =
            typeof root.queryPermission !== 'function' ||
            (await root.queryPermission({ mode: 'read' })) === 'granted';
        } catch {
          granted = false;
        }
        if (granted) this.rootDirGranted = true;
      }
      if (granted) {
        rootLrc = new Map();
        await this.collectLrcHandles(root, '', 0, rootLrc);
      }
    }

    const handleRecords = rootLrc ? await db.getAll('audioHandles') : [];
    const relPathById = new Map<string, string>();
    for (const rec of handleRecords) {
      if (rec.relativePath) relPathById.set(rec.id, rec.relativePath);
    }

    const updates: Track[] = [];
    let processed = 0;
    let saved = 0;
    for (const track of allTracks) {
      processed += 1;
      let text: string | null = null;
      const sessionLrc = this.sessionLrcFiles.get(track.id);
      if (sessionLrc) {
        text = await withTimeout(sessionLrc.text(), 3000, null);
      }
      if (!text && rootLrc && rootLrc.size > 0) {
        const relPath =
          relPathById.get(track.id) ||
          (track.id.startsWith('handle_') ? track.id.slice('handle_'.length) : '');
        const lrcHandle = relPath
          ? rootLrc.get(relPath.replace(/\.[^./]+$/, '').toLowerCase())
          : undefined;
        if (lrcHandle) {
          try {
            const file = await lrcHandle.getFile();
            text = await withTimeout(file.text(), 3000, null);
          } catch {
            text = null;
          }
        }
      }
      const cleaned = text?.replace(/^\uFEFF/, '').trim();
      if (cleaned) {
        if ((track.lyrics ?? '').trim() !== cleaned) {
          updates.push({ ...track, lyrics: cleaned });
        }
        this.sessionLrcFiles.delete(track.id);
        this.sidecarLyricsMisses.delete(track.id);
      } else if (rootLrc && !track.lyrics?.trim()) {
        // 已完整查過（根資料夾已授權）才記為找不到；尚未授權者留待授權後再試
        this.sidecarLyricsMisses.add(track.id);
      }

      if (updates.length >= 50) {
        saved += await this.saveLyricsBatch(db, updates.splice(0));
      }
      if (processed % 100 === 0) {
        onProgress?.(processed, allTracks.length);
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }
    if (updates.length) saved += await this.saveLyricsBatch(db, updates);
    onProgress?.(allTracks.length, allTracks.length);
    return saved;
  }

  /**
   * 【v1.21 歌詞包匯入】Android APK 無法讀取音檔旁的 .lrc，改由使用者一次選取 echo-lyrics-pack.json。
   * 配對順序（皆不分大小寫、不含副檔名）：
   * 1) 相對路徑完全相同
   * 2) 路徑尾端相同且唯一（綁定的是音樂總資料夾底下的子資料夾時）
   * 3) 檔名相同且在歌詞包中唯一
   * 允許覆蓋更新既有舊歌詞（僅在內容有變化時寫入），以批次交易保存。
   */
  async importLyricsPack(lyrics: Record<string, string>): Promise<{ matched: number; total: number }> {
    const norm = (p: string) =>
      p.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.[^./]+$/, '').toLowerCase();
    const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);

    const byPath = new Map<string, string>();
    const byBase = new Map<string, string[]>();
    for (const [rawKey, text] of Object.entries(lyrics)) {
      if (typeof text !== 'string') continue;
      const cleaned = text.replace(/^\uFEFF/, '').trim();
      if (!cleaned) continue;
      const key = norm(rawKey);
      byPath.set(key, cleaned);
      const base = baseOf(key);
      const list = byBase.get(base);
      if (list) list.push(key);
      else byBase.set(base, [key]);
    }

    const db = await this.getDb();
    const [allTracks, handleRecords] = await Promise.all([db.getAll('tracks'), db.getAll('audioHandles')]);
    const relPathById = new Map<string, string>();
    for (const rec of handleRecords) {
      if (rec.relativePath) relPathById.set(rec.id, rec.relativePath);
    }

    const findLyrics = (track: Track): string | null => {
      const rel =
        relPathById.get(track.id) ||
        (track.id.startsWith('handle_') ? track.id.slice('handle_'.length) : '');
      const fileKey = norm(track.fileName || '');
      if (rel) {
        const relKey = norm(rel);
        const exact = byPath.get(relKey);
        if (exact) return exact;
        const candidates = byBase.get(baseOf(relKey)) ?? [];
        const suffix = candidates.filter(
          (k) => k.endsWith(`/${relKey}`) || relKey.endsWith(`/${k}`)
        );
        if (suffix.length === 1) return byPath.get(suffix[0]) ?? null;
      }
      const base = baseOf(fileKey);
      if (!base) return null;
      const sameName = byBase.get(base) ?? [];
      return sameName.length === 1 ? byPath.get(sameName[0]) ?? null : null;
    };

    const updates: Track[] = [];
    let matched = 0;
    for (const track of allTracks) {
      const text = findLyrics(track);
      if (!text) continue;
      if ((track.lyrics ?? '').trim() === text) continue;
      updates.push({ ...track, lyrics: text });
      this.sidecarLyricsMisses.delete(track.id);
      if (updates.length >= 100) matched += await this.saveLyricsBatch(db, updates.splice(0));
    }
    if (updates.length) matched += await this.saveLyricsBatch(db, updates);
    return { matched, total: byPath.size };
  }

  /** 以單一交易批次寫入歌詞，回傳成功筆數 */
  private async saveLyricsBatch(db: IDBPDatabase<MuseBoxDB>, batch: Track[]): Promise<number> {
    try {
      const tx = db.transaction('tracks', 'readwrite');
      await Promise.all([...batch.map((t) => tx.store.put(t)), tx.done]);
      return batch.length;
    } catch {
      // 寫入失敗就略過這批，下次掃描再試
      return 0;
    }
  }

  private async collectLrcHandles(
    dir: FileSystemDirectoryHandle,
    prefix: string,
    depth: number,
    out: Map<string, FileSystemFileHandle>
  ): Promise<void> {
    if (depth > 8) return;
    try {
      const iterable = dir as FileSystemDirectoryHandle & {
        values(): AsyncIterable<FileSystemHandle>;
      };
      for await (const entry of iterable.values()) {
        if (entry.name.startsWith('.')) continue;
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.kind === 'directory') {
          if (isDuplicateFolderName(entry.name)) continue;
          await this.collectLrcHandles(entry as FileSystemDirectoryHandle, rel, depth + 1, out);
        } else if (/\.lrc$/i.test(entry.name)) {
          out.set(rel.replace(/\.[^./]+$/, '').toLowerCase(), entry as FileSystemFileHandle);
        }
      }
    } catch {
      // 無法列出的子資料夾略過
    }
  }

  async getTrackAudioUrl(trackId: string): Promise<string | null> {
    const sessionLoader = this.sessionBlobLoaders.get(trackId);
    if (sessionLoader) {
      try {
        const blob = await sessionLoader();
        return await this.toStablePlaybackObjectUrl(blob);
      } catch {
        // continue fallback
      }
    }

    const db = await this.getDb();

    const handleRecord = await db.get('audioHandles', trackId);
    if (handleRecord?.handle) {
      try {
        const file = await this.getFileWithSingleGrant(trackId, handleRecord);
        if (file) {
          void this.lazyUpdateTrackFromFile(trackId, file);
          return await this.toStablePlaybackObjectUrl(file);
        }
      } catch {
        // fallback to audioBlobs
      }
    }

    const record = await db.get('audioBlobs', trackId);
    if (!record?.blob) return null;
    return await this.toStablePlaybackObjectUrl(record.blob);
  }

  private async lazyUpdateTrackFromFile(trackId: string, file: File): Promise<void> {
    try {
      const db = await this.getDb();
      const existing = await db.get('tracks', trackId);
      if (!existing || existing.fileSize > 0) return;

      const enriched = await parseAudioHeaderEnrichment(file, file.name, true);
      const updated: Track = {
        ...existing,
        fileSize: file.size,
        fileDate: file.lastModified || existing.fileDate,
        fileDateSynced: true,
        coverDataUrl: existing.coverDataUrl || enriched.coverDataUrl,
        lyrics: existing.lyrics || enriched.lyrics,
        title: existing.isArtistManual ? existing.title : enriched.title || existing.title,
        artist: existing.isArtistManual ? existing.artist : enriched.artist || existing.artist,
        language: existing.isLanguageManual
          ? existing.language
          : enriched.language || existing.language,
      };
      await db.put('tracks', updated);
    } catch {
      // ignore
    }
  }

  releaseTrackAudioUrl(url: string): void {
    if (url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  }

  async updateTrackMetadata(trackId: string, patch: TrackEditablePatch): Promise<Track | null> {
    const db = await this.getDb();
    const existing = await db.get('tracks', trackId);
    if (!existing) return null;
    const updated: Track = { ...existing, ...patch };
    await db.put('tracks', updated);
    return updated;
  }

  async deleteTrack(trackId: string): Promise<void> {
    this.sessionBlobLoaders.delete(trackId);
    const db = await this.getDb();
    const playlists = await db.getAll('playlists');
    const tx = db.transaction(['tracks', 'audioBlobs', 'audioHandles', 'playlists'], 'readwrite');
    await tx.objectStore('tracks').delete(trackId);
    await tx.objectStore('audioBlobs').delete(trackId);
    await tx.objectStore('audioHandles').delete(trackId);

    for (const pl of playlists) {
      if (pl.trackIds.includes(trackId)) {
        await tx.objectStore('playlists').put({
          ...pl,
          trackIds: pl.trackIds.filter((id) => id !== trackId),
          updatedAt: Date.now(),
        });
      }
    }
    await tx.done;
  }

  async clearAllLocalData(): Promise<void> {
    this.sessionBlobLoaders.clear();
    const db = await this.getDb();
    const tx = db.transaction(
      ['tracks', 'audioBlobs', 'audioHandles', 'dirHandles', 'playlists'],
      'readwrite'
    );
    await Promise.all([
      tx.objectStore('tracks').clear(),
      tx.objectStore('audioBlobs').clear(),
      tx.objectStore('audioHandles').clear(),
      tx.objectStore('dirHandles').clear(),
      tx.objectStore('playlists').clear(),
      tx.done,
    ]);
  }

  async getAllPlaylists(): Promise<Playlist[]> {
    const db = await this.getDb();
    const list = await db.getAll('playlists');
    return list.sort((a, b) => a.createdAt - b.createdAt);
  }

  async savePlaylist(playlist: Playlist): Promise<void> {
    const db = await this.getDb();
    await db.put('playlists', playlist);
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('playlists', playlistId);
  }

  async exportBackupJson(): Promise<string> {
    const [tracks, playlists] = await Promise.all([this.getAllTracks(), this.getAllPlaylists()]);
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      playlists,
      trackOverrides: tracks.map((t) => ({
        id: t.id,
        fileName: t.fileName,
        title: t.title,
        artist: t.artist,
        album: t.album,
        language: t.language,
        isFavorite: t.isFavorite,
        playCount: t.playCount,
        isArtistManual: t.isArtistManual,
        isLanguageManual: t.isLanguageManual,
        genres: t.genres,
        isGenreManual: t.isGenreManual,
        seasons: t.seasons,
        isSeasonManual: t.isSeasonManual,
      })),
    };
    return JSON.stringify(payload, null, 2);
  }

  async importBackupJson(
    jsonText: string
  ): Promise<{ playlistsImported: number; tracksUpdated: number }> {
    const parsed = JSON.parse(jsonText);
    const db = await this.getDb();
    let playlistsImported = 0;
    let tracksUpdated = 0;

    if (Array.isArray(parsed.trackOverrides)) {
      const allTracks = await db.getAll('tracks');
      const byFileName = new Map(allTracks.map((t) => [t.fileName, t]));

      for (const item of parsed.trackOverrides) {
        const target = (await db.get('tracks', item.id)) || byFileName.get(item.fileName);
        if (target) {
          await db.put('tracks', {
            ...target,
            title: item.title ?? target.title,
            artist: item.artist ?? target.artist,
            album: item.album ?? target.album,
            language: item.language ?? target.language,
            isFavorite: Boolean(item.isFavorite ?? target.isFavorite),
            isArtistManual: item.isArtistManual ?? target.isArtistManual,
            isLanguageManual: item.isLanguageManual ?? target.isLanguageManual,
            genres: Array.isArray(item.genres) ? item.genres : target.genres,
            isGenreManual: item.isGenreManual ?? target.isGenreManual,
            seasons: Array.isArray(item.seasons) ? item.seasons : target.seasons,
            isSeasonManual: item.isSeasonManual ?? target.isSeasonManual,
          });
          tracksUpdated++;
        }
      }
    }

    if (Array.isArray(parsed.playlists)) {
      const allTracks = await db.getAll('tracks');
      const validIds = new Set(allTracks.map((t) => t.id));
      for (const pl of parsed.playlists as Playlist[]) {
        if (pl?.id && pl?.name && Array.isArray(pl.trackIds)) {
          await db.put('playlists', {
            ...pl,
            trackIds: pl.trackIds.filter((id) => validIds.has(id)),
            updatedAt: Date.now(),
          });
          playlistsImported++;
        }
      }
    }

    return { playlistsImported, tracksUpdated };
  }
}
