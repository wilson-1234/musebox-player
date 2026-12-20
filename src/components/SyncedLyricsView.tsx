import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Crosshair, RotateCcw } from 'lucide-react';
import { Track } from '../types/music';
import {
  LyricDisplayItem,
  buildLyricDisplayItems,
  findActiveItemIndex,
  isEstimatedLyrics,
  parseLrcLyrics,
  setLrcOffsetMs,
} from '../utils/lrcParser';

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
/** 目前句捲到距離頂端約 38% 的位置（參考 Apple Music：視線略高於中央） */
const ACTIVE_ANCHOR_RATIO = 0.38;
/** 長按一句歌詞多久視為「對齊這一句」 */
const LONG_PRESS_MS = 550;
/** 點擊對齊時扣掉的人類反應時間 */
const TAP_REACTION_SEC = 0.2;
/** 捲動彈簧的收斂速度（越大越快） */
const SCROLL_SPRING_RATE = 9;

/**
 * 直接讀取播放器的 <audio> 元素取得即時秒數（媒體時間，與倍速無關），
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

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** 曲目是否有可顯示的歌詞 */
export function hasDisplayableLyrics(track: Track | null | undefined): boolean {
  return parseLrcLyrics(track?.lyrics).lines.length > 0;
}

type PlainItem = { kind: 'plain'; text: string };

/** lyrics-next：全域「藍牙耳機延遲補償」（所有歌曲共用，存在 localStorage） */
const LATENCY_STORAGE_KEY = 'echo-lyrics-latency-ms';
const LATENCY_EVENT = 'echo-lyrics-latency-change';
const LATENCY_MAX_MS = 1000;

function readLatencyMs(): number {
  try {
    const n = Number(localStorage.getItem(LATENCY_STORAGE_KEY));
    return Number.isFinite(n) ? Math.max(0, Math.min(LATENCY_MAX_MS, n)) : 0;
  } catch {
    return 0;
  }
}

