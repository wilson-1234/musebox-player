export type SongLanguage =
  | 'zh'
  | 'nan'
  | 'yue'
  | 'ja'
  | 'ko'
  | 'en'
  | 'instrumental'
  | 'other'
  | 'unknown';

export const LANGUAGE_LABELS: Record<SongLanguage, string> = {
  zh: '華語',
  nan: '台語',
  yue: '粵語',
  ja: '日語',
  ko: '韓語',
  en: '英語',
  instrumental: '純音樂',
  other: '其他語言',
  unknown: '未知',
};

export const LANGUAGE_BADGE_COLORS: Record<SongLanguage, string> = {
  zh: 'badge-zh',
  nan: 'badge-nan',
  yue: 'badge-yue',
  ja: 'badge-ja',
  ko: 'badge-ko',
  en: 'badge-en',
  instrumental: 'badge-inst',
  other: 'badge-other',
  unknown: 'badge-unknown',
};

/** 歌曲風格（一首歌可有多個）；由 AI 標籤檔、規則推測或使用者手動設定 */
export type SongGenre =
  | 'pop'
  | 'ballad'
  | 'gufeng'
  | 'dj'
  | 'edm'
  | 'phonk'
  | 'slowed'
  | 'rock'
  | 'rap'
  | 'folk'
  | 'oldies'
  | 'pure'
  | 'classical'
  | 'game'
  | 'ost'
  | 'meme'
  | 'rec';

export const GENRE_LABELS: Record<SongGenre, string> = {
  pop: '流行',
  ballad: '抒情',
  gufeng: '古風',
  dj: 'DJ／抖音版',
  edm: '電音',
  phonk: 'Phonk／巴西放克',
  slowed: '慢速／降調',
  rock: '搖滾',
  rap: '說唱／嘻哈',
  folk: '民謠',
  oldies: '經典老歌',
  pure: '純音樂',
  classical: '古典',
  game: '遊戲配樂',
  ost: '影視／動漫原聲',
  meme: '迷因／洗腦神曲',
  rec: '個人錄音',
};

export const GENRE_EMOJI: Record<SongGenre, string> = {
  pop: '🎤',
  ballad: '💗',
  gufeng: '🏮',
  dj: '🎧',
  edm: '⚡',
  phonk: '🚗',
  slowed: '🐢',
  rock: '🎸',
  rap: '🧢',
  folk: '🪕',
  oldies: '📻',
  pure: '🎹',
  classical: '🎻',
  game: '🎮',
  ost: '🎬',
  meme: '🤪',
  rec: '🎙️',
};

export const GENRE_ORDER: SongGenre[] = [
  'pop',
  'ballad',
  'gufeng',
  'dj',
  'edm',
  'phonk',
  'slowed',
  'rock',
  'rap',
  'folk',
  'oldies',
  'pure',
  'classical',
  'game',
  'ost',
  'meme',
  'rec',
];

/** 歌曲季節標籤（一首歌通常為 0～1 個，少數跨季歌曲可有多個） */
export type SongSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export const SEASON_LABELS: Record<SongSeason, string> = {
  spring: '春天',
  summer: '夏天',
  autumn: '秋天',
  winter: '冬天',
};

export const SEASON_EMOJI: Record<SongSeason, string> = {
  spring: '🌸',
  summer: '☀️',
  autumn: '🍁',
  winter: '❄️',
};

export const SEASON_ORDER: SongSeason[] = ['spring', 'summer', 'autumn', 'winter'];

/** 標籤來源：ai = 內建 AI 標籤檔、rule = 規則推測、manual = 使用者手動 */
export type TagSource = 'ai' | 'rule' | 'manual';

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
  /** 歌曲風格標籤（可多個） */
  genres?: SongGenre[];
  isGenreManual?: boolean;
  /** 季節標籤（沒有季節感則為空陣列或 undefined） */
  seasons?: SongSeason[];
  /** 是否由使用者手動設定季節（true 時永遠不被 AI 標籤檔或規則覆蓋） */
  isSeasonManual?: boolean;
  /** 語言／風格標籤來源（顯示用，不一定寫入資料庫） */
  tagSource?: TagSource;
  /** AI 也不確定的歌曲（檔名資訊不足），風格僅供參考 */
  tagUncertain?: boolean;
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

/** v3：隱藏播放器只播放這份歌單；固定 ID 讓手機、電腦與主機認得是同一份 */
export const V3_PLAYLIST_ID = 'v3_playlist';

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
  | { kind: 'genres'; selectedGenre?: SongGenre | 'uncertain' }
  | { kind: 'seasons'; selectedSeason?: SongSeason }
  | { kind: 'insights' }
  | { kind: 'playlist'; playlistId: string };
