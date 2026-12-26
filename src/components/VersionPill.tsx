import React, { useRef } from 'react';
import { APP_VERSION } from './Modals';

interface VersionPillProps {
  className?: string;
  /** 連點滿次數時觸發 */
  onUnlock: () => void;
  /** 快點滿時回報還差幾次 */
  onCountdown: (remaining: number) => void;
}

const TAPS_NEEDED = 5;
const COUNTDOWN_FROM = 2;
const TAP_GAP_MS = 2000;

/** 版本號膠囊：像 Android 開發者模式一樣，連點 5 次切換正常播放器與大按鈕版面 */
export const VersionPill: React.FC<VersionPillProps> = ({
  className = '',
  onUnlock,
  onCountdown,
}) => {
  const tapsRef = useRef({ count: 0, lastAt: 0 });

  return (
    <button
      type="button"
      className={`version-tag version-pill-btn ${className}`}
      onClick={() => {
        const now = Date.now();
        const taps = tapsRef.current;
        taps.count = now - taps.lastAt > TAP_GAP_MS ? 1 : taps.count + 1;
        taps.lastAt = now;
        const remaining = TAPS_NEEDED - taps.count;
        if (remaining <= 0) {
          taps.count = 0;
          onUnlock();
        } else if (remaining <= COUNTDOWN_FROM) {
          onCountdown(remaining);
        }
      }}
    >
      {APP_VERSION}
    </button>
  );
};
