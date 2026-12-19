import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, RotateCcw } from 'lucide-react';
import { Track } from '../types/music';
import { findActiveLyricIndex, parseLrcLyrics, setLrcOffsetMs } from '../utils/lrcParser';

export interface SyncedLyricsViewProps {
  track: Track;
  /** 父層的播放秒數（timeupdate），找不到 <audio> 元素時才使用 */
  currentTime: number;
  /** 只有畫面看得到時才跑每畫格更新 */
  active: boolean;
  onSeekTo: (seconds: number) => void;
  onSaveLyrics: (trackId: string, lyricsText: string, options?: { silent?: boolean }) => Promise<void>;
  /** player：嵌在放大播放器中（高度由外層決定、時間校正列預設收合） */
  variant?: 'modal' | 'player';
  className?: string;
}

/** 手動捲動後暫停自動捲動的時間 */
const MANUAL_SCROLL_PAUSE_MS = 3000;
const OFFSET_SAVE_DELAY_MS = 700;

/**
 * v1.21：直接讀取播放器的 <audio> 元素取得即時秒數（每一畫格更新），
 * 不必等 timeupdate（約每 250ms，Android 上更久）才換句；找不到時退回父層傳入的秒數。
 */
function readLiveAudio(): { time: number; duration: number } | null {
  if (typeof document === 'undefined') return null;
  const audios = document.querySelectorAll<HTMLAudioElement>('body > audio');
  for (const a of Array.from(audios)) {
    if (a.currentSrc || a.src) {
      const time = Number.isFinite(a.currentTime) ? a.currentTime : 0;
      const duration = Number.isFinite(a.duration) ? a.duration : 0;
      return { time, duration };
    }
  }
  return null;
}

function formatOffset(ms: number): string {
  if (ms === 0) return '未校正';
  const sec = (Math.abs(ms) / 1000).toFixed(1);
  return ms > 0 ? `歌詞提早 ${sec} 秒` : `歌詞延後 ${sec} 秒`;
}

/** 曲目是否有可顯示的歌詞 */
export function hasDisplayableLyrics(track: Track | null | undefined): boolean {
  return parseLrcLyrics(track?.lyrics).lines.length > 0;
}

/**
 * v1.21 共用歌詞捲動檢視：歌詞視窗與放大播放器都使用。
 * - 每一畫格讀取播放秒數，換句即時、目前句由左至右填色
 * - 目前句自動捲到正中央；使用者手動捲動後暫停 3 秒
 * - 時間校正（LRC [offset:]），停手 0.7 秒後永久保存
 * - 純文字歌詞依播放進度等比例捲動
 */
