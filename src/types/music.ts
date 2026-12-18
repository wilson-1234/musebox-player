export type SongLanguage = 'zh' | 'ja' | 'ko' | 'en' | 'instrumental' | 'other';

export const LANGUAGE_LABELS: Record<SongLanguage, string> = {
  zh: '華語',
  ja: '日語',
  ko: '韓語',
  en: '英語',
  instrumental: '純音樂',
  other: '其他語言',
};

export const LANGUAGE_BADGE_COLORS: Record<SongLanguage, string> = {
  zh: 'badge-zh',
  ja: 'badge-ja',
  ko: 'badge-ko',
  en: 'badge-en',
  instrumental: 'badge-inst',
  other: 'badge-other',
};

export type StorageSourceType = 'local' | 'remote';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  language: SongLanguage;
  duration: number; // 秒
  fileName: string;
  fileSize: number;
  /** 本機檔案真實建立／修改時間 (timestamp ms)；0 代表尚未完成真實日期讀取 */
  fileDate: number;
  /** 標記 fileDate 是否已從真實本機檔案讀取（避免誤顯示匯入當天日期） */
  fileDateSynced?: boolean;
  addedAt: number; // 匯入播放器時間 (timestamp ms)
  mimeType: string;
  coverDataUrl?: string;
  /** 內嵌或手動匯入的 .lrc 動態歌詞／純文字歌詞 */
  lyrics?: string;
  playCount: number;
  lastPlayedAt?: number;
  isFavorite: boolean;
  isArtistManual?: boolean;
  isLanguageManual?: boolean;
  sourceType: StorageSourceType;
  /** 預留給方案 A（遠端個人主機串流模式）的串流端點 */
  remoteStreamUrl?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  /** 依使用者自訂順序排列的 Track ID 陣列 */
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export type SortField =
  | 'custom'
  | 'title'
  | 'fileDate'
  | 'addedAt'
  | 'duration'
  | 'artist'
  | 'language'
  | 'playCount';

export type SortOrder = 'asc' | 'desc';

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode = 'daylight' | 'cream' | 'matcha' | 'sakura';

export type ListDensity = 'compact' | 'standard' | 'comfortable';

export type NavigationTab =
  | { kind: 'all' }
  | { kind: 'favorites' }
  | { kind: 'recent' }
  | { kind: 'mostPlayed' }
  | { kind: 'folders'; selectedFolder?: string }
  | { kind: 'artists'; selectedArtist?: string }
  | { kind: 'languages'; selectedLanguage?: SongLanguage }
  | { kind: 'playlist'; playlistId: string };
