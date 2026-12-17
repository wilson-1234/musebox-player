import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  height?: number;
}

/**
 * 輕量 60fps 動態音訊頻譜視覺化（暫停或關閉面板時自動停止繪製，0% 待機耗電）
 */
export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  analyser,
  isPlaying,
  height = 56,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    let rafId = 0;

    const drawFrame = () => {
      const width = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, width, h);

      analyser.getByteFrequencyData(dataArray);
      const barCount = Math.min(36, bufferLength);
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);

      const rootStyle = getComputedStyle(document.documentElement);
      const accentColor = rootStyle.getPropertyValue('--accent').trim() || '#4f46e5';
      const accentPink = rootStyle.getPropertyValue('--accent-pink').trim() || '#ec4899';

      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, accentColor);
      grad.addColorStop(1, accentPink);
      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i] / 255;
        const barH = Math.max(3, val * (h - 4));
        const x = i * (barWidth + gap);
        const y = h - barH;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x, y, barWidth, barH, [3, 3, 0, 0]);
        } else {
          ctx.rect(x, y, barWidth, barH);
        }
        ctx.fill();
      }

      if (isPlaying) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    if (isPlaying) {
      rafId = window.requestAnimationFrame(drawFrame);
    } else {
      drawFrame();
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [analyser, isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={height}
      className="visualizer-canvas"
      aria-hidden="true"
    />
  );
};
