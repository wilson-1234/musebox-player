import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Edit3, FileText, Upload } from 'lucide-react';
import { Track } from '../types/music';
import { findActiveLyricIndex, parseLrcLyrics } from '../utils/lrcParser';
import { ModalDialog } from './ModalDialog';

interface LyricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  currentTime: number;
  onSeekTo: (seconds: number) => void;
  onSaveLyrics: (trackId: string, lyricsText: string) => Promise<void>;
}

export const LyricsModal: React.FC<LyricsModalProps> = ({
  isOpen,
  onClose,
  track,
  currentTime,
  onSeekTo,
  onSaveLyrics,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (track) {
      setDraft(track.lyrics || '');
      setIsEditing(false);
    }
  }, [track]);

  const parsed = useMemo(() => parseLrcLyrics(track?.lyrics), [track?.lyrics]);
  const activeIndex = useMemo(() => {
    if (!parsed.isSynced) return -1;
    return findActiveLyricIndex(parsed.lines, currentTime);
  }, [parsed, currentTime]);

  useEffect(() => {
    if (isOpen && !isEditing && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIndex, isOpen, isEditing]);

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
      title={track ? `動態歌詞 — ${track.title}` : '動態歌詞'}
      maxWidth="34rem"
    >
      {track && (
        <div className="form-stack">
          <div className="lyrics-toolbar">
            <span className="lyrics-artist-tag">{track.artist}</span>
            <div className="lyrics-toolbar-btns">
              <label className="btn btn-secondary btn-sm file-label-btn">
                <Upload size={14} />
                匯入 .lrc / .txt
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
          ) : parsed.lines.length === 0 ? (
            <div className="lyrics-empty">
              <FileText size={32} className="muted-icon" />
              <p>這首歌目前尚未內嵌歌詞。</p>
              <p className="form-hint">
                你可以點擊上方「匯入 .lrc / .txt」載入動態時間軸歌詞，或點「編輯歌詞」直接貼上，系統會自動永久保存！
              </p>
            </div>
          ) : (
            <div className="lyrics-scroll-box">
              {parsed.isSynced && (
                <p className="lyrics-tip">點擊任一句歌詞可直接跳轉至該時間點</p>
              )}
              {parsed.lines.map((line, idx) => {
                const isActive = idx === activeIndex;
                return parsed.isSynced ? (
                  <button
                    key={`${line.time}-${idx}`}
                    ref={isActive ? activeLineRef : undefined}
                    type="button"
                    className={`lyric-line lyric-line--synced ${isActive ? 'is-active' : ''}`}
                    onClick={() => onSeekTo(line.time)}
                  >
                    {line.text}
                  </button>
                ) : (
                  <p key={idx} className="lyric-line">
                    {line.text}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ModalDialog>
  );
};
