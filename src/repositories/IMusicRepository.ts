import { Playlist, StorageSourceType, Track } from '../types/music';
import { FastHandleEntry } from '../utils/audioParser';
import { LazyZipTrackEntry } from '../utils/zipExtractor';

export type TrackEditablePatch = Partial<
  Pick<
    Track,
    | 'title'
    | 'artist'
    | 'album'
    | 'language'
    | 'duration'
    | 'fileDate'
    | 'fileSize'
    | 'coverDataUrl'
    | 'lyrics'
    | 'isFavorite'
    | 'playCount'
    | 'lastPlayedAt'
    | 'isArtistManual'
    | 'isLanguageManual'
    | 'genres'
    | 'isGenreManual'
    | 'seasons'
    | 'isSeasonManual'
  >
>;

export interface ImportResult {
  added: Track[];
  skipped: number;
  failed: number;
  /** v1.30：資料夾掃描後的失效曲目清理結果 */
  cleanup?: { removed: number; skippedTooMany?: boolean };
}

export interface IMusicRepository {
  readonly mode: StorageSourceType;

  init(): Promise<void>;

  getAllTracks(): Promise<Track[]>;

  importFiles(
    files: File[],
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult>;

  importFastHandles?(
    entries: FastHandleEntry[],
    rootDirHandle?: FileSystemDirectoryHandle,
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult>;

  importLazyZipEntries?(
    entries: LazyZipTrackEntry[],
    zipLastModified: number,
    onProgress?: (processed: number, total: number) => void
  ): Promise<ImportResult>;

  /** v1.29：依改名對照表合併殘留的舊檔名曲目，回傳合併數量 */
  mergeRenamedGhostsFromMap?(): Promise<number>;

  /** v1.30：復原上一次的失效曲目清理，回傳復原數量 */
  restoreLastCleanup?(): Promise<number>;

  /** v1.32：歌曲檔案位置（音樂資料夾內的相對路徑，前面加上資料夾名稱）；不知道時回傳 null */
  getTrackFileLocation?(trackId: string): Promise<string | null>;

  getTrackAudioUrl(trackId: string): Promise<string | null>;

  /** v1.18：曲目沒有歌詞時，自動載入與音檔同名的 .lrc，成功則回傳更新後的曲目 */
  loadSidecarLyrics?(trackId: string): Promise<Track | null>;

  /** v1.19：背景掃描全部曲目的同名 .lrc（不跳授權視窗），回傳新寫入歌詞的曲目數 */
  scanAllSidecarLyrics?(onProgress?: (processed: number, total: number) => void): Promise<number>;

  /** v1.21：匯入歌詞包（{ 相對路徑去副檔名: lrc 文字 }），依檔名配對並覆蓋更新有變動的曲目 */
  importLyricsPack?(lyrics: Record<string, string>): Promise<{ matched: number; total: number }>;

  releaseTrackAudioUrl(url: string): void;

  updateTrackMetadata(trackId: string, patch: TrackEditablePatch): Promise<Track | null>;

  deleteTrack(trackId: string): Promise<void>;

  clearAllLocalData(): Promise<void>;

  getAllPlaylists(): Promise<Playlist[]>;

  savePlaylist(playlist: Playlist): Promise<void>;

  deletePlaylist(playlistId: string): Promise<void>;

  exportBackupJson(): Promise<string>;

  importBackupJson(jsonText: string): Promise<{ playlistsImported: number; tracksUpdated: number }>;

  /** 掃描現有曲庫並合併重複曲目，同時無損遷移自訂歌單內的曲目參照 */
  deduplicateExistingLibrary?(): Promise<{ removedCount: number; playlistsUpdated: number }>;

  /** 背景同步已綁定控制代碼歌曲的真實檔案修改日期 (file.lastModified) */
  syncRealFileDates?(
    onProgress?: (done: number, total: number) => void,
    onBatchUpdated?: (updatedTracks: Track[]) => void,
    requestPermissionIfNeeded?: boolean
  ): Promise<{ syncedCount: number; needsPermission: boolean }>;

  /** 取得已儲存在本機的根音樂資料夾控制代碼（供直接重新掃描，不必重開檔案總管） */
  getSavedRootDirHandle?(): Promise<FileSystemDirectoryHandle | null>;

  /** 查詢已保存音樂資料夾的讀取權限狀態（'none' 表示未保存資料夾或瀏覽器不支援） */
  getRootPermissionState?(): Promise<'none' | 'granted' | 'prompt'>;

  /** 須在使用者點擊內呼叫：申請音樂資料夾讀取權限，成功回傳 true */
  ensureRootPermission?(): Promise<boolean>;
}
