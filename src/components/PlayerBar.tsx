import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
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
  onOpenLyrics?: () => void;
  /** v1.21：放大播放器內嵌動態歌詞（時間校正會寫回歌詞） */
  onSaveLyrics?: (trackId: string, lyricsText: string, options?: { silent?: boolean }) => Promise<void>;
  onImportLyricsPack?: (file: File) => void;
  onOpenEqualizer?: () => void;
  onOpenQueue?: () => void;
  onSelectArtist?: (artist: string) => void;
}

const REPEAT_LABELS: Record<RepeatMode, string> = {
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
  onOpenLyrics,
  onSaveLyrics,
  onImportLyricsPack,
  onOpenEqualizer,
  onOpenQueue,
  onSelectArtist,
}) => {
  const { locale, t, langLabel } = useI18n();
  const isEn = locale === 'en';
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
  // v1.21：只在放大播放器顯示動態歌詞；迷你播放列維持精簡，方便切歌與暫停
  const lyricsText = currentTrack?.lyrics;
  const hasLyrics = useMemo(() => hasDisplayableLyrics(currentTrack), [lyricsText]); // eslint-disable-line react-hooks/exhaustive-deps
  const showExpandedLyrics = Boolean(currentTrack && onSaveLyrics && hasLyrics);

  const hasActiveAudioFx =
    eqEnabled || playbackRate !== 1.0 || abLoop.a !== null || sleepTimerMode !== 'off';

  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <>
      <footer className="player-bar" aria-label="音樂播放控制列">
        {/* 頂部細進度條（在行動版迷你播放列提供即時視覺回饋） */}
        <div
          className="player-mini-progress"
          style={{ '--progress': `${progressPercent}%` } as React.CSSProperties}
        />

        <div className="player-bar-inner">
          {/* 左側：封面與曲目資訊（行動版點擊可展開全畫面大播放器） */}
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

            <div
              className="player-meta"
              onClick={() => {
                if (currentTrack && window.matchMedia('(max-width: 860px)').matches) {
                  setIsMobileExpanded(true);
                }
              }}
            >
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
                  <button
                    type="button"
                    className="player-artist-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectArtist?.(currentTrack.artist);
                    }}
                    title={`查看「${currentTrack.artist}」的所有歌曲`}
                  >
                    {currentTrack.artist}
                  </button>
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
                title="上一首"
              >
                <SkipBack size={19} />
              </button>

              <button
                type="button"
                className="icon-btn seek-step-btn desktop-only"
                onClick={() => onSeekBy(-10)}
                disabled={!currentTrack}
                aria-label="快退 10 秒"
                title="快退 10 秒 (鍵盤 ←)"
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
                title="快進 10 秒 (鍵盤 →)"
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
                title="下一首"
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

          {/* 右側：進階工具（歌詞 / 等化器 / 佇列）與音量控制（桌面版顯示） */}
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

            <button
              type="button"
              className="icon-btn"
              onClick={onOpenLyrics}
              disabled={!currentTrack}
              aria-label="開啟同步動態歌詞"
              title="同步動態歌詞 (快捷鍵 L)"
            >
              <FileText size={17} />
            </button>

            <button
              type="button"
              className={`icon-btn ${hasActiveAudioFx ? 'is-highlighted' : ''}`}
              onClick={onOpenEqualizer}
              aria-label="等化器、倍速與睡眠定時"
              title="10 段等化器 / 倍速 / 睡眠定時 / A-B 循環"
            >
              <Sliders size={17} />
            </button>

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

      {/* Android 手機端全螢幕展開播放面板 */}
      <ModalDialog
        isOpen={isMobileExpanded && Boolean(currentTrack)}
        onClose={() => setIsMobileExpanded(false)}
        title={isEn ? 'Now Playing' : '正在播放'}
        maxWidth={showExpandedLyrics ? '32rem' : '28rem'}
        className={showExpandedLyrics ? 'expanded-player-dialog has-lyrics' : 'expanded-player-dialog'}
      >
        {currentTrack && (
          <div className={`expanded-player ${showExpandedLyrics ? 'has-lyrics' : ''}`}>
            <div className={`expanded-cover-wrap ${showExpandedLyrics ? 'expanded-cover-wrap--landscape-only' : ''}`}>
              <TrackCover track={currentTrack} size="xl" isPlaying={isPlaying} />
            </div>

            <div className="expanded-meta-row">
              {showExpandedLyrics && (
                <TrackCover track={currentTrack} size="lg" isPlaying={isPlaying} />
              )}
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

            {showExpandedLyrics && onSaveLyrics ? (
              <SyncedLyricsView
                track={currentTrack}
                currentTime={currentTime}
                active={isMobileExpanded}
                onSeekTo={onSeekTo}
                onSaveLyrics={onSaveLyrics}
                variant="player"
                className="expanded-lyrics"
              />
            ) : (
              <div className="expanded-no-lyrics">
                <span>{isEn ? 'No Lyrics' : '暫無歌詞'}</span>
                {onOpenLyrics && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenLyrics}>
                    {isEn ? 'Import .lrc' : '匯入 .lrc'}
                  </button>
                )}
                {onImportLyricsPack && (
                  <LyricsPackImportButton
                    onImport={onImportLyricsPack}
                    className="btn btn-ghost btn-sm file-label-btn"
                  />
                )}
              </div>
            )}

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

            <div className="expanded-tools-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenLyrics}
              >
                <FileText size={15} />
                {isEn ? 'Synced Lyrics' : '動態歌詞'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${hasActiveAudioFx ? 'btn-primary' : 'btn-secondary'}`}
                onClick={onOpenEqualizer}
              >
                <Sliders size={15} />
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
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenQueue}
              >
                <ListOrdered size={15} />
                {isEn ? 'Up Next' : '待播佇列'}
              </button>
            </div>

            <button
              type="button"
              className="btn btn-ghost full-width"
              onClick={() => setIsMobileExpanded(false)}
            >
              <ChevronDown size={18} />
              {isEn ? 'Collapse Player' : '收合播放面板'}
            </button>
          </div>
        )}
      </ModalDialog>
    </>
  );
};
