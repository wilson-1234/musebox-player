import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { GENRE_LABELS, LANGUAGE_LABELS, SEASON_LABELS, SongGenre, SongLanguage, SongSeason } from '../types/music';

export type UiLocale = 'zh' | 'en';

const STORAGE_KEY = 'echo_ui_locale';

const EN_DICT: Record<string, string> = {
  // Brand & Sidebar
  '余音 Echo': 'Echo',
  '方案 A・雲端主機串流': 'Mode A · Personal Server Stream',
  '個人專屬離線音樂播放器': 'Personal Offline Music Player',
  '音樂庫': 'Library',
  '加入音樂': 'Add music',
  '選一首歌': 'Pick a song',
  '重新整理': 'Reload',
  '長按調整音量與定時關閉': 'Hold for volume and sleep timer',
  '已切換到隱藏播放器': 'Switched to hidden player',
  '已回到正常播放器': 'Back to the full player',
  '音量與定時關閉': 'Volume & sleep timer',
  '音量': 'Volume',
  '定時關閉': 'Sleep timer',
  '分鐘': 'min',
  '播完這首': 'End of song',
  '隱藏播放器歌單是空的': 'Hidden player playlist is empty',
  '全部歌曲': 'All Songs',
  '我的最愛': 'Favorites',
  '最近播放': 'Recently Played',
  '最常播放': 'Most Played',
  '智慧分類與資料夾': 'Smart Categories & Folders',
  '依創作者分類': 'Artists',
  '依語言分類': 'Languages',
  '依風格分類': 'Genres',
  '依季節分類': 'Seasons',
  '依語言': 'Language',
  '依風格': 'Genre',
  '依季節': 'By Season',
  '季節': 'Seasons',
  '當季推薦': 'This Season',
  '曲庫分析': 'Library Insights',
  '依資料夾瀏覽': 'Folders',
  '自訂順序歌單': 'Custom Playlists',
  '建立新歌單': 'New Playlist',
  '點擊右上「＋」建立可自由拖曳順序的個人歌單': 'Click "+" above to create a custom drag-to-reorder playlist',
  '安裝為獨立離線 App': 'Install Offline App',
  '主題、串流與設定': 'Themes, Stream & Settings',
  '晨光純白': 'Daylight White',
  '暖陽奶茶': 'Warm Cream',
  '清新薄荷': 'Fresh Matcha',
  '櫻花柔粉': 'Sakura Pink',

  // Top Bar & Mobile Strip
  '搜尋歌名、創作者、語言、風格、季節...': 'Search title, artist, language, genre, season...',
  '搜尋音樂庫': 'Search library',
  '匯入音樂': 'Import',
  '綁定資料夾': 'Link Folder',
  '重新整理曲庫': 'Refresh Library',
  '千首歌曲 1 秒免複製匯入': 'Zero-copy instant folder indexing',
  '主題與系統設定': 'Themes & Settings',
  '最愛': 'Favorites',
  '資料夾': 'Folders',
  '最近': 'Recent',
  '新歌單': 'New',
  '歌曲': 'Songs',
  '創作者': 'Artists',
  '語言': 'Languages',
  '風格': 'Genres',
  '歌單': 'Playlists',
  '分析': 'Insights',

  // Access Restore & Hero
  '重新開啟 App 後需要再次允許讀取音樂資料夾': 'Permission is needed to access your music folder after restart',
  '點一下恢復音樂庫存取': 'Restore Folder Access',
  '正在匯入音檔': 'Importing audio files',
  '返回分類總覽': 'Back to Categories',
  '重新命名歌單': 'Rename Playlist',
  '刪除此歌單': 'Delete Playlist',
  '播放全部': 'Play All',
  '隨機播放': 'Shuffle',

  // Multi-select & Sort Toolbar
  '取消全選': 'Deselect All',
  '全選此頁': 'Select All',
  '一鍵全選': 'Select All',
  '加入歌單': 'Add to Playlist',
  '批次最愛': 'Favorite',
  '設定風格': 'Set Genre',
  '設季節': 'Set Season',
  '加入待播': 'Add to Queue',
  '結束多選模式': 'Exit Multi-Select',
  '排序與顯示': 'Sort & Display',
  '正序': 'Asc',
  '倒序': 'Desc',
  '多選中': 'Selecting',
  '排序：': 'Sort:',
  '自訂歌單順序（拖曳調序）': 'Custom Order (Drag & Drop)',
  '檔案／歌曲名稱': 'Title / Filename',
  '檔案建立／修改日期': 'File Modified Date',
  '創作者（歌手）': 'Artist',
  '語言分類': 'Language',
  '加入曲庫時間': 'Date Added',
  '個人播放次數': 'Play Count',
  '自訂': 'Custom',
  '自訂順序': 'Custom',
  '歌名': 'Title',
  '名稱': 'Title',
  '日期': 'Date',
  '修改日期': 'File Date',
  '歌手': 'Artist',
  '加入': 'Added',
  '加入時間': 'Added',
  '次數': 'Plays',
  '播放次數': 'Plays',
  '退出多選': 'Done',
  '多選': 'Select',
  '緊湊': 'Compact',
  '標準': 'Standard',
  '寬鬆': 'Cozy',
  '清理重複': 'Deduplicate',
  '套用此排序作為歌單新順序': 'Save Sort as Playlist Order',
  '正在載入音樂庫...': 'Loading music library...',

  // Track List Header & Actions
  '歌曲名稱 / 創作者 / 語言': 'Title / Artist / Language',
  '檔案日期': 'File Date',
  '操作': 'Actions',
  '插播為下一首': 'Play Next',
  '新增至歌單': 'Add to Playlist',
  '加入最愛': 'Add to Favorites',
  '取消最愛': 'Remove from Favorites',
  '編輯歌曲資訊': 'Edit Track Info',
  '從歌單移除': 'Remove from Playlist',
  '刪除歌曲': 'Delete Track',
  '上移一位': 'Move Up',
  '下移一位': 'Move Down',
  '待同步': 'Pending',

  // PlayerBar & Expanded Player
  '尚未播放音樂': 'Nothing Playing',
  '點選任一首歌曲開始播放': 'Select a track to start playing',
  '正在播放': 'Now Playing',
  '暫停': 'Pause',
  '播放': 'Play',
  '上一首': 'Previous',
  '下一首': 'Next',
  '快退 10 秒': 'Rewind 10s',
  '快進 10 秒': 'Forward 10s',
  '不循環': 'Repeat Off',
  '列表循環': 'Repeat All',
  '單曲循環': 'Repeat One',
  '循環播放：關閉': 'Repeat: off',
  '循環播放：全部列表循環': 'Repeat: all',
  '循環播放：單曲循環': 'Repeat: one',
  '隨機播放：開': 'Shuffle: On',
  '隨機播放：關': 'Shuffle: Off',
  '動態歌詞': 'Lyrics',
  '等化器與播放工具': 'Equalizer & Tools',
  '待播佇列': 'Up Next Queue',
  '本曲後停': 'End of Track',
  '音效 / 定時': 'EQ / Timer',
  '歌詞': 'Lyrics',
  '佇列': 'Queue',
  '展開全螢幕播放器': 'Expand Player',

  // Settings & Modals
  '外觀主題、儲存模式與設定': 'Appearance, Storage & Settings',
  '介面語言（Language）': 'Interface Language',
  '繁體中文': '繁體中文',
  'English': 'English',
  '播放器明亮主題風格': 'Light Theme Presets',
  '☀️ 晨光純白（預設）': '☀️ Daylight White (Default)',
  '🧋 暖陽奶茶（護眼紙張）': '🧋 Warm Cream (Paper)',
  '🌿 清新薄荷（森系護眼）': '🌿 Fresh Matcha (Soft Green)',
  '🌸 櫻花柔粉（日系粉彩）': '🌸 Sakura Pink (Pastel)',
  '🎨 隨專輯封面動態取色': '🎨 Dynamic Album Accent',
  '播放含專輯封面的歌曲時，播放列、進度條與展開頁自動染上封面柔光主色':
    'Automatically tint the player bar and now-playing sheet using the album cover palette',
  '已開啟': 'On',
  '已關閉': 'Off',
  '方案 B — 純本機檔案儲存模式': 'Mode B — Local-First Storage',
  '方案 A — 個人電腦主機跨裝置串流模式': 'Mode A — Personal Server Streaming',
  '使用中': 'Active',
  '切回純本機模式 (方案 B)': 'Switch to Local Mode (B)',
  '匯出備份 (.json)': 'Export Backup (.json)',
  '匯入備份': 'Import Backup',
  '更新版本': 'Check Update',
  '清空曲庫': 'Clear Library',
  '關閉': 'Close',
  '取消': 'Cancel',
  '儲存': 'Save',
  '建立': 'Create',

  // Equalizer, Lyrics, Queue
  '10 段圖形等化器與進階播放工具': '10-Band Equalizer & Playback Tools',
  '10 段圖形等化器 (Web Audio API)': '10-Band Graphic Equalizer',
  '等化器：開啟': 'EQ: On',
  '等化器：關閉': 'EQ: Off',
  '重置平直': 'Reset Flat',
  '平直原音': 'Flat',
  '重低音強化': 'Bass Boost',
  '人聲清晰': 'Vocal Clear',
  '流行': 'Pop',
  '搖滾': 'Rock',
  '爵士／放鬆': 'Jazz / Chill',
  '深夜護耳': 'Late Night',
  '播放速度': 'Playback Speed',
  'A-B 副歌區間循環': 'A-B Section Loop',
  '設定起點 A': 'Set Point A',
  '設定終點 B': 'Set Point B',
  '清除循環': 'Clear Loop',
  '睡眠定時器（Sleep Timer）': 'Sleep Timer',
  '播完本曲停止': 'End of Track',
  '取消定時': 'Cancel Timer',
  '待播清單 (Up Next)': 'Up Next Queue',
  '清空後續待播': 'Clear Upcoming',
  '清空待播': 'Clear Queue',
  '接下來播放': 'Up Next',
  '同步動態歌詞': 'Synced Lyrics',
  '匯入 .lrc': 'Import .lrc',
  '匯入 .lrc / .txt': 'Import .lrc / .txt',
  '匯入歌詞包': 'Import Lyrics Pack',
  '編輯歌詞': 'Edit Lyrics',
  '返回歌詞顯示': 'Back to Lyrics',
  '尚無歌詞': 'No lyrics yet',
  '儲存歌詞': 'Save Lyrics',
  '完成': 'Done',
  '動態': 'Synced',
  '估算': 'Est.',
  '文字': 'Text',
  '動態歌詞（有時間軸，會跟著唱亮起）': 'Synced LRC lyrics with timestamps',
  '時間為估算，可長按歌詞一鍵對齊': 'Estimated timing — long-press a line to align',
  '純文字歌詞，無時間軸': 'Plain text lyrics without timestamps',
  '10 段圖形等化器（內建防爆音限幅）': '10-Band Graphic EQ (Anti-Clip Limiter)',
  '音效等化器與進階播放工具': 'Equalizer & Playback Tools',
  '尚未選擇歌曲': 'No track selected',
  '等化器': 'EQ',
  '語系設定': 'Language',
  '介面語言': 'Interface Language',
  '即時切換中文／英文介面（不影響歌名、創作者與歌詞內容）': 'Switch UI between Traditional Chinese and English (titles, artists & lyrics stay unchanged)',
};

