import React, { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Cloud,
  Download,
  FileAudio,
  Files,
  FolderOpen,
  HardDrive,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { LANGUAGE_LABELS, Playlist, SongLanguage, Track } from '../types/music';
import { ModalDialog } from './ModalDialog';

export const APP_VERSION = 'v1.9';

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

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`匯入本機音樂 (${APP_VERSION} 極速引擎)`}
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
                直接綁定整個音樂資料夾 <span className="status-pill">千首秒速首選</span>
              </div>
              <p className="import-option-desc">
                免複製 10GB+ 音檔本體，直接建立資料夾索引，<strong>1,800+ 首歌約 1～2 秒完成</strong>！
                {isAndroid && (
                  <>
                    <br />
                    <em>（註：Android 系統禁止直接選根目錄 Download，請點進你的音樂子資料夾如 music 再按「使用這個資料夾」）</em>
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
              <div className="import-option-title">傳統資料夾掃描匯入（備用模式）</div>
              <p className="import-option-desc">
                透過瀏覽器目錄清單零拷貝快速載入整個資料夾與子資料夾內上千首音檔。
              </p>
            </div>
          </label>
        )}

        <label htmlFor={zipInputId} className="import-option-card">
          <Archive size={24} className="accent-icon" />
          <div>
            <div className="import-option-title">
              秒速掛載 .zip 音樂壓縮包 {isAndroid && <span className="status-pill">手機整包替代方案</span>}
            </div>
            <p className="import-option-desc">
              只讀取壓縮包目錄索引（不預先解壓佔空間），播放時才即時抽取單曲（單一 ZIP 建議 4GB 以內）。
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
              <div className="import-option-title">批次多選音樂檔案（Ctrl + A 全選）</div>
              <p className="import-option-desc">直接綁定多首音檔控制代碼，免複製檔案空間。</p>
            </div>
          </button>
        ) : (
          <label htmlFor={batchInputId} className="import-option-card">
            <Files size={24} />
            <div>
              <div className="import-option-title">開啟「檔案管理員」批次勾選音檔</div>
              <p className="import-option-desc">
                長按歌曲勾選多檔（因 Android 系統限制單次傳遞數量，若超過百首建議改用上方「綁定整個音樂資料夾」或分批勾選）。
              </p>
            </div>
          </label>
        )}

        <label htmlFor={audioInputId} className="import-option-card">
          <FileAudio size={24} />
          <div>
            <div className="import-option-title">一般音訊清單挑選（少量幾首永久快取）</div>
            <p className="import-option-desc">單次挑選 25 首以內會直接將音檔存入離線資料庫。</p>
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
  onSave: (
    trackId: string,
    patch: { title: string; artist: string; album: string; language: SongLanguage }
  ) => Promise<void>;
}

