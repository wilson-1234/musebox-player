import React, { useRef } from 'react';
import { Pause, Play } from 'lucide-react';
import { useI18n } from '../utils/i18n';

interface SimplePlayerProps {
  title: string;
  isPlaying: boolean;
  isDisabled: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenLibrary: () => void;
}

const SWIPE_MIN_PX = 60;

/** v3 精簡播放畫面：只有歌名與播放鍵。點歌名開曲庫，左右滑動換歌。 */
export const SimplePlayer: React.FC<SimplePlayerProps> = ({
  title,
  isPlaying,
  isDisabled,
  onTogglePlay,
  onPrev,
  onNext,
  onOpenLibrary,
}) => {
  const { t } = useI18n();
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const didSwipeRef = useRef(false);

  return (
    <main
      className="simple-player"
      onPointerDown={(e) => {
        didSwipeRef.current = false;
        startRef.current = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
      }}
      onPointerUp={(e) => {
        const start = startRef.current;
        startRef.current = null;
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        didSwipeRef.current = true;
        if (dx < 0) onNext();
        else onPrev();
      }}
      onPointerCancel={() => {
        startRef.current = null;
      }}
      onClickCapture={(e) => {
        // 滑動換歌放開手指時，不要同時觸發底下的按鈕
        if (!didSwipeRef.current) return;
        didSwipeRef.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <h1 className="simple-title">
        <button type="button" onClick={onOpenLibrary} title={t('開啟曲庫')}>
          {title}
        </button>
      </h1>
      <button
        type="button"
        className="simple-play-btn"
        onClick={onTogglePlay}
        disabled={isDisabled}
        aria-label={isPlaying ? t('暫停') : t('播放')}
      >
        {isPlaying ? (
          <Pause fill="currentColor" strokeWidth={0} />
        ) : (
          <Play fill="currentColor" strokeWidth={0} className="simple-play-icon" />
        )}
      </button>
    </main>
  );
};
