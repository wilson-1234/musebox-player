import { parseBlob } from 'music-metadata';
import { Track } from '../types/music';
import { detectSmartLanguage, extractSmartArtistAndTitle } from './classifier';

const AUDIO_EXTENSIONS = /\.(mp3|flac|wav|m4a|aac|ogg|opus|webm|weba|oga|m4b)$/i;

export function isSupportedAudioFile(file: File): boolean {
  if (file.type && file.type.startsWith('audio/')) return true;
  return AUDIO_EXTENSIONS.test(file.name);
}

/**
 * 將內嵌專輯封面壓縮為輕量 240x240 JPEG DataURL，避免大量高解析封面塞爆本機 IndexedDB
 */
async function compressCoverPicture(
  data: Uint8Array,
  format: string
): Promise<string | undefined> {
  try {
    const blob = new Blob([new Uint8Array(data)], { type: format || 'image/jpeg' });
    const bitmapUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = bitmapUrl;
      });
      const maxDim = 240;
      const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
      const width = Math.max(1, Math.round((img.width || maxDim) * scale));
      const height = Math.max(1, Math.round((img.height || maxDim) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(bitmapUrl);
    }
  } catch {
    return undefined;
  }
}

/**
 * 當標籤中缺少 duration 時，使用離屏 HTMLAudioElement 讀取真實音訊秒數
 */
function probeAudioDurationFallback(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';

    const cleanup = (dur: number) => {
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };

    const timer = window.setTimeout(() => cleanup(0), 4500);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      cleanup(audio.duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup(0);
    };

    audio.src = url;
  });
}

export function buildLocalTrackId(file: File): string {
  return `local_${file.name}_${file.size}_${file.lastModified}`;
}

export async function parseLocalAudioFile(file: File): Promise<Track> {
  let tagTitle: string | undefined;
  let tagArtist: string | undefined;
  let album = '單曲 / 未分類專輯';
  let genre = '';
  let tagLanguage = '';
  let lyrics = '';
  let duration = 0;
  let coverDataUrl: string | undefined;

  try {
    const metadata = await parseBlob(file, { duration: true, skipPostHeaders: true });
    tagTitle = metadata.common.title;
    tagArtist = metadata.common.artist || metadata.common.albumartist;
    if (metadata.common.album?.trim()) {
      album = metadata.common.album.trim();
    }
    if (metadata.common.genre?.length) {
      genre = metadata.common.genre.join(' ');
    }
    if (metadata.common.language) {
      tagLanguage = metadata.common.language;
    }
    if (metadata.common.lyrics?.length) {
      lyrics = metadata.common.lyrics
        .map((l) => (typeof l === 'string' ? l : l.text || ''))
        .join('\n');
    }
    if (metadata.format.duration && Number.isFinite(metadata.format.duration)) {
      duration = metadata.format.duration;
    }
    const pic = metadata.common.picture?.[0];
    if (pic?.data) {
      coverDataUrl = await compressCoverPicture(pic.data, pic.format);
    }
  } catch {
    // 若非標準 ID3 格式或標籤損毀，自動退回檔名解析與 Audio 元素長度探測
  }

  if (!duration || duration <= 0) {
    duration = await probeAudioDurationFallback(file);
  }

  const { title, artist } = extractSmartArtistAndTitle(file.name, tagTitle, tagArtist);
  const language = detectSmartLanguage({
    title,
    artist,
    album,
    genre,
    tagLanguage,
    lyrics,
  });

  return {
    id: buildLocalTrackId(file),
    title,
    artist,
    album,
    language,
    duration,
    fileName: file.name,
    fileSize: file.size,
    fileDate: file.lastModified || Date.now(),
    addedAt: Date.now(),
    mimeType: file.type || 'audio/mpeg',
    coverDataUrl,
    playCount: 0,
    isFavorite: false,
    sourceType: 'local',
  };
}
