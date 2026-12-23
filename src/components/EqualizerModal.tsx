import React, { useEffect, useState } from 'react';
import { Gauge, Moon, RotateCcw, Sliders, X } from 'lucide-react';
import { AbLoopState, SleepTimerMode } from '../hooks/useAudioPlayer';
import { EQ_LABELS, EQ_PRESETS, EqPresetId, EqSettings } from '../utils/equalizer';
import { formatDuration } from '../utils/formatters';
import { AudioVisualizer } from './AudioVisualizer';
import { ModalDialog } from './ModalDialog';
import { useI18n } from '../utils/i18n';

interface EqualizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPlaying: boolean;
  hasCurrentTrack: boolean;
  eqSettings: EqSettings;
  playbackRate: number;
  abLoop: AbLoopState;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number;
  onSetEqEnabled: (enabled: boolean) => void;
  onSelectEqPreset: (preset: Exclude<EqPresetId, 'custom'>) => void;
  onSetEqBandGain: (index: number, db: number) => void;
  onSetPlaybackRate: (rate: number) => void;
  onToggleAbLoopStep: () => void;
  onClearAbLoop: () => void;
  onSetSleepTimerMinutes: (minutes: number) => void;
  onSetSleepTimerEndOfTrack: () => void;
  onCancelSleepTimer: () => void;
  ensureAudioGraphAttached: () => AnalyserNode | null;
}

const SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15, 1.25, 1.5, 2.0];
const SLEEP_PRESETS = [15, 30, 45, 60];

