import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, FileText, PackageOpen, Upload } from 'lucide-react';
import { Track } from '../types/music';
import { parseLrcLyrics } from '../utils/lrcParser';
import { ModalDialog } from './ModalDialog';
import { SyncedLyricsView } from './SyncedLyricsView';
import { useI18n } from '../utils/i18n';

interface LyricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  currentTime: number;
  onSeekTo: (seconds: number) => void;
  onSaveLyrics: (trackId: string, lyricsText: string, options?: { silent?: boolean }) => Promise<void>;
  /** v1.21：匯入整份歌詞包（.json），依檔名配對全部歌曲 */
  onImportLyricsPack?: (file: File) => void;
}

/** v1.21：「匯入歌詞包」按鈕（一般 file input，Android WebView 也能用） */
export const LyricsPackImportButton: React.FC<{ onImport: (file: File) => void; className?: string }> = ({
  onImport,
  className = 'btn btn-secondary btn-sm file-label-btn',
}) => {
  const { t } = useI18n();
  return (
    <label className={className} title={t('匯入歌詞包')}>
      <PackageOpen size={14} />
      {t('匯入歌詞包')}
      <input
        type="file"
        accept=".json,application/json"
        className="sr-only-file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImport(f);
          e.currentTarget.value = '';
        }}
      />
    </label>
  );
};

export const LyricsModal: React.FC<LyricsModalProps> = ({
  isOpen,
  onClose,
  track,
  currentTime,
  onSeekTo,
  onSaveLyrics,
  onImportLyricsPack,
}) => {
  const { t } = useI18n();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (track) {
      setDraft(track.lyrics || '');
      setIsEditing(false);
    }
  }, [track]);

  const hasLines = useMemo(() => parseLrcLyrics(track?.lyrics).lines.length > 0, [track?.lyrics]);

  const handleImportLrcFile = async (file: File) => {
    if (!track) return;
    const text = await file.text();
    setDraft(text);
    await onSaveLyrics(track.id, text);
    setIsEditing(false);
  };

  return (
    <ModalDialog
      isOpen={isOpen && Boolean(track)}
      onClose={onClose}
      title={track ? `${t('動態歌詞')} — ${track.title}` : t('動態歌詞')}
      maxWidth="34rem"
    >
      {track && (
        <div className="form-stack">
          <div className="lyrics-toolbar">
            <span className="lyrics-artist-tag">{track.artist}</span>
            <div className="lyrics-toolbar-btns">
              <label className="btn btn-secondary btn-sm file-label-btn">
                <Upload size={14} />
                {t('匯入 .lrc / .txt')}
                <input
                  type="file"
                  accept=".lrc,.txt,text/plain"
                  className="sr-only-file-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportLrcFile(f);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setIsEditing((prev) => !prev)}
              >
                <Edit3 size={14} />
                {isEditing ? '取消編輯' : '編輯歌詞'}
              </button>
            </div>
          </div>

          {isEditing ? (
            <div className="form-stack">
              <textarea
                className="lyrics-textarea"
                rows={12}
                placeholder={'貼上 .lrc 時間軸歌詞，例如：\n[00:12.50] 故事的小黃花\n[00:16.20] 從出生那年就飄著\n或直接貼上一般純文字歌詞'}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setIsEditing(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    await onSaveLyrics(track.id, draft);
                    setIsEditing(false);
                  }}
                >
                  儲存歌詞
                </button>
              </div>
            </div>
          ) : !hasLines ? (
            <div className="lyrics-empty">
              <FileText size={32} className="muted-icon" />
              <p>這首歌目前尚未內嵌歌詞。</p>
              <p className="form-hint">
                你可以點擊上方「匯入 .lrc / .txt」載入動態時間軸歌詞，或點「編輯歌詞」直接貼上，系統會自動永久保存！
              </p>
              {onImportLyricsPack && (
                <>
                  <p className="form-hint">手機上可直接匯入整份歌詞包，一次配對全部歌曲：</p>
                  <LyricsPackImportButton onImport={onImportLyricsPack} />
                </>
              )}
            </div>
          ) : (
            <SyncedLyricsView
              track={track}
              currentTime={currentTime}
              active={isOpen && !isEditing}
              onSeekTo={onSeekTo}
              onSaveLyrics={onSaveLyrics}
              variant="modal"
            />
          )}
        </div>
      )}
    </ModalDialog>
  );
};
