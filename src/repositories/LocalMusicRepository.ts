import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { Playlist, Track } from '../types/music';
import {
  FastHandleEntry,
  buildHandleTrackId,
  buildLocalTrackId,
  buildTrackFromNameInstant,
  isSupportedAudioFile,
  parseAudioHeaderEnrichment,
  withTimeout,
} from '../utils/audioParser';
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

/** 單次匯入若小於 25 首且總容量小於 180MB，才將二進位音檔複製進 IndexedDB；超大曲庫（如 1800 首 / 17GB）一律走免複製直讀！ */
const MAX_PERSIST_BLOB_COUNT = 25;
const MAX_PERSIST_BLOB_BYTES = 180 * 1024 * 1024;

export class LocalMusicRepository implements IMusicRepository {
  public readonly mode = 'local' as const;
  private dbPromise: Promise<IDBPDatabase<MuseBoxDB>> | null = null;

  /** 記憶體內免複製音檔快取（供單次選取上千個 File 或掛載數 GB .zip 壓縮包時零拷貝即時播放） */
  private sessionBlobLoaders = new Map<string, () => Promise<Blob>>();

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

  /**
   * 【千首歌秒速匯入核心】直接將資料夾內所有音檔的 FileSystemFileHandle 批次寫入 IndexedDB（每 120 首合併為單一 Transaction）
   * 1,819 首歌曲（17.7 GB）只需約 1 秒完成匯入，硬碟額外佔用 0 MB！
   */
  async importFastHandles(
    entries: FastHandleEntry[],
    rootDirHandle?: FileSystemDirectoryHandle,
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    const total = entries.length;
    if (total === 0) return { added: [], skipped: 0, failed: 0 };

    const db = await this.getDb();
    if (rootDirHandle) {
      await withTimeout(
        db.put('dirHandles', { id: 'primary_music_dir', handle: rootDirHandle }),
        2000,
        ''
      );
    }

    const existingTrackIds = new Set(await db.getAllKeys('tracks'));
    const added: Track[] = [];
    let skipped = 0;
    let failed = 0;

    const CHUNK_SIZE = 120;
    for (let start = 0; start < total; start += CHUNK_SIZE) {
      const chunk = entries.slice(start, start + CHUNK_SIZE);
      try {
        const tx = db.transaction(['tracks', 'audioHandles'], 'readwrite');
        const trackStore = tx.objectStore('tracks');
        const handleStore = tx.objectStore('audioHandles');

        for (const item of chunk) {
          const id = buildHandleTrackId(item.relativePath);
          const folderParts = item.relativePath.split('/');
          const albumHint =
            folderParts.length > 1 ? folderParts[folderParts.length - 2] : undefined;

          if (existingTrackIds.has(id)) {
            void handleStore.put({ id, handle: item.handle });
            skipped++;
          } else {
            const track = buildTrackFromNameInstant({
              id,
              fileName: item.name,
              albumHint,
            });
            void trackStore.put(track);
            void handleStore.put({ id, handle: item.handle });
            existingTrackIds.add(id);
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

  /**
   * 【一般 File 陣列匯入（支援 webkitdirectory 1,800 首或手機多選）】
   * - 大量檔案（> 25 首或 > 180MB）：零拷貝掛載於記憶體 sessionBlobLoaders，並批次寫入曲庫與歌單索引，1 秒完成不卡第 46 首！
   * - 少量檔案（<= 25 首）：一併持久化保存音檔 Blob 至 IndexedDB。
   */
  async importFiles(
    files: File[],
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    const audioFiles = files.filter(isSupportedAudioFile);
    const total = audioFiles.length;
    if (total === 0) return { added: [], skipped: 0, failed: 0 };

    const totalBytes = audioFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    const shouldPersistBlobs =
      total <= MAX_PERSIST_BLOB_COUNT && totalBytes <= MAX_PERSIST_BLOB_BYTES;

    const db = await this.getDb();
    const existingTrackIds = new Set(await db.getAllKeys('tracks'));
    const added: Track[] = [];
    let skipped = 0;
    let failed = 0;

    if (!shouldPersistBlobs) {
      // 超大批次模式（例如一次選取幾百或 1800 首歌）：完全不複製數十 GB ArrayBuffer 進 IndexedDB！
      const CHUNK_SIZE = 150;
      for (let start = 0; start < total; start += CHUNK_SIZE) {
        const chunk = audioFiles.slice(start, start + CHUNK_SIZE);
        try {
          const tx = db.transaction(['tracks'], 'readwrite');
          const trackStore = tx.objectStore('tracks');

          for (const file of chunk) {
            const id = buildLocalTrackId(file);
            this.sessionBlobLoaders.set(id, async () => file);

            const relPath =
              (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
            const relParts = relPath.split('/').filter(Boolean);
            const albumHint = relParts.length > 1 ? relParts[relParts.length - 2] : undefined;

            if (existingTrackIds.has(id)) {
              skipped++;
            } else {
              const track = buildTrackFromNameInstant({
                id,
                fileName: file.name,
                albumHint,
                fileSize: file.size,
                fileDate: file.lastModified || Date.now(),
                mimeType: file.type,
              });
              void trackStore.put(track);
              existingTrackIds.add(id);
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

    // 少量檔案模式（<= 25 首）：讀取檔頭標籤並將音檔持久化存入 IndexedDB
    for (let i = 0; i < total; i++) {
      const file = audioFiles[i];
      try {
        const id = buildLocalTrackId(file);
        this.sessionBlobLoaders.set(id, async () => file);

        const buffer = await withTimeout(file.arrayBuffer(), 6000, null);
        const safeBlob = buffer
          ? new Blob([buffer], { type: file.type || 'audio/mpeg' })
          : file;

        if (existingTrackIds.has(id)) {
          await withTimeout(db.put('audioBlobs', { id, blob: safeBlob }), 5000, '');
          skipped++;
        } else {
          const baseTrack = buildTrackFromNameInstant({
            id,
            fileName: file.name,
            fileSize: file.size,
            fileDate: file.lastModified || Date.now(),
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

          const tx = db.transaction(['tracks', 'audioBlobs'], 'readwrite');
          await tx.objectStore('tracks').put(finalTrack);
          await tx.objectStore('audioBlobs').put({ id, blob: safeBlob });
          await tx.done;

          existingTrackIds.add(id);
          added.push(finalTrack);
        }
      } catch {
        failed++;
      }

      onProgress?.(i + 1, total);
      await new Promise((r) => window.setTimeout(r, 0));
    }

    return { added, skipped, failed };
  }

  /**
   * 【大型 .zip 音樂包秒速掛載】不預先解壓整包 GB 級檔案，點擊播放時才即時切片解壓單曲！
   */
  async importLazyZipEntries(
    entries: LazyZipTrackEntry[],
    zipLastModified: number,
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    const total = entries.length;
    if (total === 0) return { added: [], skipped: 0, failed: 0 };

    const totalBytes = entries.reduce((acc, e) => acc + e.uncompressedSize, 0);
    const shouldPersistBlobs =
      total <= MAX_PERSIST_BLOB_COUNT && totalBytes <= MAX_PERSIST_BLOB_BYTES;

    const db = await this.getDb();
    const existingTrackIds = new Set(await db.getAllKeys('tracks'));
    const added: Track[] = [];
    let skipped = 0;
    let failed = 0;

    const CHUNK_SIZE = 150;
    for (let start = 0; start < total; start += CHUNK_SIZE) {
      const chunk = entries.slice(start, start + CHUNK_SIZE);
      try {
        const tx = db.transaction(['tracks'], 'readwrite');
        const trackStore = tx.objectStore('tracks');

        for (const entry of chunk) {
          const id = buildLocalTrackId({
            name: entry.baseName,
            size: entry.uncompressedSize,
          });
          this.sessionBlobLoaders.set(id, entry.loadBlob);

          if (existingTrackIds.has(id)) {
            skipped++;
          } else {
            const track = buildTrackFromNameInstant({
              id,
              fileName: entry.baseName,
              albumHint: entry.folderHint || undefined,
              fileSize: entry.uncompressedSize,
              fileDate: zipLastModified,
              mimeType: entry.mimeType,
            });
            void trackStore.put(track);
            existingTrackIds.add(id);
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

    // 若是小型 ZIP（<= 25 首），順便將解壓後的音檔存入 IndexedDB 供重開機免重選播放
    if (shouldPersistBlobs) {
      for (const entry of entries) {
        try {
          const id = buildLocalTrackId({
            name: entry.baseName,
            size: entry.uncompressedSize,
          });
          const blob = await entry.loadBlob();
          await db.put('audioBlobs', { id, blob });
        } catch {
          // ignore
        }
      }
    }

    return { added, skipped, failed };
  }

  /**
   * 播放單曲時取得音訊 URL，並順手補齊該曲的真實檔案日期與內嵌封面（Lazy On-Demand Enrichment）
   */
  async getTrackAudioUrl(trackId: string): Promise<string | null> {
    // 1. 優先檢查當次執行階段已掛載的零拷貝 File / ZIP 切片
    const sessionLoader = this.sessionBlobLoaders.get(trackId);
    if (sessionLoader) {
      try {
        const blob = await sessionLoader();
        return URL.createObjectURL(blob);
      } catch {
        // continue fallback
      }
    }

    const db = await this.getDb();

    // 2. 檢查持久化儲存的 FileSystemFileHandle（電腦與支援資料夾授權之 Android Chrome）
    const handleRecord = await db.get('audioHandles', trackId);
    if (handleRecord?.handle) {
      try {
        const h = handleRecord.handle as FileSystemFileHandle & {
          queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
          requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
        };

        if (typeof h.queryPermission === 'function') {
          let perm = await h.queryPermission({ mode: 'read' });
          if (perm !== 'granted') {
            // 先嘗試對根目錄控制代碼一次性申請授權（點一次即可解鎖全部 1800 首歌！）
            const rootDir = await db.get('dirHandles', 'primary_music_dir');
            const dirWithPerm = rootDir?.handle as
              | (FileSystemDirectoryHandle & {
                  requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionState>;
                })
              | undefined;
            if (dirWithPerm && typeof dirWithPerm.requestPermission === 'function') {
              await dirWithPerm.requestPermission({ mode: 'read' }).catch(() => {});
              perm = await h.queryPermission({ mode: 'read' });
            }
            if (perm !== 'granted' && typeof h.requestPermission === 'function') {
              perm = await h.requestPermission({ mode: 'read' });
            }
          }
          if (perm === 'granted') {
            const file = await h.getFile();
            // 背景更新真實檔案修改日期與大小
            void this.lazyUpdateTrackFromFile(trackId, file);
            return URL.createObjectURL(file);
          }
        } else {
          const file = await handleRecord.handle.getFile();
          void this.lazyUpdateTrackFromFile(trackId, file);
          return URL.createObjectURL(file);
        }
      } catch {
        // fallback to audioBlobs
      }
    }

    // 3. 讀取持久化保存於 IndexedDB 的 Blob
    const record = await db.get('audioBlobs', trackId);
    if (!record?.blob) return null;
    return URL.createObjectURL(record.blob);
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
        coverDataUrl: existing.coverDataUrl || enriched.coverDataUrl,
        title: existing.isArtistManual ? existing.title : enriched.title || existing.title,
        artist: existing.isArtistManual ? existing.artist : enriched.artist || existing.artist,
        language: existing.isLanguageManual
          ? existing.language
          : enriched.language || existing.language,
      };
      await db.put('tracks', updated);
    } catch {
      // ignore background enrichment failure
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
