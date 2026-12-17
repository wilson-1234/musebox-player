import { parseBlob } from 'music-metadata';
import { Track } from '../types/music';
import { detectSmartLanguage, extractSmartArtistAndTitle } from './classifier';

const AUDIO_EXTENSIONS = /\.(mp3|flac|wav|m4a|aac|ogg|opus|webm|weba|oga|m4b|amr|3gp)$/i;

export function isSupportedAudioFile(file: File): boolean {
  if (AUDIO_EXTENSIONS.test(file.name)) return true;
  if (file.type && file.type.startsWith('audio/')) return true;
  return false;
}

/**
 * 透過現代 File System Access API 遞迴掃描整個資料夾內的所有音訊檔案（支援 Windows 與新版 Android Chrome）
 */
export async function pickDirectoryAudioFiles(): Promise<File[] | null> {
  const win = window as Window & {
    showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
  };

  if (typeof win.showDirectoryPicker !== 'function') {
    return null;
  }

  const dirHandle = await win.showDirectoryPicker({ mode: 'read' });
  const collected: File[] = [];

  const walkDir = async (handle: FileSystemDirectoryHandle, depth = 0) => {
    if (depth > 6) return;
    const entries = (
      handle as unknown as {
        values: () => AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle>;
      }
    ).values();

    for await (const entry of entries) {
      if (entry.kind === 'file') {
        try {
          const file = await (entry as FileSystemFileHandle).getFile();
          if (isSupportedAudioFile(file)) {
            collected.push(file);
          }
        } catch {
          // 忽略無權限讀取的系統暫存檔
        }
      } else if (entry.kind === 'directory') {
        await walkDir(entry as FileSystemDirectoryHandle, depth + 1);
      }
    }
  };

  await walkDir(dirHandle);
  return collected;
}

/**
 * 將內嵌專輯封面壓縮為輕量 220x220 JPEG DataURL，避免大量高解析封面塞爆本機 IndexedDB
 */
async function compressCoverPicture(
  data: Uint8Array,
  format: string
): Promise<string | undefined> {
  // 超過 6MB 的超大未壓縮封面略過轉檔以保護手機記憶體
  if (data.byteLength > 6 * 1024 * 1024) return undefined;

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
      const maxDim = 220;
      const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
      const width = Math.max(1, Math.round((img.width || maxDim) * scale));
      const height = Math.max(1, Math.round((img.height || maxDim) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.8);
    } finally {
      URL.revokeObjectURL(bitmapUrl);
    }
  } catch {
    return undefined;
  }
}

/**
 * 當標籤中缺少 duration 且為少量匯入時，使用離屏 HTMLAudioElement 讀取真實音訊秒數
 */
function probeAudioDurationFallback(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';

    const cleanup = (dur: number) => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };

    const timer = window.setTimeout(() => cleanup(0), 2200);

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

export function buildLocalTrackId(file: Pick<File, 'name' | 'size' | 'lastModified'>): string {
  return `local_${file.name}_${file.size}_${file.lastModified}`;
}

export async function parseLocalAudioBlob(
  blob: Blob,
  fileMeta: { name: string; size: number; lastModified: number; type: string },
  options?: { fastBulkMode?: boolean }
): Promise<Track> {
  const fastBulkMode = options?.fastBulkMode ?? false;

  let tagTitle: string | undefined;
  let tagArtist: string | undefined;
  let album = '單曲 / 未分類專輯';
  let genre = '';
  let tagLanguage = '';
  let lyrics = '';
  let duration = 0;
  let coverDataUrl: string | undefined;

  try {
    // 大量匯入時設 duration: false 僅掃描檔頭標籤（毫秒級完成，不讀取整首數十 MB 音訊串流）
    const metadata = await parseBlob(blob, {
      duration: !fastBulkMode,
      skipPostHeaders: true,
    });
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
    // 若非標準 ID3 格式或標籤損毀，自動退回檔名解析
  }

  // 僅在少量匯入時啟動 Audio 解碼器補抓無檔頭秒數（避免大量匯入耗盡 Android MediaCodec 實例）
  if ((!duration || duration <= 0) && !fastBulkMode) {
    duration = await probeAudioDurationFallback(blob);
  }

  const { title, artist } = extractSmartArtistAndTitle(fileMeta.name, tagTitle, tagArtist);
  const language = detectSmartLanguage({
    title,
    artist,
    album,
    genre,
    tagLanguage,
    lyrics,
  });

  return {
    id: buildLocalTrackId(fileMeta),
    title,
    artist,
    album,
    language,
    duration,
    fileName: fileMeta.name,
    fileSize: fileMeta.size,
    fileDate: fileMeta.lastModified || Date.now(),
    addedAt: Date.now(),
    mimeType: fileMeta.type || 'audio/mpeg',
    coverDataUrl,
    playCount: 0,
    isFavorite: false,
    sourceType: 'local',
  };
}
