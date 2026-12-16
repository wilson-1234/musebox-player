/**
 * 產生輕量真實可播放的合成和弦 WAV 範例音檔，方便在尚未匯入個人 MP3 前立即實測：
 * ±10 秒快進快退、自動換歌、循環/隨機、自訂歌單拖曳排序，以及創作者/語言智慧分類。
 */
function synthesizeMelodyWavBlob(
  durationSec: number,
  chordFreqs: number[],
  tempoBpm: number
): Blob {
  const sampleRate = 16000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // 標準 RIFF WAVE Header (16-bit Mono PCM)
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const beatDuration = 60 / tempoBpm;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatIndex = Math.floor(t / beatDuration);
    const beatPhase = (t % beatDuration) / beatDuration;
    const noteFreq = chordFreqs[beatIndex % chordFreqs.length];
    const rootFreq = chordFreqs[0] * 0.5;

    // 柔和包絡線避免爆音
    const noteEnv = Math.exp(-3.2 * beatPhase) * Math.min(1, beatPhase * 40);
    const globalFade =
      Math.min(1, t / 0.4) * Math.min(1, Math.max(0, (durationSec - t) / 0.8));

    const melody = Math.sin(2 * Math.PI * noteFreq * t) * 0.32 * noteEnv;
    const overtone = Math.sin(2 * Math.PI * noteFreq * 2 * t) * 0.08 * noteEnv;
    const pad = Math.sin(2 * Math.PI * rootFreq * t) * 0.14;

    const sample = Math.max(-0.95, Math.min(0.95, (melody + overtone + pad) * globalFade));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export function createDemoAudioFiles(): File[] {
  const now = Date.now();
  const dayMs = 86400 * 1000;

  const specs = [
    {
      name: '周杰倫 - 晴空微風 (範例曲).wav',
      duration: 24,
      freqs: [261.63, 329.63, 392.0, 523.25],
      bpm: 96,
      lastModified: now - 15 * dayMs,
    },
    {
      name: 'YOASOBI - 夜空のメロディ (範例曲).wav',
      duration: 28,
      freqs: [293.66, 369.99, 440.0, 587.33],
      bpm: 128,
      lastModified: now - 3 * dayMs,
    },
    {
      name: 'NewJeans - 푸른바다 Breeze (範例曲).wav',
      duration: 21,
      freqs: [329.63, 392.0, 493.88, 659.25],
      bpm: 118,
      lastModified: now - 7 * dayMs,
    },
    {
      name: 'Coldplay - Starlight Echoes (範例曲).wav',
      duration: 31,
      freqs: [220.0, 261.63, 329.63, 440.0],
      bpm: 108,
      lastModified: now - 30 * dayMs,
    },
    {
      name: '久石讓 - 夏日午後鋼琴純音樂 (Instrumental).wav',
      duration: 26,
      freqs: [349.23, 440.0, 523.25, 659.25],
      bpm: 82,
      lastModified: now - 1 * dayMs,
    },
  ];

  return specs.map((s) => {
    const blob = synthesizeMelodyWavBlob(s.duration, s.freqs, s.bpm);
    return new File([blob], s.name, {
      type: 'audio/wav',
      lastModified: s.lastModified,
    });
  });
}
