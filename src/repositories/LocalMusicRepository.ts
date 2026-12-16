import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { Playlist, Track } from '../types/music';
import {
  buildLocalTrackId,
  isSupportedAudioFile,
  parseLocalAudioFile,
} from '../utils/audioParser';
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
  playlists: {
    key: string;
    value: Playlist;
  };
}

const DB_NAME = 'musebox-local-db';
const DB_VERSION = 1;

export class LocalMusicRepository implements IMusicRepository {
  public readonly mode = 'local' as const;
  private dbPromise: Promise<IDBPDatabase<MuseBoxDB>> | null = null;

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

  async importFiles(
    files: File[],
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    const audioFiles = files.filter(isSupportedAudioFile);
    const db = await this.getDb();
    const added: Track[] = [];
    let skipped = 0;

    for (let i = 0; i < audioFiles.length; i++) {
      const file = audioFiles[i];
      const candidateId = buildLocalTrackId(file);
      const existing = await db.get('tracks', candidateId);

      if (existing) {
        // 確保音訊本體存在，但不覆蓋使用者已編輯的分類、最愛與播放次數
        const existingBlob = await db.get('audioBlobs', candidateId);
        if (!existingBlob) {
          await db.put('audioBlobs', { id: candidateId, blob: file });
        }
        skipped++;
      } else {
        const track = await parseLocalAudioFile(file);
        const tx = db.transaction(['tracks', 'audioBlobs'], 'readwrite');
        await Promise.all([
          tx.objectStore('tracks').put(track),
          tx.objectStore('audioBlobs').put({ id: track.id, blob: file }),
          tx.done,
        ]);
        added.push(track);
      }

      onProgress?.(i + 1, audioFiles.length);
    }

    return { added, skipped };
  }

  async getTrackAudioUrl(trackId: string): Promise<string | null> {
    const db = await this.getDb();
    const record = await db.get('audioBlobs', trackId);
    if (!record?.blob) return null;
    return URL.createObjectURL(record.blob);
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
    const db = await this.getDb();
    const playlists = await db.getAll('playlists');
    const tx = db.transaction(['tracks', 'audioBlobs', 'playlists'], 'readwrite');
    await tx.objectStore('tracks').delete(trackId);
    await tx.objectStore('audioBlobs').delete(trackId);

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
    const db = await this.getDb();
    const tx = db.transaction(['tracks', 'audioBlobs', 'playlists'], 'readwrite');
    await Promise.all([
      tx.objectStore('tracks').clear(),
      tx.objectStore('audioBlobs').clear(),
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
      version: 1,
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
