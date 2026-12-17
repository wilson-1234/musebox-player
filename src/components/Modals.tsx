import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Download,
  FileAudio,
  Files,
  FolderOpen,
  HardDrive,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { LANGUAGE_LABELS, Playlist, SongLanguage, Track } from '../types/music';
import { ModalDialog } from './ModalDialog';

/* ===================== 0. 跨平台（特別優化 Android 大量選檔）匯入選單彈窗 ===================== */
interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPickFolder: () => void;
  onPickBatchFilesSystemManager: () => void;
  onPickAudioFilesStandard: () => void;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  isOpen,
  onClose,
  onPickFolder,
  onPickBatchFilesSystemManager,
  onPickAudioFilesStandard,
}) => {
  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title="匯入本機音樂檔案" maxWidth="28rem">
      <div className="form-stack">
        <button
          type="button"
          className="import-option-card is-recommended"
          onClick={() => {
            onClose();
            onPickFolder();
          }}
        >
          <FolderOpen size={24} className="accent-icon" />
          <div>
            <div className="import-option-title">
              匯入整個音樂資料夾 <span className="status-pill">大量匯入最推薦</span>
            </div>
            <p className="import-option-desc">
              直接選取手機或電腦的 Music 資料夾，系統會自動掃描裡面所有子資料夾並一次匯入數百首音檔。
            </p>
          </div>
        </button>

        <button
          type="button"
          className="import-option-card"
          onClick={() => {
            onClose();
            onPickBatchFilesSystemManager();
          }}
        >
          <Files size={24} className="accent-icon" />
          <div>
            <div className="import-option-title">開啟系統「檔案管理員」批次全選</div>
            <p className="import-option-desc">
              避開部分 Android 手機內建單曲鈴聲選擇器限制：進入資料夾後<strong>長按任一首歌 ➔ 點右上角「全選」</strong>即可一次勾選大量檔案（非音檔會自動略過）。
            </p>
          </div>
        </button>

        <button
          type="button"
          className="import-option-card"
          onClick={() => {
            onClose();
            onPickAudioFilesStandard();
          }}
        >
          <FileAudio size={24} />
          <div>
            <div className="import-option-title">一般音訊選擇器（適合挑選少數幾首）</div>
            <p className="import-option-desc">開啟預設音訊清單挑選單首或數首歌曲。</p>
          </div>
        </button>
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

/* ===================== 4. 資料儲存模式（方案 B 與方案 A 預留）與備份彈窗 ===================== */
interface StorageSettingsModalProps {
  isOpen: boolean;
  trackCount: number;
  playlistCount: number;
  onClose: () => void;
  onExportBackup: () => Promise<void>;
  onImportBackup: (file: File) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const StorageSettingsModal: React.FC<StorageSettingsModalProps> = ({
  isOpen,
  trackCount,
  playlistCount,
  onClose,
  onExportBackup,
  onImportBackup,
  onClearAll,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!isOpen) setConfirmClear(false);
  }, [isOpen]);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title="儲存模式與跨裝置架構設定"
      maxWidth="34rem"
    >
      <div className="form-stack">
        <div className="mode-card is-current">
          <div className="mode-card-header">
            <HardDrive size={20} className="accent-icon" />
            <div>
              <strong>目前啟用：方案 B — 純本機檔案儲存模式</strong>
              <span className="status-pill">運作中</span>
            </div>
          </div>
          <p className="mode-card-desc">
            直接讀取 Windows 或 Android 本機音檔並持久化保存於瀏覽器 IndexedDB，完全免架設伺服器、離線即可播放。目前已儲存{' '}
            <strong>{trackCount}</strong> 首曲目與 <strong>{playlistCount}</strong> 個自訂歌單。
          </p>
          <div className="backup-btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => void onExportBackup()}>
              <Download size={16} />
              匯出歌單與分類備份 (.json)
            </button>
            <label className="btn btn-secondary file-label-btn">
              <Upload size={16} />
              匯入備份檔
              <input
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onImportBackup(f);
                  e.currentTarget.value = '';
                }}
              />
            </label>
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
            底層已抽離 <code>IMusicRepository</code> 並內建 <code>RemoteStreamRepository</code> 串流轉接器。未來只需啟動個人電腦／雲端 FastAPI 音訊串流服務，即可無痛切換為跨電腦與手機即時雲端同步曲庫！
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
              <span>確定要清空本機資料庫嗎？（不會刪除你硬碟上的原始音檔）</span>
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