function useLyricsLatency(): [number, (ms: number) => void] {
  const [latencyMs, setLatencyState] = useState(readLatencyMs);
  useEffect(() => {
    const sync = () => setLatencyState(readLatencyMs());
    window.addEventListener(LATENCY_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(LATENCY_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const setLatency = useCallback((ms: number) => {
    const v = Math.max(0, Math.min(LATENCY_MAX_MS, Math.round(ms / 50) * 50));
    try {
      localStorage.setItem(LATENCY_STORAGE_KEY, String(v));
    } catch {
      // 無法保存時僅本次有效
    }
    setLatencyState(v);
    window.dispatchEvent(new Event(LATENCY_EVENT));
  }, []);
  return [latencyMs, setLatency];
}

/**
 * 共用歌詞捲動檢視（歌詞視窗與放大播放器都使用）。
 * v1.21：每畫格讀取播放秒數、目前句填色、手動捲動暫停 3 秒、時間校正、純文字依進度捲動
 * v1.22：點歌詞一鍵對齊、彈簧式平滑捲動到 38% 處、依距離淡出／模糊、前奏與間奏三點動畫、
 *        同時間戳翻譯行合併、鍵盤 [ ] 微調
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
  const [alignMode, setAlignMode] = useState(false);
  const [alignNotice, setAlignNotice] = useState<string | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const userScrollUntilRef = useRef(0);
  const resyncScrollRef = useRef(true);
  const longPressRef = useRef<{ timer: number; fired: boolean } | null>(null);
  const currentTimePropRef = useRef(currentTime);
  currentTimePropRef.current = currentTime;

  const trackId = track.id;
  const lyricsText = track.lyrics;
  const parsed = useMemo(() => parseLrcLyrics(lyricsText), [lyricsText]);
  const items: Array<LyricDisplayItem | PlainItem> = useMemo(
    () =>
      parsed.isSynced
        ? buildLyricDisplayItems(parsed.lines)
        : parsed.lines.map((l) => ({ kind: 'plain' as const, text: l.text })),
    [parsed]
  );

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
  const [latencyMs, setLatencyMs] = useLyricsLatency();
  /** 查詢用秒差：尚未保存的校正差值 − 藍牙延遲（耳機聲音較晚到，歌詞也要晚一點） */
  const lookupShiftSec = (pendingOffsetMs - parsed.offsetMs - latencyMs) / 1000;

  const clampOffset = (ms: number) => Math.max(-600000, Math.min(600000, Math.round(ms)));
  const adjustOffset = useCallback((deltaMs: number) => {
    setPendingOffsetMs((prev) => clampOffset(prev + deltaMs));
    resyncScrollRef.current = true;
  }, []);

  /**
   * 一鍵對齊：把這一句設定為「現在正在唱」。
   * 句子原始時間 raw ＝ 已解析時間 ＋ 已保存 offset；要讓它在 (現在 − 反應時間) 亮起，
   * 新 offset ＝ raw − (現在 − 反應時間)。
   */
  const alignItemToNow = useCallback(
    (item: LyricDisplayItem) => {
      const live = readLiveAudio();
      const now = live ? live.time : currentTimePropRef.current;
      const rawSec = item.time + parsed.offsetMs / 1000;
      // 取到 50ms，之後用 ±0.5s 微調也能剛好回到 0
      // 對齊時扣除藍牙延遲，讓「每首歌的校正」只代表歌詞本身的時間差
      const heardSec = now - latencyMs / 1000;
      const next = clampOffset(Math.round(((rawSec - (heardSec - TAP_REACTION_SEC)) * 1000) / 50) * 50);
      setPendingOffsetMs(next);
      setAlignMode(false);
      setAlignNotice(`已對齊這一句：${formatOffset(next)}`);
      userScrollUntilRef.current = 0;
      resyncScrollRef.current = true;
      navigator.vibrate?.(15);
    },
    [latencyMs, parsed.offsetMs]
  );

  useEffect(() => {
    if (!alignNotice) return;
    const t = window.setTimeout(() => setAlignNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [alignNotice]);

  // 切換歌曲或歌詞、重新顯示時重置捲動狀態
  useEffect(() => {
    setActiveIndex(-1);
    setAlignMode(false);
    resyncScrollRef.current = true;
    userScrollUntilRef.current = 0;
    itemRefs.current = [];
  }, [trackId, lyricsText, active]);

  const markManualScroll = useCallback(() => {
    userScrollUntilRef.current = performance.now() + MANUAL_SCROLL_PAUSE_MS;
  }, []);

  // 讓上下留白跟著歌詞框高度走，第一句與最後一句也能捲到定位
  useEffect(() => {
    const box = scrollBoxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      box.style.setProperty('--lyrics-box-h', `${box.clientHeight}px`);
      resyncScrollRef.current = true;
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [items.length, active]);

  // 鍵盤 [ ] 微調 0.5 秒（只在有時間軸、且這個檢視在最上層時）
  useEffect(() => {
    if (!active || !parsed.isSynced) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' && e.key !== ']') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (variant === 'player' && document.querySelector('dialog[open] .synced-lyrics--modal')) return;
      e.preventDefault();
      adjustOffset(e.key === ']' ? 500 : -500);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, adjustOffset, parsed.isSynced, variant]);

  // ── 每一畫格：目前項目、句內進度、彈簧式捲動 ──
  const visible = active && items.length > 0;
  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    let lastActive = -2;
    let lastTickAt = 0;
    let lastFrameAt = 0;
    let scrollPos: number | null = null;
    const reduced = prefersReducedMotion();

    const tick = () => {
      const tickNow = performance.now();
      const dt = lastTickAt ? Math.min(0.1, (tickNow - lastTickAt) / 1000) : 0.016;
      lastTickAt = tickNow;
      const box = scrollBoxRef.current;
      if (!box || box.clientHeight === 0) return;
      const live = readLiveAudio();
      const t = live ? live.time : currentTimePropRef.current;
      const paused = tickNow < userScrollUntilRef.current;
      const lookup = t + lookupShiftSec;

      // 1) 計算捲動目標
      let target: number | null = null;
      if (parsed.isSynced) {
        const idx = findActiveItemIndex(items as LyricDisplayItem[], lookup);
        if (idx !== lastActive) {
          lastActive = idx;
          setActiveIndex(idx);
        }
        const el = idx >= 0 ? itemRefs.current[idx] : null;
        const item = idx >= 0 ? (items[idx] as LyricDisplayItem) : null;
        if (el && item) {
          // 句內進度：歌詞句由左至右填色、間奏三點依序亮起
          const nextTime = (items[idx + 1] as LyricDisplayItem | undefined)?.time;
          const end = item.kind === 'gap' ? item.end : nextTime !== undefined && nextTime > item.time ? nextTime : item.time + 4;
          const p = Math.max(0, Math.min(1, (lookup - item.time) / Math.max(0.3, end - item.time)));
          el.style.setProperty('--lyric-progress', `${(p * 100).toFixed(1)}%`);
          if (item.kind === 'gap') el.dataset.lit = String(Math.min(3, Math.floor(p * 3) + 1));
          target = el.offsetTop + el.offsetHeight / 2 - box.clientHeight * ACTIVE_ANCHOR_RATIO;
        } else if (idx < 0) {
          target = 0;
        }
      } else if (live && live.duration > 0) {
        // 純文字歌詞沒有時間軸：依播放進度等比例緩慢捲動
        target = Math.max(0, Math.min(1, t / live.duration)) * (box.scrollHeight - box.clientHeight);
      }

      // 2) 彈簧式捲動（手動捲動時暫停；畫格停擺或減少動態時直接跳到定位）
      if (paused) {
        scrollPos = null;
        return;
      }
      if (target === null) return;
      const max = Math.max(0, box.scrollHeight - box.clientHeight);
      target = Math.max(0, Math.min(max, target));
      const framesAlive = tickNow - lastFrameAt < 300;
      if (scrollPos === null) scrollPos = box.scrollTop;
      if (resyncScrollRef.current || reduced || !framesAlive) {
        resyncScrollRef.current = false;
        scrollPos = target;
      } else {
        const diff = target - scrollPos;
        if (Math.abs(diff) < 0.5) scrollPos = target;
        else scrollPos += diff * (1 - Math.exp(-dt * SCROLL_SPRING_RATE));
      }
      if (Math.abs(box.scrollTop - scrollPos) >= 0.5) box.scrollTop = scrollPos;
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
  }, [items, lookupShiftSec, parsed.isSynced, visible]);

  if (items.length === 0) return null;

  const startLongPress = (item: LyricDisplayItem) => {
    cancelLongPress();
    const state = { timer: 0, fired: false };
    state.timer = window.setTimeout(() => {
      state.fired = true;
      alignItemToNow(item);
    }, LONG_PRESS_MS);
    longPressRef.current = state;
  };
  const cancelLongPress = () => {
    if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
  };

  const offsetButtons = (
    <div className="lyrics-offset-btns">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(-5000)} title="歌詞出現太早：延後 5 秒">
        延後 5s
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(-500)} title="歌詞出現太早：延後 0.5 秒（鍵盤 [）">
        延後 0.5s
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(500)} title="歌詞出現太晚：提早 0.5 秒（鍵盤 ]）">
        提早 0.5s
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustOffset(5000)} title="歌詞出現太晚：提早 5 秒">
        提早 5s
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          setPendingOffsetMs(0);
          resyncScrollRef.current = true;
        }}
        disabled={pendingOffsetMs === 0}
        title="時間校正歸零"
        aria-label="時間校正歸零"
      >
        <RotateCcw size={13} />
      </button>
      <div className="lyrics-latency-row" title="戴藍牙耳機時聲音會晚一點才傳到耳朵，歌詞看起來就會太早；在這裡補償（所有歌曲共用）">
        <span>藍牙耳機延遲補償：{(latencyMs / 1000).toFixed(2)} 秒</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLatencyMs(latencyMs - 50)} disabled={latencyMs <= 0} aria-label="減少藍牙延遲補償">
          −
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLatencyMs(latencyMs + 50)} disabled={latencyMs >= LATENCY_MAX_MS} aria-label="增加藍牙延遲補償">
          ＋
        </button>
      </div>
    </div>
  );

  const renderSynced = (item: LyricDisplayItem, idx: number) => {
    // 以「原始時間」當 key：儲存時間校正後各句不必重新掛載，避免閃爍
    const rawKey = (item.time + parsed.offsetMs / 1000).toFixed(2);
    const dist = activeIndex < 0 ? idx + 1 : Math.abs(idx - activeIndex);
    const style = { '--dist': Math.min(dist, 6) } as React.CSSProperties;
    const isActive = idx === activeIndex;
    if (item.kind === 'gap') {
      return (
        <div
          key={`gap-${rawKey}-${item.prelude ? 'p' : 'i'}`}
          ref={(el) => {
            itemRefs.current[idx] = el;
          }}
          className={`lyric-gap ${isActive ? 'is-active' : ''} ${item.prelude ? 'is-prelude' : ''}`}
          style={style}
          aria-hidden="true"
        >
          <span className="lyric-gap-dot" />
          <span className="lyric-gap-dot" />
          <span className="lyric-gap-dot" />
        </div>
      );
    }
    return (
      <button
        key={`line-${rawKey}-${item.text}`}
        ref={(el) => {
          itemRefs.current[idx] = el;
        }}
        type="button"
        className={`lyric-line lyric-line--synced ${isActive ? 'is-active' : ''} ${idx < activeIndex ? 'is-past' : ''}`}
        style={style}
        aria-current={isActive ? 'true' : undefined}
        onPointerDown={(e) => {
          if (e.button === 0) startLongPress(item);
        }}
        onPointerUp={cancelLongPress}
        onPointerLeave={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (longPressRef.current?.fired) {
            longPressRef.current = null;
            return;
          }
          if (alignMode) {
            alignItemToNow(item);
            return;
          }
          userScrollUntilRef.current = 0;
          resyncScrollRef.current = true;
          onSeekTo(Math.max(0, item.time - lookupShiftSec));
        }}
      >
        <span className="lyric-line-text">{item.text}</span>
        {item.sub.map((s, i) => (
          <span key={i} className="lyric-line-sub">
            {s}
          </span>
        ))}
      </button>
    );
  };

  return (
    <div className={`synced-lyrics synced-lyrics--${variant} ${alignMode ? 'is-align-mode' : ''} ${className}`}>
      {parsed.isSynced && (
        <div className="lyrics-offset-bar" role="group" aria-label="歌詞時間校正">
          <div className="lyrics-offset-row">
            <button
              type="button"
              className="lyrics-offset-label"
              onClick={() => setOffsetBarOpen((v) => !v)}
              aria-expanded={offsetBarOpen}
              title="歌詞時間對不上時點這裡微調"
            >
              <Clock3 size={13} aria-hidden="true" />
              時間校正：<strong>{formatOffset(pendingOffsetMs)}</strong>
            </button>
            <button
              type="button"
              className={`btn btn-sm lyrics-align-btn ${alignMode ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setAlignMode((v) => !v)}
              aria-pressed={alignMode}
              title="點這裡後，再點「現在正在唱」的那一句，自動算出時間差（也可以直接長按那一句）"
            >
              <Crosshair size={13} aria-hidden="true" />
              {alignMode ? '取消對齊' : '對齊'}
            </button>
          </div>
          {offsetBarOpen && offsetButtons}
          {/* v1.25：時間為估算的歌詞，提示可長按對齊（校正過就不再顯示） */}
          {!alignMode && !alignNotice && pendingOffsetMs === 0 && isEstimatedLyrics(track?.lyrics) && (
            <p className="lyrics-align-hint lyrics-estimated-hint">
              這首的時間是估算的，長按正在唱的那一句即可對齊
            </p>
          )}
          {(alignMode || alignNotice) && (
            <p className="lyrics-align-hint" aria-live="polite">
              {alignMode ? '👆 現在唱到哪一句？點那一句就會自動對齊時間' : alignNotice}
            </p>
          )}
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
            ? '點一句跳轉；時間不準時「長按」正在唱的那一句即可自動對齊'
            : '這份歌詞沒有時間軸，會依播放進度自動捲動'}
        </p>
        {items.map((item, idx) =>
          item.kind === 'plain' ? (
            <p key={idx} className="lyric-line">
              {item.text}
            </p>
          ) : (
            renderSynced(item, idx)
          )
        )}
        <div className="lyrics-scroll-spacer" aria-hidden="true" />
      </div>
    </div>
  );
};
