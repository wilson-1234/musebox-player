import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Edit3,
  FileText,
  Heart,
  ListOrdered,
  ListPlus,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AbLoopState, SleepTimerMode } from '../hooks/useAudioPlayer';
import { LANGUAGE_BADGE_COLORS, RepeatMode, Track } from '../types/music';
import { formatDuration } from '../utils/formatters';
import { useI18n } from '../utils/i18n';
import { ModalDialog } from './ModalDialog';
import { TrackCover } from './TrackCover';
import { MarqueeText } from './MarqueeText';
import { LyricsPackImportButton } from './LyricsModal';
import { SyncedLyricsView, hasDisplayableLyrics } from './SyncedLyricsView';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  repeatMode: RepeatMode;
  isShuffle: boolean;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  eqEnabled: boolean;
  abLoop: AbLoopState;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number;
  queueCount: number;
  onTogglePlayPause: () => void;
  onSeekTo: (sec: number) => void;
  onSeekBy: (deltaSec: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleFavorite?: (track: Track) => void;
  onAddToPlaylist?: (track: Track) => void;
  onEditTrack?: (track: Track) => void;
  onOpenLyrics?: () => void;
  /** v1.21：放大播放器內嵌動態歌詞（時間校正會寫回歌詞） */
  onSaveLyrics?: (trackId: string, lyricsText: string, options?: { silent?: boolean }) => Promise<void>;
  onImportLyricsPack?: (file: File) => void;
  onOpenEqualizer?: () => void;
  onOpenQueue?: () => void;
  onSelectArtist?: (artist: string) => void;
}

export const REPEAT_LABELS: Record<RepeatMode, string> = {
  off: '循環播放：關閉',
  all: '循環播放：全部列表循環',
  one: '循環播放：單曲循環',
};