export const SyncedLyricsView: React.FC<SyncedLyricsViewProps> = ({
  track,
  currentTime,
  active,
  onSeekTo,
  onSaveLyrics,
  variant = 'modal',
  className = '',
}) => {
  const [activeIndex, setActiveIndex] = useState(-1);
  const [offsetBarOpen, setOffsetBarOpen] = useState(variant === 'modal');
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLElement | null>>([]);
  const userScrollUntilRef = useRef(0);
  const lastScrollTargetRef = useRef<number | null>(null);
  const currentTimePropRef = useRef(currentTime);
  currentTimePropRef.current = currentTime;

  const trackId = track.id;
  const lyricsText = track.lyrics;
  const parsed = useMemo(() => parseLrcLyrics(lyricsText), [lyricsText]);

  // ── 時間校正：先即時套用，停止點擊 0.7 秒後才寫入曲庫 ──
  const [pendingOffsetMs, setPendingOffsetMs] = useState(parsed.offsetMs);
  useEffect(() => {
    setPendingOffsetMs(parsed.offsetMs);
  }, [trackId, parsed.offsetMs]);

  useEffect(() => {
    if (lyricsText == null || pendingOffsetMs === parsed.offsetMs) return;
    const timer = window.setTimeout(() => {
      void onSaveLyrics(trackId, setLrcOffsetMs(lyricsText, pendingOffsetMs), { silent: true });
    }, OFFSET_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [lyricsText, onSaveLyrics, parsed.offsetMs, pendingOffsetMs, trackId]);

  /** 已解析時間只含「已保存」的 offset，尚未保存的差值在查詢時補上 */
  const offsetDeltaSec = (pendingOffsetMs - parsed.offsetMs) / 1000;

  const adjustOffset = (deltaMs: number) => {
    setPendingOffsetMs((prev) => Math.max(-600000, Math.min(600000, prev + deltaMs)));
  };

  // 切換歌曲或歌詞、重新顯示時重置捲動狀態
  useEffect(() => {
    setActiveIndex(-1);
    lastScrollTargetRef.current = null;
    userScrollUntilRef.current = 0;
    lineRefs.current = [];
  }, [trackId, lyricsText, active]);

  const markManualScroll = useCallback(() => {
    userScrollUntilRef.current = performance.now() + MANUAL_SCROLL_PAUSE_MS;
  }, []);

  // ── 每一畫格：計算目前句、逐字進度、自動置中捲動 ──
  const visible = active && parsed.lines.length > 0;
  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    let lastActive = -2;
    let firstFrame = true;
    let lastPlainScrollAt = 0;

    const scrollBoxTo = (box: HTMLDivElement, target: number, smooth: boolean) => {
      const max = Math.max(0, box.scrollHeight - box.clientHeight);
      const top = Math.max(0, Math.min(max, Math.round(target)));
      if (lastScrollTargetRef.current === top) return;
      lastScrollTargetRef.current = top;
      // 動畫畫格停擺時（省電／背景 WebView）平滑捲動也會卡住，直接跳到定位
      const framesAlive = performance.now() - lastFrameAt < 300;
      if (smooth && framesAlive && typeof box.scrollTo === 'function') {
        box.scrollTo({ top, behavior: 'smooth' });
      } else {
        box.scrollTop = top;
      }
    };

    let lastTickAt = 0;
    let lastFrameAt = 0;
    const tick = () => {
      lastTickAt = performance.now();
      const box = scrollBoxRef.current;
      // 容器尚未排版（例如視窗仍在開啟動畫中）就先跳過
      if (!box || box.clientHeight === 0) return;
      const live = readLiveAudio();
      const t = live ? live.time : currentTimePropRef.current;
      const now = performance.now();
      const paused = now < userScrollUntilRef.current;
      if (paused) lastScrollTargetRef.current = null; // 恢復後重新置中

      if (parsed.isSynced) {
        const lookup = t + offsetDeltaSec;
        const idx = findActiveLyricIndex(parsed.lines, lookup);
        if (idx !== lastActive) {
          lastActive = idx;
          setActiveIndex(idx);
        }

        // 目前句的演唱進度（0~1），以 CSS 變數畫出由左至右的填色
        const el = idx >= 0 ? lineRefs.current[idx] : null;
        if (el) {
          const start = parsed.lines[idx].time;
          const next = parsed.lines[idx + 1]?.time;
          const end = next !== undefined && next > start ? next : start + 4;
          const p = Math.max(0, Math.min(1, (lookup - start) / Math.max(0.3, end - start)));
          el.style.setProperty('--lyric-progress', `${(p * 100).toFixed(1)}%`);
        }

        if (!paused) {
          if (idx < 0) {
            scrollBoxTo(box, 0, !firstFrame);
          } else if (el) {
            scrollBoxTo(box, el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, !firstFrame);
          }
          firstFrame = false;
        }
      } else if (!paused && live && live.duration > 0) {
        // 純文字歌詞沒有時間軸：依播放進度等比例緩慢捲動
        if (firstFrame || now - lastPlainScrollAt > 800) {
          lastPlainScrollAt = now;
          const ratio = Math.max(0, Math.min(1, t / live.duration));
          scrollBoxTo(box, ratio * (box.scrollHeight - box.clientHeight), !firstFrame);
          firstFrame = false;
        }
      }
    };

    const frame = () => {
      raf = window.requestAnimationFrame(frame);
      lastFrameAt = performance.now();
      tick();
    };
    raf = window.requestAnimationFrame(frame);
    // 部分 WebView／省電模式會暫停 requestAnimationFrame：以 200ms 計時器備援，確保仍會換句與捲動
    const fallback = window.setInterval(() => {
      if (performance.now() - lastTickAt > 150) tick();
    }, 200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearInterval(fallback);
    };
  }, [offsetDeltaSec, parsed, visible]);

  if (parsed.lines.length === 0) return null;

  const offsetButtons = (
    <div className="lyrics-offset-btns">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(-5000)} title="歌詞出現太早：延後 5 秒">
        延後 5s
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(-500)} title="歌詞出現太早：延後 0.5 秒">
        延後 0.5s
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(500)} title="歌詞出現太晚：提早 0.5 秒">
        提早 0.5s
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(5000)} title="歌詞出現太晚：提早 5 秒">
        提早 5s
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => setPendingOffsetMs(0)}
        disabled={pendingOffsetMs === 0}
        title="時間校正歸零"
        aria-label="時間校正歸零"
      >
        <RotateCcw size={13} />
      </button>
    </div>
  );

  return (
    <div className={`synced-lyrics synced-lyrics--${variant} ${className}`}>
      {parsed.isSynced && (
        <div className="lyrics-offset-bar" role="group" aria-label="歌詞時間校正">
          <button
            type="button"
            className="lyrics-offset-label"
            onClick={() => setOffsetBarOpen((v) => !v)}
            aria-expanded={offsetBarOpen}
            title="歌詞時間對不上時點這裡校正"
          >
            <Clock3 size={13} aria-hidden="true" />
            時間校正：<strong>{formatOffset(pendingOffsetMs)}</strong>
          </button>
          {offsetBarOpen && offsetButtons}
        </div>
      )}
      <div
        className={`lyrics-scroll-box ${parsed.isSynced ? 'is-synced' : 'is-plain'}`}
        ref={scrollBoxRef}
        onWheel={markManualScroll}
        onTouchStart={markManualScroll}
        onTouchMove={markManualScroll}
        onPointerDown={(e) => {
          // 只有拖曳捲軸（點在容器本身而非歌詞列）才算手動捲動
          if (e.target === e.currentTarget) markManualScroll();
        }}
        onKeyDown={markManualScroll}
      >
        <p className="lyrics-tip">
          {parsed.isSynced
            ? '點擊任一句歌詞可直接跳轉；時間對不上時用「時間校正」調整'
            : '這份歌詞沒有時間軸，會依播放進度自動捲動'}
        </p>
        {parsed.lines.map((line, idx) => {
          if (!parsed.isSynced) {
            return (
              <p key={idx} className="lyric-line">
                {line.text}
              </p>
            );
          }
          const state = idx === activeIndex ? 'is-active' : idx < activeIndex ? 'is-past' : '';
          return (
            <button
              key={`${line.time}-${idx}`}
              ref={(el) => {
                lineRefs.current[idx] = el;
              }}
              type="button"
              className={`lyric-line lyric-line--synced ${state}`}
              aria-current={idx === activeIndex ? 'true' : undefined}
              onClick={() => {
                userScrollUntilRef.current = 0;
                lastScrollTargetRef.current = null;
                onSeekTo(Math.max(0, line.time - offsetDeltaSec));
              }}
            >
              <span className="lyric-line-text">{line.text}</span>
            </button>
          );
        })}
        <div className="lyrics-scroll-spacer" aria-hidden="true" />
      </div>
    </div>
  );
};
