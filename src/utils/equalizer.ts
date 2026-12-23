export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_LABELS = ['32', '64', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'] as const;

export type EqPresetId =
  | 'flat'
  | 'bass'
  | 'vocal'
  | 'pop'
  | 'rock'
  | 'chill'
  | 'night'
  | 'custom';

export interface EqPreset {
  id: Exclude<EqPresetId, 'custom'>;
  name: string;
  gains: number[]; // 長度 10，單位 dB (-12 ~ +12)
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: '平直原音', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: '重低音強化 (DJ/Phonk)', gains: [7, 6, 4.5, 2, 0, 0, 1, 2, 2.5, 2] },
  { id: 'vocal', name: '人聲清晰', gains: [-2, -1, 0, 2, 4.5, 5, 3.5, 1.5, 0, -1] },
  { id: 'pop', name: '流行 (Pop)', gains: [-1, 1.5, 3.5, 4, 2, 0, -1, 1, 2.5, 3] },
  { id: 'rock', name: '搖滾 (Rock)', gains: [4.5, 3.5, 1.5, -1, -1.5, 1, 3, 4.5, 5, 4] },
  { id: 'chill', name: '爵士／放鬆', gains: [3, 2, 1, 2, -1, -1, 0, 1.5, 2.5, 3] },
  { id: 'night', name: '深夜護耳', gains: [-3, -2, 0, 1.5, 2.5, 2, 0.5, -1.5, -3, -4] },
];

export interface EqSettings {
  enabled: boolean;
  preset: EqPresetId;
  gains: number[];
}

const STORAGE_KEY = 'musebox_eq_settings_v1';

export function loadSavedEqSettings(): EqSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EqSettings>;
      if (Array.isArray(parsed.gains) && parsed.gains.length === 10) {
        return {
          enabled: Boolean(parsed.enabled),
          preset: parsed.preset || 'flat',
          gains: parsed.gains.map((n) => Math.max(-12, Math.min(12, Number(n) || 0))),
        };
      }
    }
  } catch {
    // ignore
  }
  return {
    enabled: false,
    preset: 'flat',
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function saveEqSettings(settings: EqSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

/**
 * 10 段 Web Audio API 等化器與即時頻譜分析引擎（參考 Samsung Music 與 Windows Media Player）
 * - 採延遲初始化（使用者開啟 EQ 或頻譜時才建立 AudioContext，不影響一般省電播放）
 * - 內建防破音限幅器 (DynamicsCompressorNode)，重低音開滿也不會爆音失真！
 */
export class AudioEqualizerEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private attachedAudio: HTMLAudioElement | null = null;

  public ensureAttached(audio: HTMLAudioElement, settings: EqSettings): boolean {
    if (this.attachedAudio === audio && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.applySettings(settings);
      return true;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);

      const filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.frequency.value = freq;
        if (idx === 0) {
          filter.type = 'lowshelf';
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        filter.gain.value = settings.enabled ? settings.gains[idx] || 0 : 0;
        return filter;
      });

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -6;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;

      let prev: AudioNode = source;
      for (const f of filters) {
        prev.connect(f);
        prev = f;
      }
      prev.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = source;
      this.filters = filters;
      this.compressor = compressor;
      this.analyser = analyser;
      this.attachedAudio = audio;
      ctx.onstatechange = () => {
        const st = ctx.state as string;
        if ((st === 'suspended' || st === 'interrupted') && this.attachedAudio && !this.attachedAudio.paused) {
          void ctx.resume().catch(() => {});
        }
      };
      return true;
    } catch {
      return false;
    }
  }

  public applySettings(settings: EqSettings): void {
    if (!this.ctx || this.filters.length === 0) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < this.filters.length; i++) {
      const targetGain = settings.enabled ? settings.gains[i] || 0 : 0;
      this.filters[i].gain.setTargetAtTime(targetGain, now, 0.02);
    }
  }

  public resumeIfNeeded(): void {
    if (!this.ctx) return;
    const st = this.ctx.state as string;
    if (st === 'suspended' || st === 'interrupted') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public dispose(): void {
    try {
      this.sourceNode?.disconnect();
      this.compressor?.disconnect();
      this.analyser?.disconnect();
      for (const f of this.filters) f.disconnect();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.sourceNode = null;
    this.filters = [];
    this.compressor = null;
    this.analyser = null;
    this.attachedAudio = null;
  }
}