const EN_LANG_LABELS: Record<SongLanguage, string> = {
  zh: 'Mandarin',
  nan: 'Taiwanese',
  yue: 'Cantonese',
  ja: 'Japanese',
  ko: 'Korean',
  en: 'English',
  instrumental: 'Instrumental',
  other: 'Other',
  unknown: 'Unknown',
};

const EN_GENRE_LABELS: Record<SongGenre, string> = {
  pop: 'Pop',
  ballad: 'Ballad',
  gufeng: 'Chinese Style',
  dj: 'DJ / Remix',
  edm: 'EDM',
  phonk: 'Phonk / Funk',
  slowed: 'Slowed / Reverb',
  rock: 'Rock',
  rap: 'Rap / Hip-Hop',
  folk: 'Folk',
  oldies: 'Classics',
  pure: 'Instrumental',
  classical: 'Classical',
  game: 'Game OST',
  ost: 'Film / Anime OST',
  meme: 'Meme / Viral',
  rec: 'Voice Memo',
};

const EN_SEASON_LABELS: Record<SongSeason, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

interface I18nContextValue {
  locale: UiLocale;
  setLocale: (next: UiLocale) => void;
  toggleLocale: () => void;
  t: (zhText: string) => string;
  langLabel: (lang: SongLanguage) => string;
  genreLabel: (genre: SongGenre) => string;
  seasonLabel: (season: SongSeason) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  setLocale: () => {},
  toggleLocale: () => {},
  t: (s) => s,
  langLabel: (l) => LANGUAGE_LABELS[l] ?? l,
  genreLabel: (g) => GENRE_LABELS[g] ?? g,
  seasonLabel: (s) => SEASON_LABELS[s] ?? s,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<UiLocale>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'en' ? 'en' : 'zh';
    } catch {
      return 'zh';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-Hant';
    document.title = locale === 'en' ? 'Echo — Personal Music Player' : '余音 Echo — 個人專屬音樂播放器';
  }, [locale]);

  const setLocale = useCallback((next: UiLocale) => {
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === 'zh' ? 'en' : 'zh'));
  }, []);

  const t = useCallback(
    (zhText: string) => {
      if (locale === 'zh') return zhText;
      return EN_DICT[zhText] ?? zhText;
    },
    [locale]
  );

  const langLabel = useCallback(
    (lang: SongLanguage) => (locale === 'en' ? EN_LANG_LABELS[lang] ?? lang : LANGUAGE_LABELS[lang] ?? lang),
    [locale]
  );

  const genreLabel = useCallback(
    (genre: SongGenre) => (locale === 'en' ? EN_GENRE_LABELS[genre] ?? genre : GENRE_LABELS[genre] ?? genre),
    [locale]
  );

  const seasonLabel = useCallback(
    (season: SongSeason) => (locale === 'en' ? EN_SEASON_LABELS[season] : SEASON_LABELS[season]) ?? season,
    [locale]
  );

  const value = useMemo(
    () => ({ locale, setLocale, toggleLocale, t, langLabel, genreLabel, seasonLabel }),
    [locale, setLocale, toggleLocale, t, langLabel, genreLabel, seasonLabel]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
