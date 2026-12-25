import { Playlist, Track } from '../types/music';
import { IMusicRepository, ImportResult, TrackEditablePatch } from './IMusicRepository';

/**
 * 【方案 A 長期擴充預留模組】個人主機串流模式 (RemoteStreamRepository)
 *
 * 未來只需啟動後端 API（如 Python FastAPI / Node.js），提供：
 * - GET  /api/tracks          取得曲庫清單與智慧分類標籤
 * - GET  /api/stream/:id      支援 HTTP Range (206 Partial Content) 的音訊串流
 * - PATCH /api/tracks/:id     同步創作者、語言與最愛狀態
 * - GET/PUT /api/playlists    跨電腦與 Android 手機即時同步自訂歌單順序
 *
 * 前端播放器與 UI 元件完全透過 IMusicRepository 互動，無須改動介面邏輯即可切換至此模式。
 */
export class RemoteStreamRepository implements IMusicRepository {
  public readonly mode = 'remote' as const;

  constructor(private readonly baseUrl: string) {}

  private endpoint(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}${path}`;
  }

  async init(): Promise<void> {
    const res = await fetch(this.endpoint('/api/health'));
    if (!res.ok) {
      throw new Error(`無法連線至個人音樂主機 (${res.status})`);
    }
  }

  async getAllTracks(): Promise<Track[]> {
    const res = await fetch(this.endpoint('/api/tracks'));
    if (!res.ok) throw new Error('讀取遠端曲庫失敗');
    return res.json();
  }

  async importFiles(
    files: File[],
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult> {
    const added: Track[] = [];
    for (let i = 0; i < files.length; i++) {
      const form = new FormData();
      form.append('file', files[i]);
      const res = await fetch(this.endpoint('/api/tracks/upload'), {
        method: 'POST',
        body: form,
      });
      if (res.ok) {
        added.push(await res.json());
      }
      onProgress?.(i + 1, files.length);
    }
    return { added, skipped: 0, failed: files.length - added.length };
  }

  async getTrackAudioUrl(trackId: string): Promise<string | null> {
    return this.endpoint(`/api/stream/${encodeURIComponent(trackId)}`);
  }

  releaseTrackAudioUrl(_url: string): void {
    // 遠端 HTTP URL 無須 revokeObjectURL
  }

  async updateTrackMetadata(trackId: string, patch: TrackEditablePatch): Promise<Track | null> {
    const res = await fetch(this.endpoint(`/api/tracks/${encodeURIComponent(trackId)}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return res.ok ? res.json() : null;
  }

  async deleteTrack(trackId: string): Promise<void> {
    await fetch(this.endpoint(`/api/tracks/${encodeURIComponent(trackId)}`), {
      method: 'DELETE',
    });
  }

  async clearAllLocalData(): Promise<void> {
    // 遠端模式不清除伺服器曲庫
  }

  async getAllPlaylists(): Promise<Playlist[]> {
    const res = await fetch(this.endpoint('/api/playlists'));
    if (!res.ok) throw new Error('讀取遠端歌單失敗');
    return res.json();
  }

  async savePlaylist(playlist: Playlist): Promise<void> {
    const res = await fetch(this.endpoint(`/api/playlists/${encodeURIComponent(playlist.id)}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(playlist),
    });
    if (!res.ok) throw new Error('儲存遠端歌單失敗');
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    await fetch(this.endpoint(`/api/playlists/${encodeURIComponent(playlistId)}`), {
      method: 'DELETE',
    });
  }

  async exportBackupJson(): Promise<string> {
    const res = await fetch(this.endpoint('/api/backup/export'));
    return res.text();
  }

  async importBackupJson(
    jsonText: string
  ): Promise<{ playlistsImported: number; tracksUpdated: number }> {
    const res = await fetch(this.endpoint('/api/backup/import'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: jsonText,
    });
    return res.json();
  }
}