export const EqualizerModal: React.FC<EqualizerModalProps> = ({
  isOpen,
  onClose,
  isPlaying,
  hasCurrentTrack,
  eqSettings,
  playbackRate,
  abLoop,
  sleepTimerMode,
  sleepRemainingSec,
  onSetEqEnabled,
  onSelectEqPreset,
  onSetEqBandGain,
  onSetPlaybackRate,
  onToggleAbLoopStep,
  onClearAbLoop,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onCancelSleepTimer,
  ensureAudioGraphAttached,
}) => {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  // v2.21.2：僅在使用者真的開啟 EQ 時才綁定 Web Audio AudioContext，避免開睡眠定時器或倍速時就永久接管 <audio>（大幅降低手機背景斷播風險）
  useEffect(() => {
    if (isOpen && hasCurrentTrack && eqSettings.enabled) {
      setAnalyser(ensureAudioGraphAttached());
    }
  }, [isOpen, hasCurrentTrack, eqSettings.enabled, ensureAudioGraphAttached]);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={t('音效等化器與進階播放工具')}
      maxWidth="36rem"
    >
      <div className="form-stack">
        {/* 1. 即時頻譜視覺化 */}
        {analyser && (
          <div className="visualizer-card">
            <AudioVisualizer analyser={analyser} isPlaying={isPlaying} height={58} />
          </div>
        )}

        {/* 2. 10 段圖形等化器 (Samsung Music / WMP 風格) */}
        <div className="tool-section-card">
          <div className="tool-section-header">
            <div className="tool-section-title">
              <Sliders size={16} className="accent-icon" />
              <span>{t('10 段圖形等化器（內建防爆音限幅）')}</span>
            </div>
            <label className="toggle-switch-label">
              <input
                type="checkbox"
                checked={eqSettings.enabled}
                onChange={(e) => onSetEqEnabled(e.target.checked)}
              />
              <span>{eqSettings.enabled ? t('已開啟') : t('已關閉')}</span>
            </label>
          </div>

          <div className="preset-chip-row">
            {EQ_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pill-chip ${
                  eqSettings.enabled && eqSettings.preset === p.id ? 'is-active' : ''
                }`}
                onClick={() => onSelectEqPreset(p.id)}
              >
                {t(p.name)}
              </button>
            ))}
          </div>

          <div className={`eq-bands-grid ${!eqSettings.enabled ? 'is-dimmed' : ''}`}>
            {EQ_LABELS.map((label, idx) => {
              const val = eqSettings.gains[idx] ?? 0;
              return (
                <div key={label} className="eq-band-col">
                  <span className="eq-db-val">
                    {val > 0 ? `+${val.toFixed(0)}` : val.toFixed(0)}
                  </span>
                  <div className="eq-slider-wrap">
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      onChange={(e) => onSetEqBandGain(idx, Number(e.target.value))}
                      className="eq-vertical-slider"
                      aria-label={`${label} Hz 增益`}
                    />
                  </div>
                  <span className="eq-freq-label">{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. 播放速度 (0.75x ~ 2.0x) 與 A-B 段落循環 */}
        <div className="tool-section-card">
          <div className="tool-section-header">
            <div className="tool-section-title">
              <Gauge size={16} className="accent-icon" />
              <span>
                {isEn ? 'Playback Speed: ' : '播放速度：'}
                {playbackRate.toFixed(2).replace(/\.00$/, '')}x
              </span>
            </div>
            {playbackRate !== 1.0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onSetPlaybackRate(1.0)}
              >
                <RotateCcw size={13} />
                {isEn ? 'Reset 1x' : '重設 1x'}
              </button>
            )}
          </div>
          <div className="preset-chip-row">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                className={`pill-chip ${playbackRate === rate ? 'is-active' : ''}`}
                onClick={() => onSetPlaybackRate(rate)}
              >
                {rate}x
              </button>
            ))}
          </div>

          <div className="ab-loop-row">
            <span className="ab-loop-label">{isEn ? 'A-B Section Loop:' : 'A-B 副歌區間循環：'}</span>
            <button
              type="button"
              className={`btn btn-sm ${
                abLoop.a !== null ? 'btn-primary' : 'btn-secondary'
              }`}
              disabled={!hasCurrentTrack}
              onClick={onToggleAbLoopStep}
            >
              {abLoop.a === null
                ? isEn
                  ? 'Set Point A'
                  : '設定起點 A'
                : abLoop.b === null
                  ? isEn
                    ? `A (${formatDuration(abLoop.a)}) · Tap to set B`
                    : `已設 A (${formatDuration(abLoop.a)}) · 點此設終點 B`
                  : isEn
                    ? `Loop: ${formatDuration(abLoop.a)} → ${formatDuration(abLoop.b)}`
                    : `循環中：${formatDuration(abLoop.a)} → ${formatDuration(abLoop.b)}`}
            </button>
            {abLoop.a !== null && (
              <button
                type="button"
                className="icon-btn icon-btn--sm"
                onClick={onClearAbLoop}
                aria-label={isEn ? 'Clear A-B loop' : '清除 A-B 循環'}
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {/* 4. 睡眠定時器 (Samsung Music 睡前聽歌神器) */}
        <div className="tool-section-card">
          <div className="tool-section-header">
            <div className="tool-section-title">
              <Moon size={16} className="accent-icon" />
              <span>
                {isEn ? 'Sleep Timer' : '睡眠定時關閉'}
                {sleepTimerMode === 'countdown' &&
                  (isEn
                    ? ` (${formatDuration(sleepRemainingSec)} left)`
                    : `（剩餘 ${formatDuration(sleepRemainingSec)}）`)}
                {sleepTimerMode === 'end_of_track' &&
                  (isEn ? ' (Stop after current song)' : '（播完目前這首後停止）')}
              </span>
            </div>
            {sleepTimerMode !== 'off' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onCancelSleepTimer}
              >
                {t('取消定時')}
              </button>
            )}
          </div>

          <div className="preset-chip-row">
            {SLEEP_PRESETS.map((mins) => (
              <button
                key={mins}
                type="button"
                className="pill-chip"
                onClick={() => onSetSleepTimerMinutes(mins)}
              >
                {isEn ? `${mins} min` : `${mins} 分鐘`}
              </button>
            ))}
            <button
              type="button"
              className={`pill-chip ${sleepTimerMode === 'end_of_track' ? 'is-active' : ''}`}
              onClick={onSetSleepTimerEndOfTrack}
            >
              {isEn ? 'End of Track' : '播完這首停止'}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
};