export const TrackEditModal: React.FC<TrackEditModalProps> = ({
  track,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [language, setLanguage] = useState<SongLanguage>('zh');

  useEffect(() => {
    if (track) {
      setTitle(track.title);
      setArtist(track.artist);
      setAlbum(track.album);
      setLanguage(track.language);
    }
  }, [track]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!track) return;
    await onSave(track.id, {
      title: title.trim() || track.fileName,
      artist: artist.trim() || '未知創作者',
      album: album.trim() || '單曲 / 未分類專輯',
      language,
    });
    onClose();
  };

  return (
    <ModalDialog
      isOpen={Boolean(track)}
      onClose={onClose}
      title="編輯歌曲資訊與智慧分類"
    >
      {track && (
        <form onSubmit={handleSubmit} className="form-stack">
          <div className="form-field">
            <label htmlFor="edit-title">歌曲名稱</label>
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
            <label htmlFor="edit-artist">創作者（歌手／演出者，多人可用「 / 」分隔）</label>
            <input
              id="edit-artist"
              type="text"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="edit-lang">語言分類</label>
            <select
              id="edit-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as SongLanguage)}
            >
              {(Object.keys(LANGUAGE_LABELS) as SongLanguage[]).map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_LABELS[code]}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="edit-album">專輯名稱</label>
            <input
              id="edit-album"
              type="text"
              value={album}
              onChange={(e) => setAlbum(e.target.value)}
            />
          </div>

          <p className="form-hint">原始檔名：{track.fileName}</p>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              儲存變更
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
      title={editingPlaylist ? '編輯歌單名稱' : '建立新自訂歌單'}
    >
      <form onSubmit={handleSubmit} className="form-stack">
        <div className="form-field">
          <label htmlFor="pl-name">歌單名稱</label>
          <input
            id="pl-name"
            type="text"
            placeholder="例如：深夜寫程式專屬、通勤愛聽日文歌"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div className="form-field">
          <label htmlFor="pl-desc">歌單備註（選填）</label>
          <input
            id="pl-desc"
            type="text"
            placeholder="可自由拖曳調整此歌單內的播放順序"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            {editingPlaylist ? '儲存' : '建立歌單'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

/* ===================== 3. 將歌曲加入自訂歌單彈窗 ===================== */
interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  onQuickCreateAndAdd: (name: string, trackId: string) => Promise<void>;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  track,
  playlists,
  onClose,
  onToggleTrackInPlaylist,
  onQuickCreateAndAdd,
}) => {
  const [quickName, setQuickName] = useState('');

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!track || !quickName.trim()) return;
    await onQuickCreateAndAdd(quickName.trim(), track.id);
    setQuickName('');
  };

  return (
    <ModalDialog
      isOpen={Boolean(track)}
      onClose={onClose}
      title={track ? `將「${track.title}」加入歌單` : '加入歌單'}
    >
      {track && (
        <div className="form-stack">
          {playlists.length > 0 ? (
            <div className="playlist-pick-list">
              {playlists.map((pl) => {
                const included = pl.trackIds.includes(track.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    className={`playlist-pick-item ${included ? 'is-included' : ''}`}
                    onClick={() => void onToggleTrackInPlaylist(pl.id, track.id)}
                  >
                    <div>
                      <div className="playlist-pick-name">{pl.name}</div>
                      <div className="playlist-pick-count">{pl.trackIds.length} 首歌</div>
                    </div>
                    <span className="playlist-pick-check">
                      {included ? <Check size={18} /> : <Plus size={18} />}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="form-hint">目前還沒有自訂歌單，可在下方直接建立並加入：</p>
          )}

          <form onSubmit={handleQuickCreate} className="quick-create-row">
            <input
              type="text"
              placeholder="輸入新歌單名稱並直接加入..."
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!quickName.trim()}
            >
              新增並加入
            </button>
          </form>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              完成
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
};

/* ===================== 4. 資料儲存模式、強制更新快取與備份彈窗 ===================== */
interface StorageSettingsModalProps {
  isOpen: boolean;
  trackCount: number;
  playlistCount: number;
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
  onClose,
  onExportBackup,
  onImportBackup,
  onClearAll,
  onForceRefreshApp,
  onDeduplicateLibrary,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!isOpen) setConfirmClear(false);
  }, [isOpen]);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`儲存模式與系統設定 (${APP_VERSION})`}
      maxWidth="34rem"
    >
      <div className="form-stack">
        <div className="mode-card is-current">
          <div className="mode-card-header">
            <HardDrive size={20} className="accent-icon" />
            <div>
              <strong>目前啟用：方案 B — 純本機檔案儲存模式</strong>
              <span className="status-pill">{APP_VERSION}</span>
            </div>
          </div>
          <p className="mode-card-desc">
            已儲存 <strong>{trackCount}</strong> 首曲目與 <strong>{playlistCount}</strong> 個自訂歌單。電腦端採用免複製控制代碼直讀，手機端支援 <code>.zip</code> 整包與批次儲存。
          </p>
          <div className="backup-btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => void onExportBackup()}>
              <Download size={16} />
              匯出歌單備份 (.json)
            </button>
            <label className="btn btn-secondary file-label-btn">
              <Upload size={16} />
              匯入備份檔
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
              className="btn btn-secondary"
              disabled={trackCount <= 1}
              onClick={async () => {
                await onDeduplicateLibrary();
                onClose();
              }}
              title="自動合併同名或 (1) 重複下載曲目，並保留所有自訂歌單順序"
            >
              <Sparkles size={15} />
              掃描並合併重複歌曲
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void onForceRefreshApp()}
              title="重新載入最新線上程式碼（不會刪除已匯入的歌曲與歌單）"
            >
              <RefreshCw size={15} />
              更新程式版本
            </button>
          </div>
        </div>

        <div className="mode-card is-reserved">
          <div className="mode-card-header">
            <Cloud size={20} />
            <div>
              <strong>長期擴充預留：方案 A — 個人主機串流同步模式</strong>
              <span className="status-pill status-pill--muted">架構已就緒</span>
            </div>
          </div>
          <p className="mode-card-desc">
            底層已抽離 <code>IMusicRepository</code> 並內建 <code>RemoteStreamRepository</code> 串流轉接器，後續可無痛串接個人電腦主機跨裝置同步。
          </p>
        </div>

        <div className="danger-zone">
          {!confirmClear ? (
            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={() => setConfirmClear(true)}
              disabled={trackCount === 0 && playlistCount === 0}
            >
              <Trash2 size={16} />
              清空本機所有匯入曲庫與歌單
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
      </div>
    </ModalDialog>
  );
};
