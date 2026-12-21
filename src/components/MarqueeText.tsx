import React, { useEffect, useRef, useState } from 'react';

interface MarqueeTextProps {
  text: string;
  className?: string;
  /**
   * 'always'：只要超出容器寬度就自動跑馬燈（用於放大播放器、迷你播放列）
   * 'mobile-always-desktop-hover'：手機版全部自動跑馬燈，電腦版滑鼠移到該列才跑馬燈
   */
  mode?: 'always' | 'mobile-always-desktop-hover';
}

export const MarqueeText: React.FC<MarqueeTextProps> = ({
  text,
  className = '',
  mode = 'always',
}) => {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);

  useEffect(() => {
    const box = boxRef.current;
    const measure = measureRef.current;
    if (!box || !measure) return;

    const update = () => {
      const boxW = box.clientWidth;
      const textW = measure.scrollWidth;
      const diff = textW - boxW;
      setOverflowPx(diff > 3 ? diff : 0);
      setContentWidth(textW);
    };

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(box);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [text]);

  const isOverflowing = overflowPx > 0;
  // 恆定舒適閱讀速度（約 38 px/秒），加上約 1.6 秒起頭停頓
  const gapPx = 44;
  const durationSec = isOverflowing ? Math.max(6.5, (contentWidth + gapPx) / 36) : 0;

  return (
    <span
      ref={boxRef}
      className={`marquee-box ${mode === 'mobile-always-desktop-hover' ? 'marquee-mode-adaptive' : 'marquee-mode-always'} ${isOverflowing ? 'is-overflowing' : ''} ${className}`.trim()}
      title={text}
      style={
        isOverflowing
          ? ({
              '--marquee-duration': `${durationSec.toFixed(2)}s`,
              '--marquee-gap': `${gapPx}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <span ref={measureRef} className="marquee-measure" aria-hidden="true">
        {text}
      </span>
      <span className="marquee-track">
        <span className="marquee-item">{text}</span>
        {isOverflowing && (
          <span className="marquee-item marquee-dup" aria-hidden="true">
            {text}
          </span>
        )}
      </span>
    </span>
  );
};
