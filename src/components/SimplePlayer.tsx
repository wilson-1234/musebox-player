import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { SleepTimerMode } from '../hooks/useAudioPlayer';
import { formatDuration } from '../utils/formatters';
import { useI18n } from '../utils/i18n';
import { ModalDialog } from './ModalDialog';

interface SimplePlayerProps {
  title: string;
  isPlaying: boolean;
  isDisabled: boolean;
  volume: number;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenLibrary: () => void;
  onVolumeChange: (volume: number) => void;
  onSetSleepTimerMinutes: (minutes: number) => void;
  onSetSleepTimerEndOfTrack: () => void;
  onCancelSleepTimer: () => void;
}

const SWIPE_MIN_PX = 60;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;
const SLEEP_PRESETS = [15, 30, 60];

/**
 * v3 精簡播放畫面：只有歌名與播放鍵。
 * 點歌名開曲庫、長按歌名開音量與定時關閉、左右滑動換歌、雙擊空白處播放／暫停。
 */
export const SimplePlayer: React.FC<SimplePlayerProps> = ({
  title,
  isPlaying,
  isDisabled,
  volume,
  sleepTimerMode,
  sleepRemainingSec,
  onTogglePlay,
  onPrev,
  onNext,
  onOpenLibrary,
  onVolumeChange,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onCancelSleepTimer,
}) => {
  const { t } = useI18n();
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const skipClickRef = useRef(false);
  const longPressTimerRef = useRef<number | undefined>(undefined);
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  const cancelLongPress = () => window.clearTimeout(longPressTimerRef.current);
  useEffect(() => cancelLongPress, []);

  return (
    <>
    <main
      className="simple-player"
      onPointerDown={(e) => {
        skipClickRef.current = false;
        startRef.current = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
      }}
      onPointerMove={(e) => {
        const start = startRef.current;
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > LONG_PRESS_MOVE_PX) {
          cancelLongPress();
        }
      }}
      onPointerUp={(e) => {
        cancelLongPress();
        const start = startRef.current;
        startRef.current = null;
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        skipClickRef.current = true;
        if (dx < 0) onNext();
        else onPrev();
      }}
      onPointerCancel={() => {
        cancelLongPress();
        startRef.current = null;
      }}
      onClickCapture={(e) => {
        // 滑動或長按後放開手指時，不要同時觸發底下的按鈕
        if (!skipClickRef.current) return;
        skipClickRef.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        if (isDisabled || (e.target as HTMLElement).closest('button')) return;
        onTogglePlay();
      }}
    >
      <h1 className="simple-title">
        <button
          type="button"
          onClick={onOpenLibrary}
          title={t('點一下開啟曲庫，長按調整音量與定時關閉')}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            cancelLongPress();
            longPressTimerRef.current = window.setTimeout(() => {
              skipClickRef.current = true;
              startRef.current = null;
              setIsPanelOpen(true);
            }, LONG_PRESS_MS);
          }}
          onContextMenu={(e) => {
            // 電腦按右鍵或鍵盤選單鍵也能開；手機長按時則避免跳出系統選單
            e.preventDefault();
            cancelLongPress();
            startRef.current = null;
            setIsPanelOpen(true);
          }}
        >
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

    <ModalDialog
      isOpen={isPanelOpen}
      onClose={() => setIsPanelOpen(false)}
      title={t('音量與定時關閉')}
      maxWidth="22rem"
    >
      <div className="simple-panel">
        <label htmlFor="simple-volume">
          {t('音量')} {Math.round(volume * 100)}%
        </label>
        <input
          id="simple-volume"
          type="range"
          className="range-slider"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
        />
        <p>
          {t('定時關閉')}
          {sleepTimerMode === 'countdown' && ` ${formatDuration(sleepRemainingSec)}`}
        </p>
        <div className="simple-panel-options">
          {SLEEP_PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              className="pill-chip"
              onClick={() => onSetSleepTimerMinutes(mins)}
            >
              {mins} {t('分鐘')}
            </button>
          ))}
          <button
            type="button"
            className={`pill-chip ${sleepTimerMode === 'end_of_track' ? 'is-active' : ''}`}
            onClick={onSetSleepTimerEndOfTrack}
          >
            {t('播完這首')}
          </button>
          {sleepTimerMode !== 'off' && (
            <button type="button" className="pill-chip" onClick={onCancelSleepTimer}>
              {t('取消定時')}
            </button>
          )}
        </div>
      </div>
    </ModalDialog>
    </>
  );
};
