import { Playlist, StorageSourceType, Track } from '../types/music';

export type TrackEditablePatch = Partial<
  Pick<
    Track,
    | 'title'
    | 'artist'
    | 'album'
    | 'language'
    | 'duration'
    | 'isFavorite'
    | 'playCount'
    | 'lastPlayedAt'
    | 'isArtistManual'
    | 'isLanguageManual'
  >
>;

export interface ImportResult {
  added: Track[];
  skipped: number;
  failed: number;
}

/**
 * 統一音樂資料存取介面 (Storage Adapter Pattern)
 * - 現階段由 LocalMusicRepository 實作（方案 B：純本機音檔 + IndexedDB 持久化）
 * - 長期擴充可無縫切換或並聯 RemoteStreamRepository（方案 A：個人主機串流同步）
 */
export interface IMusicRepository {
  readonly mode: StorageSourceType;

  init(): Promise<void>;

  getAllTracks(): Promise<Track[]>;

  importFiles(
    files: File[],
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult>;

  /** 取得可供 HTMLAudioElement 播放的 URL（本機為 ObjectURL，遠端為 HTTP Range Stream URL） */
  getTrackAudioUrl(trackId: string): Promise<string | null>;

  /** 釋放不再使用的本機 ObjectURL 記憶體 */
  releaseTrackAudioUrl(url: string): void;

  updateTrackMetadata(trackId: string, patch: TrackEditablePatch): Promise<Track | null>;

  deleteTrack(trackId: string): Promise<void>;

  clearAllLocalData(): Promise<void>;

  getAllPlaylists(): Promise<Playlist[]>;

  savePlaylist(playlist: Playlist): Promise<void>;

  deletePlaylist(playlistId: string): Promise<void>;

  exportBackupJson(): Promise<string>;

  importBackupJson(jsonText: string): Promise<{ playlistsImported: number; tracksUpdated: number }>;
}