export const PlayerBar: React.FC<PlayerBarProps> = ({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  repeatMode,
  isShuffle,
  volume,
  isMuted,
  playbackRate,
  eqEnabled,
  abLoop,
  sleepTimerMode,
  sleepRemainingSec,
  queueCount,
  onTogglePlayPause,
  onSeekTo,
  onSeekBy,
  onPrev,
  onNext,
  onCycleRepeat,
  onToggleShuffle,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onAddToPlaylist,
  onEditTrack,
  onOpenLyrics,
  onSaveLyrics,
  onImportLyricsPack,
  onOpenEqualizer,
  onOpenQueue,
}) => {
  const { locale, t, langLabel } = useI18n();
  const isEn = locale === 'en';
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
  const [expandedViewMode, setExpandedViewMode] = useState<'cover' | 'lyrics'>('cover');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [isClosingSheet, setIsClosingSheet] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);
  const gestureAxisRef = useRef<'none' | 'down' | 'horizontal'>('none');

  // v2.21.3：60fps 原生雙頁橫向跟手滑動切換「圖片 / 歌詞」＋ 彈性下滑縮小收合
  const lyricsText = currentTrack?.lyrics;
  const hasLyrics = useMemo(() => hasDisplayableLyrics(currentTrack), [lyricsText]); // eslint-disable-line react-hooks/exhaustive-deps
  const showExpandedLyrics = Boolean(currentTrack && onSaveLyrics && hasLyrics);

  const dismissExpandedSmoothly = () => {
    if (isClosingSheet) return;
    setIsClosingSheet(true);
    setDragOffsetY(0);
    setSwipeOffsetX(0);
    window.setTimeout(() => {
      setIsClosingSheet(false);
      setIsMobileExpanded(false);
    }, 185);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isClosingSheet) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"], button, a, label')) return;
    const touch = e.touches[0];
    if (!touch) return;
    dragStartYRef.current = touch.clientY;
    dragStartXRef.current = touch.clientX;
    dragStartTimeRef.current = Date.now();
    gestureAxisRef.current = 'none';
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || dragStartXRef.current === null) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dy = touch.clientY - dragStartYRef.current;
    const dx = touch.clientX - dragStartXRef.current;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (gestureAxisRef.current === 'none') {
      if (absDx > 10 && absDx > absDy * 1.15) {
        gestureAxisRef.current = 'horizontal';
      } else if (dy > 10 && dy > absDx * 1.15) {
        const target = e.target as HTMLElement | null;
        const lyricsEl = target?.closest('.expanded-lyrics, .synced-lyrics-scroll') as HTMLElement | null;
        if (lyricsEl && lyricsEl.scrollTop > 4) {
          dragStartYRef.current = null;
          dragStartXRef.current = null;
          return;
        }
        gestureAxisRef.current = 'down';
      } else if (dy < -12) {
        dragStartYRef.current = null;
        dragStartXRef.current = null;
        return;
      } else {
        return;
      }
    }

    if (gestureAxisRef.current === 'down' && dy > 0) {
      setDragOffsetY(Math.min(dy, 360));
    } else if (gestureAxisRef.current === 'horizontal') {
      // 1:1 跟手拉動軌道，超出邊界時套用柔軟橡皮筋阻尼
      const atLeftEdge = expandedViewMode === 'cover' && dx > 0;
      const atRightEdge = expandedViewMode === 'lyrics' && dx < 0;
      const clamped = atLeftEdge || atRightEdge ? dx * 0.24 : Math.max(-260, Math.min(260, dx));
      setSwipeOffsetX(clamped);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const axis = gestureAxisRef.current;
    const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);

    if (axis === 'down') {
      const velocity = dragOffsetY / elapsed;
      if (dragOffsetY > 82 || (dragOffsetY > 40 && velocity > 0.32)) {
        dismissExpandedSmoothly();
      } else {
        setDragOffsetY(0);
      }
    } else if (axis === 'horizontal' && dragStartXRef.current !== null) {
      const endX = e.changedTouches[0]?.clientX ?? dragStartXRef.current;
      const totalDx = endX - dragStartXRef.current;
      const velocityX = Math.abs(totalDx) / elapsed;
      const triggered = Math.abs(totalDx) > 52 || (Math.abs(totalDx) > 24 && velocityX > 0.25);
      if (triggered) {
        if (totalDx < 0) {
          setExpandedViewMode('lyrics');
        } else {
          setExpandedViewMode('cover');
        }
      }
      setSwipeOffsetX(0);
    }

    dragStartYRef.current = null;
    dragStartXRef.current = null;
    gestureAxisRef.current = 'none';
  };

  const barPointerDownInteractiveRef = useRef(false);

  const isInteractiveBarTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest('button, input, a, select, textarea, [role="button"], .player-timeline')
    );
  };

  const handlePlayerBarPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    barPointerDownInteractiveRef.current = isInteractiveBarTarget(e.target);
  };

  const handlePlayerBarClick = (e: React.MouseEvent<HTMLElement>) => {
    const startedOnInteractive = barPointerDownInteractiveRef.current;
    barPointerDownInteractiveRef.current = false;
    if (!currentTrack || startedOnInteractive || isInteractiveBarTarget(e.target)) {
      return;
    }
    setIsMobileExpanded(true);
  };

  const hasActiveAudioFx =
    eqEnabled || playbackRate !== 1.0 || abLoop.a !== null || sleepTimerMode !== 'off';

  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <>
      <footer
        className={`player-bar${currentTrack ? ' is-clickable' : ''}`}
        aria-label="音樂播放控制列"
        onPointerDown={handlePlayerBarPointerDown}
        onClick={handlePlayerBarClick}
      >
        {/* 頂部細進度條（在行動版迷你播放列提供即時視覺回饋） */}
        <div
          className="player-mini-progress"
          style={{ '--progress': `${progressPercent}%` } as React.CSSProperties}
        />

        <div className="player-bar-inner">
          {/* 左側：封面與曲目資訊（點擊迷你播放器任意空白處或封面皆可展開全畫面大播放器） */}
          <div className="player-track-info">
            <button
              type="button"
              className="player-expand-trigger"
              onClick={() => currentTrack && setIsMobileExpanded(true)}
              disabled={!currentTrack}
              aria-label={currentTrack ? '展開全螢幕播放介面' : '尚未選擇歌曲'}
            >
              <TrackCover track={currentTrack} size="md" isPlaying={isPlaying} />
            </button>

            <div className="player-meta">
              {currentTrack ? (
                <>
                  <div className="player-title-row">
                    <MarqueeText text={currentTrack.title} className="player-title" mode="always" />
                    <span
                      className={`lang-badge ${LANGUAGE_BADGE_COLORS[currentTrack.language]}`}
                    >
                      {langLabel(currentTrack.language)}
                    </span>
                  </div>
                  <span className="player-artist-sub" title={currentTrack.artist}>
                    {currentTrack.artist}
                  </span>
                </>
              ) : (
                <>
                  <span className="player-title muted">{t('尚未播放音樂')}</span>
                  <span className="player-artist-sub">{t('匯入本機音檔或載入範例曲目即可開始')}</span>
                </>
              )}
            </div>

            {currentTrack && (
              <div className="player-quick-actions desktop-only">
                {onToggleFavorite && (
                  <button
                    type="button"
                    className={`icon-btn fav-btn ${currentTrack.isFavorite ? 'is-active' : ''}`}
                    onClick={() => onToggleFavorite(currentTrack)}
                    aria-label={currentTrack.isFavorite ? '取消最愛' : '加入最愛'}
                    title={currentTrack.isFavorite ? '取消最愛' : '加入最愛'}
                  >
                    <Heart size={18} fill={currentTrack.isFavorite ? 'currentColor' : 'none'} />
                  </button>
                )}
                {onAddToPlaylist && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onAddToPlaylist(currentTrack)}
                    aria-label="將目前播放歌曲加入歌單"
                    title="新增至歌單 (快捷鍵 A)"
                  >
                    <ListPlus size={18} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 中央：核心播放控制按鈕 + 時間軸進度條 */}
          <div className="player-center">
            <div className="player-controls">
              <button
                type="button"
                className={`icon-btn desktop-only ${isShuffle ? 'is-highlighted' : ''}`}
                onClick={onToggleShuffle}
                aria-label={isShuffle ? '隨機播放：開啟' : '隨機播放：關閉'}
                title={isShuffle ? '隨機播放：開啟' : '隨機播放：關閉'}
              >
                <Shuffle size={17} />
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={onPrev}
                disabled={!currentTrack}
                aria-label="上一首"
                title="上一首 (短按 ←)"
              >
                <SkipBack size={19} />
              </button>

              <button
                type="button"
                className="icon-btn seek-step-btn desktop-only"
                onClick={() => onSeekBy(-10)}
                disabled={!currentTrack}
                aria-label="快退 10 秒"
                title="快退 10 秒 (長按 ← 連續快退)"
              >
                <RotateCcw size={17} />
                <span className="seek-step-label">10</span>
              </button>

              <button
                type="button"
                className="play-hero-btn"
                onClick={onTogglePlayPause}
                aria-label={isPlaying ? '暫停' : '播放'}
                title={isPlaying ? '暫停 (空白鍵)' : '播放 (空白鍵)'}
              >
                {isPlaying ? <Pause size={22} /> : <Play size={22} className="play-offset" />}
              </button>

              <button
                type="button"
                className="icon-btn seek-step-btn desktop-only"
                onClick={() => onSeekBy(10)}
                disabled={!currentTrack}
                aria-label="快進 10 秒"
                title="快進 10 秒 (長按 → 連續快進)"
              >
                <RotateCw size={17} />
                <span className="seek-step-label">10</span>
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={onNext}
                disabled={!currentTrack}
                aria-label="下一首"
                title="下一首 (短按 →)"
              >
                <SkipForward size={19} />
              </button>

              <button
                type="button"
                className={`icon-btn desktop-only ${repeatMode !== 'off' ? 'is-highlighted' : ''}`}
                onClick={onCycleRepeat}
                aria-label={REPEAT_LABELS[repeatMode]}
                title={REPEAT_LABELS[repeatMode]}
              >
                {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
              </button>
            </div>

            <div className="player-timeline desktop-only">
              <span className="time-label">{formatDuration(currentTime)}</span>
              <input
                type="range"
                className="range-slider progress-slider"
                min={0}
                max={effectiveDuration || 100}
                step={0.2}
                value={Math.min(currentTime, effectiveDuration || 100)}
                disabled={!currentTrack}
                onChange={(e) => onSeekTo(Number(e.target.value))}
                style={{ '--progress': `${progressPercent}%` } as React.CSSProperties}
                aria-label="播放進度條"
              />
              <span className="time-label">{formatDuration(effectiveDuration)}</span>
            </div>
          </div>

          {/* 右側：編輯歌曲 / 待播佇列與音量控制（桌面版顯示） */}
          <div className="player-volume desktop-only">
            {sleepTimerMode !== 'off' && (
              <button
                type="button"
                className="player-status-pill"
                onClick={onOpenEqualizer}
                title="睡眠定時器運作中，點擊調整"
              >
                <Moon size={12} />
                <span>
                  {sleepTimerMode === 'end_of_track'
                    ? '本曲後停'
                    : formatDuration(sleepRemainingSec)}
                </span>
              </button>
            )}

            {onEditTrack && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => currentTrack && onEditTrack(currentTrack)}
                disabled={!currentTrack}
                aria-label={isEn ? 'Edit Song Info' : '編輯歌曲'}
                title={isEn ? 'Edit Song Info & Tags' : '編輯歌曲資訊與分類'}
              >
                <Edit3 size={17} />
              </button>
            )}

            <button
              type="button"
              className="icon-btn"
              onClick={onOpenQueue}
              aria-label="開啟待播佇列"
              title={`待播佇列（共 ${queueCount} 首）`}
            >
              <ListOrdered size={17} />
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onToggleMute}
              aria-label={isMuted || volume === 0 ? '取消靜音' : '靜音'}
              title="靜音切換 (M)"
            >
              {isMuted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
            <input
              type="range"
              className="range-slider volume-slider"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              style={
                { '--progress': `${(isMuted ? 0 : volume) * 100}%` } as React.CSSProperties
              }
              aria-label="音量大小"
            />
          </div>
        </div>
      </footer>

      {/* v2.21.3：YouTube Music 風格展開播放面板（60fps 橫向雙頁滑動 圖片/歌詞 ＋ 彈性下滑縮小） */}
      <ModalDialog
        isOpen={isMobileExpanded && Boolean(currentTrack)}
        onClose={() => {
          setDragOffsetY(0);
          setSwipeOffsetX(0);
          setIsClosingSheet(false);
          setIsMobileExpanded(false);
        }}
        title={isEn ? 'Now Playing' : '正在播放'}
        maxWidth={expandedViewMode === 'lyrics' && showExpandedLyrics ? '32rem' : '28rem'}
        className={`expanded-player-dialog expanded-player-ytm${expandedViewMode === 'lyrics' && showExpandedLyrics ? ' has-lyrics' : ''}${isClosingSheet ? ' is-closing' : ''}`}
      >
        {currentTrack && (
          <div
            className={`expanded-player ${expandedViewMode === 'lyrics' && showExpandedLyrics ? 'has-lyrics' : ''} ${dragOffsetY > 0 ? 'is-dragging-down' : ''}`}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            style={
              isClosingSheet
                ? {
                    transform: 'translate3d(0, 72vh, 0) scale(0.92)',
                    opacity: 0,
                    transition: 'transform 0.19s cubic-bezier(0.32, 0, 0.67, 0), opacity 0.18s ease',
                  }
                : dragOffsetY > 0
                  ? {
                      transform: `translate3d(0, ${dragOffsetY}px, 0) scale(${Math.max(0.93, 1 - dragOffsetY / 2600)})`,
                      opacity: Math.max(0.5, 1 - dragOffsetY / 420),
                      transition: 'none',
                    }
                  : undefined
            }
          >
            {/* 頂部：下滑收合手把 ＋ 左側收合箭頭 ＋ 中央「圖片 | 歌詞」滑動切換膠囊 */}
            <div className="expanded-drag-pill" aria-hidden="true" />
            <div className="expanded-topbar">
              <button
                type="button"
                className="icon-btn expanded-collapse-btn"
                onClick={dismissExpandedSmoothly}
                aria-label={isEn ? 'Collapse Player' : '收合播放面板'}
                title={isEn ? 'Collapse Player' : '收合播放面板'}
              >
                <ChevronDown size={22} />
              </button>

              <div
                className={`expanded-mode-switch mode-${expandedViewMode}`}
                role="tablist"
                aria-label={isEn ? 'Switch Cover or Lyrics' : '切換圖片或歌詞'}
              >
                <span className="expanded-mode-indicator" aria-hidden="true" />
                <button
                  type="button"
                  role="tab"
                  aria-selected={expandedViewMode === 'cover'}
                  className={`expanded-mode-btn ${expandedViewMode === 'cover' ? 'is-active' : ''}`}
                  onClick={() => setExpandedViewMode('cover')}
                >
                  {isEn ? 'Cover' : '圖片'}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={expandedViewMode === 'lyrics'}
                  className={`expanded-mode-btn ${expandedViewMode === 'lyrics' ? 'is-active' : ''}`}
                  onClick={() => setExpandedViewMode('lyrics')}
                >
                  {isEn ? 'Lyrics' : '歌詞'}
                </button>
              </div>

              <div className="expanded-topbar-spacer" aria-hidden="true" />
            </div>

            {/* 主舞台：60fps 橫向雙頁軌道（左頁封面、右頁歌詞，左右滑 1:1 真實跟手過場） */}
            <div className="expanded-stage-viewport">
              <div
                className={`expanded-stage-track ${swipeOffsetX !== 0 ? 'is-swiping' : ''}`}
                style={{
                  transform: `translate3d(calc(${expandedViewMode === 'lyrics' ? '-50%' : '0%'} + ${swipeOffsetX}px), 0, 0)`,
                }}
              >
                <div className="expanded-stage-slide expanded-stage-slide--cover">
                  <div className="expanded-cover-wrap">
                    <TrackCover track={currentTrack} size="xl" isPlaying={isPlaying} />
                  </div>
                </div>
                <div className="expanded-stage-slide expanded-stage-slide--lyrics">
                  {showExpandedLyrics && onSaveLyrics ? (
                    <SyncedLyricsView
                      track={currentTrack}
                      currentTime={currentTime}
                      active={isMobileExpanded}
                      onSeekTo={onSeekTo}
                      onSaveLyrics={onSaveLyrics}
                      variant="player"
                      className="expanded-lyrics expanded-lyrics-stage"
                    />
                  ) : (
                    <div className="expanded-no-lyrics expanded-no-lyrics-stage">
                      <span>{isEn ? 'No Lyrics' : '暫無歌詞'}</span>
                      <div className="expanded-no-lyrics-actions">
                        {onOpenLyrics && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenLyrics}>
                            {isEn ? 'Import .lrc' : '匯入 .lrc'}
                          </button>
                        )}
                        {onImportLyricsPack && (
                          <LyricsPackImportButton
                            onImport={onImportLyricsPack}
                            className="btn btn-secondary btn-sm file-label-btn"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="expanded-meta-row">
              <div className="expanded-meta-text">
                <h2 className="expanded-title">
                  <MarqueeText text={currentTrack.title} mode="always" />
                </h2>
                <p className="expanded-artist">
                  {currentTrack.artist} ·{' '}
                  <span
                    className={`lang-badge ${LANGUAGE_BADGE_COLORS[currentTrack.language]}`}
                  >
                    {langLabel(currentTrack.language)}
                  </span>
                </p>
              </div>
              <div className="expanded-meta-actions">
                {onAddToPlaylist && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onAddToPlaylist(currentTrack)}
                    aria-label="將目前播放歌曲加入歌單"
                    title="新增至歌單"
                  >
                    <ListPlus size={22} />
                  </button>
                )}
                {onToggleFavorite && (
                  <button
                    type="button"
                    className={`icon-btn fav-btn ${currentTrack.isFavorite ? 'is-active' : ''}`}
                    onClick={() => onToggleFavorite(currentTrack)}
                    aria-label={currentTrack.isFavorite ? '取消最愛' : '加入最愛'}
                  >
                    <Heart size={22} fill={currentTrack.isFavorite ? 'currentColor' : 'none'} />
                  </button>
                )}
              </div>
            </div>

            <div className="expanded-timeline">
              <input
                type="range"
                className="range-slider progress-slider"
                min={0}
                max={effectiveDuration || 100}
                step={0.2}
                value={Math.min(currentTime, effectiveDuration || 100)}
                onChange={(e) => onSeekTo(Number(e.target.value))}
                style={{ '--progress': `${progressPercent}%` } as React.CSSProperties}
                aria-label="播放進度條"
              />
              <div className="expanded-time-row">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(effectiveDuration)}</span>
              </div>
            </div>

            <div className="expanded-controls-main">
              <button
                type="button"
                className={`icon-btn ${isShuffle ? 'is-highlighted' : ''}`}
                onClick={onToggleShuffle}
                aria-label="切換隨機播放"
              >
                <Shuffle size={20} />
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={onPrev}
                aria-label="上一首"
              >
                <SkipBack size={24} />
              </button>

              <button
                type="button"
                className="icon-btn seek-step-btn seek-step-btn--lg"
                onClick={() => onSeekBy(-10)}
                aria-label="快退 10 秒"
              >
                <RotateCcw size={22} />
                <span className="seek-step-label">10</span>
              </button>

              <button
                type="button"
                className="play-hero-btn play-hero-btn--lg"
                onClick={onTogglePlayPause}
                aria-label={isPlaying ? '暫停' : '播放'}
              >
                {isPlaying ? <Pause size={28} /> : <Play size={28} className="play-offset" />}
              </button>

              <button
                type="button"
                className="icon-btn seek-step-btn seek-step-btn--lg"
                onClick={() => onSeekBy(10)}
                aria-label="快進 10 秒"
              >
                <RotateCw size={22} />
                <span className="seek-step-label">10</span>
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={onNext}
                aria-label="下一首"
              >
                <SkipForward size={24} />
              </button>

              <button
                type="button"
                className={`icon-btn ${repeatMode !== 'off' ? 'is-highlighted' : ''}`}
                onClick={onCycleRepeat}
                aria-label={REPEAT_LABELS[repeatMode]}
              >
                {repeatMode === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
              </button>
            </div>

            <div className="expanded-volume-row">
              <button
                type="button"
                className="icon-btn"
                onClick={onToggleMute}
                aria-label="靜音切換"
              >
                {isMuted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
              <input
                type="range"
                className="range-slider volume-slider"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                style={
                  { '--progress': `${(isMuted ? 0 : volume) * 100}%` } as React.CSSProperties
                }
                aria-label="音量大小"
              />
            </div>

            {/* 最底下：三個均分功能方塊（動態歌詞／音效定時／待播佇列） */}
            <div className="expanded-tools-row expanded-tools-tiles">
              <button
                type="button"
                className="expanded-tool-tile"
                onClick={onOpenLyrics}
              >
                <FileText size={16} />
                <span>{isEn ? 'Synced Lyrics' : '動態歌詞'}</span>
              </button>
              <button
                type="button"
                className={`expanded-tool-tile ${hasActiveAudioFx ? 'is-active' : ''}`}
                onClick={onOpenEqualizer}
              >
                <Sliders size={16} />
                <span>
                  {sleepTimerMode === 'countdown'
                    ? isEn
                      ? `Timer ${formatDuration(sleepRemainingSec)}`
                      : `定時 ${formatDuration(sleepRemainingSec)}`
                    : playbackRate !== 1.0
                      ? isEn
                        ? `EQ (${playbackRate}x)`
                        : `音效 (${playbackRate}x)`
                      : isEn
                        ? 'EQ / Timer'
                        : '音效／定時'}
                </span>
              </button>
              <button
                type="button"
                className="expanded-tool-tile"
                onClick={onOpenQueue}
              >
                <ListOrdered size={16} />
                <span>{isEn ? 'Up Next' : '待播佇列'}</span>
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </>
  );
};
