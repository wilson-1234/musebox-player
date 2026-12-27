import React, { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Cloud,
  Download,
  FileAudio,
  Files,
  FolderOpen,
  Globe,
  HardDrive,
  Palette,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  LANGUAGE_LABELS,
  GENRE_EMOJI,
  GENRE_ORDER,
  SEASON_EMOJI,
  SEASON_ORDER,
  SongGenre,
  SongSeason,
  Playlist,
  SongLanguage,
  StorageSourceType,
  ThemeMode,
  Track,
} from '../types/music';
import { ModalDialog } from './ModalDialog';
import { useI18n } from '../utils/i18n';

export const APP_VERSION = 'v3.3.0';

/* ===================== 0. 針對 Windows 與 Android 超大曲庫 (1,800+ 首) 極速匯入選單 ===================== */
interface BulkImportModalProps {
  isOpen: boolean;
  supportsDirectoryPicker: boolean;
  onClose: () => void;
  onPickNativeDirectory: () => void;
  onPickNativeFiles: () => void;
  webkitFolderInputId: string;
  batchInputId: string;
  audioInputId: string;
  zipInputId: string;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  isOpen,
  supportsDirectoryPicker,
  onClose,
  onPickNativeDirectory,
  onPickNativeFiles,
  webkitFolderInputId,
  batchInputId,
  audioInputId,
  zipInputId,
}) => {
  const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const { locale } = useI18n();
  const isEn = locale === 'en';

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={isEn ? `Import Local Music (${APP_VERSION})` : `匯入本機音樂 (${APP_VERSION} 極速引擎)`}
      maxWidth="30rem"
    >
      <div className="form-stack">
        {supportsDirectoryPicker && (
          <button
            type="button"
            className="import-option-card is-recommended"
            onClick={() => {
              onClose();
              onPickNativeDirectory();
            }}
          >
            <FolderOpen size={24} className="accent-icon" />
            <div>
              <div className="import-option-title">
                {isEn ? 'Link Entire Music Folder' : '直接綁定整個音樂資料夾'}{' '}
                <span className="status-pill">{isEn ? 'Fastest · 1,000+ Songs' : '千首秒速首選'}</span>
              </div>
              <p className="import-option-desc">
                {isEn ? (
                  <>
                    Zero-copy folder indexing without duplicating 10GB+ files — <strong>1,800+ songs in ~1–2s</strong>!
                    {isAndroid && (
                      <>
                        <br />
                        <em>(Note: Android blocks selecting root Download directly — open a subfolder like music first.)</em>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    免複製 10GB+ 音檔本體，直接建立資料夾索引，<strong>1,800+ 首歌約 1～2 秒完成</strong>！
                    {isAndroid && (
                      <>
                        <br />
                        <em>（註：Android 系統禁止直接選根目錄 Download，請點進你的音樂子資料夾如 music 再按「使用這個資料夾」）</em>
                      </>
                    )}
                  </>
                )}
              </p>
            </div>
          </button>
        )}

        {!isAndroid && (
          <label htmlFor={webkitFolderInputId} className="import-option-card">
            <FolderOpen size={24} />
            <div>
              <div className="import-option-title">
                {isEn ? 'Classic Folder Scan Import (Fallback)' : '傳統資料夾掃描匯入（備用模式）'}
              </div>
              <p className="import-option-desc">
                {isEn
                  ? 'Zero-copy browser directory scan for thousands of audio files and subfolders.'
                  : '透過瀏覽器目錄清單零拷貝快速載入整個資料夾與子資料夾內上千首音檔。'}
              </p>
            </div>
          </label>
        )}

        <label htmlFor={zipInputId} className="import-option-card">
          <Archive size={24} className="accent-icon" />
          <div>
            <div className="import-option-title">
              {isEn ? 'Instant Mount .zip Archive' : '秒速掛載 .zip 音樂壓縮包'}{' '}
              {isAndroid && <span className="status-pill">{isEn ? 'Mobile Pack' : '手機整包替代方案'}</span>}
            </div>
            <p className="import-option-desc">
              {isEn
                ? 'Reads archive index only without pre-extracting; streams single tracks on demand (up to 4GB per ZIP).'
                : '只讀取壓縮包目錄索引（不預先解壓佔空間），播放時才即時抽取單曲（單一 ZIP 建議 4GB 以內）。'}
            </p>
          </div>
        </label>

        {supportsDirectoryPicker && !isAndroid ? (
          <button
            type="button"
            className="import-option-card"
            onClick={() => {
              onClose();
              onPickNativeFiles();
            }}
          >
            <Files size={24} />
            <div>
              <div className="import-option-title">
                {isEn ? 'Multi-Select Audio Files (Ctrl + A)' : '批次多選音樂檔案（Ctrl + A 全選）'}
              </div>
              <p className="import-option-desc">
                {isEn ? 'Bind multiple audio file handles directly without copying.' : '直接綁定多首音檔控制代碼，免複製檔案空間。'}
              </p>
            </div>
          </button>
        ) : (
          <label htmlFor={batchInputId} className="import-option-card">
            <Files size={24} />
            <div>
              <div className="import-option-title">
                {isEn ? 'Pick Multiple Files via File Manager' : '開啟「檔案管理員」批次勾選音檔'}
              </div>
              <p className="import-option-desc">
                {isEn
                  ? 'Long-press to select multiple tracks (for 100+ songs on Android, use "Link Entire Music Folder" above).'
                  : '長按歌曲勾選多檔（因 Android 系統限制單次傳遞數量，若超過百首建議改用上方「綁定整個音樂資料夾」或分批勾選）。'}
              </p>
            </div>
          </label>
        )}

        <label htmlFor={audioInputId} className="import-option-card">
          <FileAudio size={24} />
          <div>
            <div className="import-option-title">
              {isEn ? 'Pick Single/Few Tracks (Offline Cache)' : '一般音訊清單挑選（少量幾首永久快取）'}
            </div>
            <p className="import-option-desc">
              {isEn
                ? 'Selections up to 25 tracks are cached directly into local offline storage.'
                : '單次挑選 25 首以內會直接將音檔存入離線資料庫。'}
            </p>
          </div>
        </label>
      </div>
    </ModalDialog>
  );
};

/* ===================== 1. 編輯歌曲創作者與語言分類彈窗 ===================== */
interface TrackEditModalProps {
  track: Track | null;
  onClose: () => void;
  /** v1.32：取得檔案位置（沒有提供或回傳 null 時顯示檔名） */
  getFileLocation?: (trackId: string) => Promise<string | null>;
  onNotify?: (msg: string) => void;
  onSave: (
    trackId: string,
    patch: {
      title: string;
      artist: string;
      album: string;
      language: SongLanguage;
      genres: SongGenre[];
      seasons: SongSeason[];
    }
  ) => Promise<void>;
}

export const TrackEditModal: React.FC<TrackEditModalProps> = ({
  track,
  onClose,
  onSave,
  getFileLocation,
  onNotify,
}) => {
  const { locale, langLabel, genreLabel, seasonLabel } = useI18n();
  const isEn = locale === 'en';
  const [title, setTitle] = useState('');
  const [fileLocation, setFileLocation] = useState('');

  useEffect(() => {
    if (!track) return;
    let cancelled = false;
    setFileLocation(track.fileName);
    void (async () => {
      try {
        const loc = getFileLocation ? await getFileLocation(track.id) : null;
        if (!cancelled && loc) setFileLocation(loc);
      } catch {
        // 取不到就維持顯示檔名
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [track, getFileLocation]);

  const copyFileLocation = async () => {
    try {
      await navigator.clipboard.writeText(fileLocation);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = fileLocation;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    onNotify?.('已複製檔案位置');
  };
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [language, setLanguage] = useState<SongLanguage>('zh');
  const [genres, setGenres] = useState<SongGenre[]>([]);
  const [seasons, setSeasons] = useState<SongSeason[]>([]);

  useEffect(() => {
    if (track) {
      setTitle(track.title);
      setArtist(track.artist);
      setAlbum(track.album);
      setLanguage(track.language);
      setGenres(track.genres ? [...track.genres] : []);
      setSeasons(track.seasons ? [...track.seasons] : []);
    }
  }, [track]);

  const toggleGenre = (g: SongGenre) => {
    setGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  const toggleSeason = (s: SongSeason) => {
    setSeasons((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!track) return;
    await onSave(track.id, {
      title: title.trim() || track.fileName,
      artist: artist.trim() || '未知創作者',
      album: album.trim() || '單曲 / 未分類專輯',
      language,
      genres: GENRE_ORDER.filter((g) => genres.includes(g)),
      seasons: SEASON_ORDER.filter((s) => seasons.includes(s)),
    });
    onClose();
  };

  return (
    <ModalDialog
      isOpen={Boolean(track)}
      onClose={onClose}
      title={isEn ? 'Edit Song Info & Smart Tags' : '編輯歌曲資訊與智慧分類'}
    >
      {track && (
        <form onSubmit={handleSubmit} className="form-stack">
          <div className="form-field">
            <label htmlFor="edit-title">{isEn ? 'Title' : '歌曲名稱'}</label>
            <input
              id="edit-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="form-field">
            <label htmlFor="edit-artist">
              {isEn ? 'Artist (separate multiple with " / ")' : '創作者（歌手／演出者，多人可用「 / 」分隔）'}
            </label>
            <input
              id="edit-artist"
              type="text"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="edit-lang">{isEn ? 'Language' : '語言分類'}</label>
            <select
              id="edit-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as SongLanguage)}
            >
              {(Object.keys(LANGUAGE_LABELS) as SongLanguage[]).map((code) => (
                <option key={code} value={code}>
                  {langLabel(code)}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <span className="form-label-text">
              {isEn ? 'Genre Tags (multi-select)' : '風格標籤（可複選）'}
              {track.tagSource === 'ai' && !track.isGenreManual && (
                <span className="genre-source-hint">
                  {isEn
                    ? `AI Tagged${track.tagUncertain ? ' (Uncertain)' : ''}`
                    : `目前為 AI 標註${track.tagUncertain ? '（不確定）' : ''}`}
                </span>
              )}
            </span>
            <div className="genre-chip-picker" role="group" aria-label={isEn ? 'Genre tags' : '風格標籤'}>
              {GENRE_ORDER.map((g) => (
                <button
                  key={g}
                  type="button"
                  className={`genre-chip genre-${g} ${genres.includes(g) ? 'is-selected' : ''}`}
                  aria-pressed={genres.includes(g)}
                  onClick={() => toggleGenre(g)}
                >
                  <span aria-hidden>{GENRE_EMOJI[g]}</span>
                  {genreLabel(g)}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <span className="form-label-text">{isEn ? 'Seasons (optional)' : '季節（選填）'}</span>
            <div className="genre-chip-picker" role="group" aria-label={isEn ? 'Seasons' : '季節'}>
              {SEASON_ORDER.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`genre-chip season-${s} ${seasons.includes(s) ? 'is-selected' : ''}`}
                  aria-pressed={seasons.includes(s)}
                  onClick={() => toggleSeason(s)}
                >
                  <span aria-hidden>{SEASON_EMOJI[s]}</span>
                  {seasonLabel(s)}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="edit-album">{isEn ? 'Album / Folder' : '專輯名稱'}</label>
            <input
              id="edit-album"
              type="text"
              value={album}
              onChange={(e) => setAlbum(e.target.value)}
            />
          </div>

          <div className="form-field">
            <span className="form-label-text">{isEn ? 'File Location' : '檔案位置'}</span>
            <div className="file-location-row">
              <code className="file-location-text">{fileLocation}</code>
              <button type="button" className="btn btn-ghost" onClick={() => void copyFileLocation()}>
                {isEn ? 'Copy' : '複製'}
              </button>
            </div>
          </div>

          <p className="form-hint">
            {isEn ? 'Original filename: ' : '原始檔名：'}
            {track.fileName}
          </p>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {isEn ? 'Cancel' : '取消'}
            </button>
            <button type="submit" className="btn btn-primary">
              {isEn ? 'Save Changes' : '儲存變更'}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
};

/* ===================== 2. 建立 / 重新命名自訂歌單彈窗 ===================== */
interface PlaylistFormModalProps {
  isOpen: boolean;
  editingPlaylist?: Playlist | null;
  onClose: () => void;
  onSubmit: (name: string, description: string) => Promise<void>;
}

export const PlaylistFormModal: React.FC<PlaylistFormModalProps> = ({
  isOpen,
  editingPlaylist,
  onClose,
  onSubmit,
}) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName(editingPlaylist?.name ?? '');
      setDescription(editingPlaylist?.description ?? '');
    }
  }, [isOpen, editingPlaylist]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onSubmit(name.trim(), description.trim());
    onClose();
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        editingPlaylist
          ? isEn
            ? 'Rename Playlist'
            : '編輯歌單名稱'
          : isEn
            ? 'Create Custom Playlist'
            : '建立新自訂歌單'
      }
    >
      <form onSubmit={handleSubmit} className="form-stack">
        <div className="form-field">
          <label htmlFor="pl-name">{isEn ? 'Playlist Name' : '歌單名稱'}</label>
          <input
            id="pl-name"
            type="text"
            placeholder={isEn ? 'e.g., Late-Night Coding, Commute J-Pop' : '例如：深夜寫程式專屬、通勤愛聽日文歌'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div className="form-field">
          <label htmlFor="pl-desc">{isEn ? 'Description (Optional)' : '歌單備註（選填）'}</label>
          <input
            id="pl-desc"
            type="text"
            placeholder={isEn ? 'Drag and drop songs to customize playback order' : '可自由拖曳調整此歌單內的播放順序'}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {isEn ? 'Cancel' : '取消'}
          </button>
          <button type="submit" className="btn btn-primary">
            {editingPlaylist ? (isEn ? 'Save' : '儲存') : isEn ? 'Create' : '建立歌單'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

/* ===================== 3. 將單曲或批次選取的多首歌曲加入自訂歌單彈窗 ===================== */
interface AddToPlaylistModalProps {
  track: Track | null;
  bulkTrackIds?: string[];
  playlists: Playlist[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  onAddBulkTracksToPlaylist?: (playlistId: string, trackIds: string[]) => Promise<void>;
  onQuickCreateAndAdd: (name: string, trackIds: string[]) => Promise<void>;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  track,
  bulkTrackIds = [],
  playlists,
  onClose,
  onToggleTrackInPlaylist,
  onAddBulkTracksToPlaylist,
  onQuickCreateAndAdd,
}) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [quickName, setQuickName] = useState('');
  const isBulk = !track && bulkTrackIds.length > 0;
  const isOpen = Boolean(track) || isBulk;
  const targetIds = track ? [track.id] : bulkTrackIds;

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetIds.length === 0 || !quickName.trim()) return;
    await onQuickCreateAndAdd(quickName.trim(), targetIds);
    setQuickName('');
    if (isBulk) onClose();
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        track
          ? isEn
            ? `Add "${track.title}" to Playlist`
            : `將「${track.title}」加入歌單`
          : isBulk
            ? isEn
              ? `Add ${bulkTrackIds.length} songs to Playlist`
              : `批次將 ${bulkTrackIds.length} 首歌曲加入歌單`
            : isEn
              ? 'Add to Playlist'
              : '加入歌單'
      }
    >
      {isOpen && (
        <div className="form-stack">
          {playlists.length > 0 ? (
            <div className="playlist-pick-list">
              {playlists.map((pl) => {
                const included = track ? pl.trackIds.includes(track.id) : false;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    className={`playlist-pick-item ${included ? 'is-included' : ''}`}
                    onClick={async () => {
                      if (track) {
                        await onToggleTrackInPlaylist(pl.id, track.id);
                      } else if (onAddBulkTracksToPlaylist) {
                        await onAddBulkTracksToPlaylist(pl.id, bulkTrackIds);
                        onClose();
                      }
                    }}
                  >
                    <div>
                      <div className="playlist-pick-name">{pl.name}</div>
                      <div className="playlist-pick-count">
                        {isEn ? `${pl.trackIds.length} songs` : `${pl.trackIds.length} 首歌`}
                      </div>
                    </div>
                    <span className="playlist-pick-check">
                      {included ? <Check size={18} /> : <Plus size={18} />}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="form-hint">
              {isEn
                ? 'No custom playlists yet. Create one below and add right away:'
                : '目前還沒有自訂歌單，可在下方直接建立並加入：'}
            </p>
          )}

          <form onSubmit={handleQuickCreate} className="quick-create-row">
            <input
              type="text"
              placeholder={isEn ? 'New playlist name...' : '輸入新歌單名稱並直接加入...'}
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!quickName.trim()}
            >
              {isEn ? 'Create & Add' : '新增並加入'}
            </button>
          </form>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {isEn ? 'Done' : '完成'}
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
};

/* ===================== 4. 資料儲存模式（方案 B/A 切換）、外觀主題、強制更新快取與備份彈窗 ===================== */
interface StorageSettingsModalProps {
  isOpen: boolean;
  trackCount: number;
  playlistCount: number;
  storageMode: StorageSourceType;
  remoteServerUrl: string;
  themeMode: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  dynamicAccentEnabled: boolean;
  onToggleDynamicAccent: () => void;
  onSwitchToLocalMode: () => Promise<void>;
  onConnectRemoteServer: (url: string) => Promise<void>;
  onClose: () => void;
  onExportBackup: () => Promise<void>;
  onImportBackup: (file: File) => Promise<void>;
  onClearAll: () => Promise<void>;
  onForceRefreshApp: () => Promise<void>;
  onDeduplicateLibrary: () => Promise<void>;
}

export const StorageSettingsModal: React.FC<StorageSettingsModalProps> = ({
  isOpen,
  trackCount,
  playlistCount,
  storageMode,
  remoteServerUrl,
  themeMode,
  onChangeTheme,
  dynamicAccentEnabled,
  onToggleDynamicAccent,
  onSwitchToLocalMode,
  onConnectRemoteServer,
  onClose,
  onExportBackup,
  onImportBackup,
  onClearAll,
  onForceRefreshApp,
  onDeduplicateLibrary,
}) => {
  const { locale, setLocale, t } = useI18n();
  const [confirmClear, setConfirmClear] = useState(false);
  const [serverInput, setServerInput] = useState(remoteServerUrl || 'http://localhost:8000');
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setConfirmClear(false);
      setServerInput(remoteServerUrl || 'http://localhost:8000');
    }
  }, [isOpen, remoteServerUrl]);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`${t('外觀主題、儲存模式與設定')} (${APP_VERSION})`}
      maxWidth="36rem"
    >
      <div className="form-stack">
        {/* 介面語言切換（繁體中文 / English） */}
        <div className="mode-card">
          <div className="mode-card-header">
            <Globe size={19} className="accent-icon" />
            <strong>{t('介面語言')}</strong>
          </div>
          <p className="form-hint" style={{ marginBlockStart: '0.35rem' }}>
            {t('即時切換中文／英文介面（不影響歌名、創作者與歌詞內容）')}
          </p>
          <div className="preset-chip-row" style={{ marginBlockStart: '0.55rem' }}>
            <button
              type="button"
              className={`pill-chip ${locale === 'zh' ? 'is-active' : ''}`}
              onClick={() => setLocale('zh')}
            >
              🇹🇼 繁體中文
            </button>
            <button
              type="button"
              className={`pill-chip ${locale === 'en' ? 'is-active' : ''}`}
              onClick={() => setLocale('en')}
            >
              🌐 English
            </button>
          </div>
        </div>

        {/* 外觀主題切換（四款清爽明亮系主題） */}
        <div className="mode-card">
          <div className="mode-card-header">
            <Palette size={19} className="accent-icon" />
            <strong>{t('播放器明亮主題風格')}</strong>
          </div>
          <div className="preset-chip-row" style={{ marginBlockStart: '0.65rem' }}>
            <button
              type="button"
              className={`pill-chip ${themeMode === 'daylight' ? 'is-active' : ''}`}
              onClick={() => onChangeTheme('daylight')}
            >
              {locale === 'en' ? '☀️ Daylight White (Default)' : '☀️ 晨光純白（預設）'}
            </button>
            <button
              type="button"
              className={`pill-chip ${themeMode === 'cream' ? 'is-active' : ''}`}
              onClick={() => onChangeTheme('cream')}
            >
              {locale === 'en' ? '🧋 Warm Cream (Eye-Care)' : '🧋 暖陽奶茶（護眼紙張）'}
            </button>
            <button
              type="button"
              className={`pill-chip ${themeMode === 'matcha' ? 'is-active' : ''}`}
              onClick={() => onChangeTheme('matcha')}
            >
              {locale === 'en' ? '🌿 Fresh Matcha' : '🌿 清新薄荷（森系護眼）'}
            </button>
            <button
              type="button"
              className={`pill-chip ${themeMode === 'sakura' ? 'is-active' : ''}`}
              onClick={() => onChangeTheme('sakura')}
            >
              {locale === 'en' ? '🌸 Sakura Pink' : '🌸 櫻花柔粉（日系粉彩）'}
            </button>
          </div>
          <div className="dynamic-accent-toggle-row">
            <div className="dynamic-accent-toggle-text">
              <strong>{locale === 'en' ? '🎨 Dynamic Album Accent' : '🎨 隨專輯封面動態取色'}</strong>
              <span>
                {locale === 'en'
                  ? 'Tint the player bar, progress bar & expanded view with colors from the current cover art'
                  : '播放含專輯封面的歌曲時，播放列、進度條與展開頁自動染上封面柔光主色'}
              </span>
            </div>
            <button
              type="button"
              className={`pill-chip ${dynamicAccentEnabled ? 'is-active' : ''}`}
              onClick={onToggleDynamicAccent}
              aria-pressed={dynamicAccentEnabled}
            >
              {dynamicAccentEnabled ? t('已開啟') : t('已關閉')}
            </button>
          </div>
        </div>

        {/* 方案 B：純本機檔案儲存模式 */}
        <div className={`mode-card ${storageMode === 'local' ? 'is-current' : ''}`}>
          <div className="mode-card-header">
            <HardDrive size={20} className="accent-icon" />
            <div>
              <strong>{locale === 'en' ? 'Mode B — Local Offline Storage' : '方案 B — 純本機檔案儲存模式'}</strong>
              {storageMode === 'local' && <span className="status-pill">{locale === 'en' ? 'Active' : '使用中'}</span>}
            </div>
          </div>
          <p className="mode-card-desc">
            {locale === 'en' ? (
              <>
                <strong>{trackCount}</strong> tracks and <strong>{playlistCount}</strong> playlists stored locally. Runs 100% offline with no server needed.
              </>
            ) : (
              <>
                已儲存 <strong>{trackCount}</strong> 首曲目與 <strong>{playlistCount}</strong> 個自訂歌單。免開伺服器、完全離線運作。
              </>
            )}
          </p>
          <div className="backup-btn-row">
            {storageMode !== 'local' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  await onSwitchToLocalMode();
                  onClose();
                }}
              >
                {locale === 'en' ? 'Switch to Local Mode (Mode B)' : '切回純本機模式 (方案 B)'}
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onExportBackup()}>
              <Download size={15} />
              {locale === 'en' ? 'Export Backup (.json)' : '匯出備份 (.json)'}
            </button>
            <label className="btn btn-secondary btn-sm file-label-btn">
              <Upload size={15} />
              {t('匯入備份')}
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only-file-input"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onImportBackup(f);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={trackCount <= 1}
              onClick={async () => {
                await onDeduplicateLibrary();
                onClose();
              }}
            >
              <Sparkles size={14} />
              {locale === 'en' ? 'Deduplicate Library' : '掃描合併重複歌'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void onForceRefreshApp()}
            >
              <RefreshCw size={14} />
              {t('更新版本')}
            </button>
          </div>
        </div>

        {/* 方案 A：Python FastAPI 個人主機跨裝置串流同步模式 */}
        <div className={`mode-card ${storageMode === 'remote' ? 'is-current' : ''}`}>
          <div className="mode-card-header">
            <Cloud size={20} className={storageMode === 'remote' ? 'accent-icon' : ''} />
            <div>
              <strong>
                {locale === 'en'
                  ? 'Mode A — Python Personal Server Streaming'
                  : '方案 A — Python 個人主機跨裝置串流模式'}
              </strong>
              <span
                className={`status-pill ${storageMode === 'remote' ? '' : 'status-pill--muted'}`}
              >
                {storageMode === 'remote'
                  ? locale === 'en'
                    ? 'Connected'
                    : '已連線'
                  : locale === 'en'
                    ? 'Instant Switch'
                    : '支援即時切換'}
              </span>
            </div>
          </div>
          <p className="mode-card-desc">
            {locale === 'en' ? (
              <>
                Run <code>server/main.py</code> on your PC and enter its address (e.g. Tailscale <code>http://100.78.245.89:8000</code>) to stream the same library and playlists across PC and Android!
              </>
            ) : (
              <>
                在電腦執行專案內的 <code>server/main.py</code> 後，輸入主機位址（如 Tailscale 內網 <code>http://100.78.245.89:8000</code>）即可讓電腦與手機共用同一份曲庫與自訂歌單！
              </>
            )}
          </p>
          <form
            className="quick-create-row"
            style={{ marginBlockStart: '0.65rem' }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!serverInput.trim()) return;
              setConnecting(true);
              try {
                await onConnectRemoteServer(serverInput.trim());
                onClose();
              } finally {
                setConnecting(false);
              }
            }}
          >
            <input
              type="url"
              placeholder={locale === 'en' ? 'http://localhost:8000 or http://100.x.x.x:8000' : 'http://localhost:8000 或 http://100.x.x.x:8000'}
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={connecting || !serverInput.trim()}
            >
              {connecting
                ? locale === 'en'
                  ? 'Connecting...'
                  : '連線中...'
                : locale === 'en'
                  ? 'Connect'
                  : '連線主機'}
            </button>
          </form>
        </div>

        {storageMode === 'local' && (
          <div className="danger-zone">
            {!confirmClear ? (
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => setConfirmClear(true)}
                disabled={trackCount === 0 && playlistCount === 0}
              >
                <Trash2 size={16} />
                {locale === 'en' ? 'Clear All Local Library & Playlists' : '清空本機所有匯入曲庫與歌單'}
              </button>
            ) : (
              <div className="confirm-inline">
                <span>確定要清空本機資料庫嗎？（不會刪除你硬碟／手機上的原始音檔）</span>
                <div className="confirm-inline-btns">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setConfirmClear(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={async () => {
                      await onClearAll();
                      setConfirmClear(false);
                      onClose();
                    }}
                  >
                    確定清空
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
