import { parseBlob } from 'music-metadata';
import { Track } from '../types/music';
import { detectSmartLanguage, extractSmartArtistAndTitle } from './classifier';

const AUDIO_EXTENSIONS = /\.(mp3|flac|wav|m4a|aac|ogg|opus|webm|weba|oga|m4b|amr|3gp|mp4|wma)$/i;

export interface FastHandleEntry {
  name: string;
  relativePath: string;
  handle: FileSystemFileHandle;
}

export interface DirectoryScanResult {
  rootDirHandle?: FileSystemDirectoryHandle;
  entries: FastHandleEntry[];
}

export function isSupportedAudioName(name: string, mimeType?: string): boolean {
  if (AUDIO_EXTENSIONS.test(name)) return true;
  if (mimeType && mimeType.startsWith('audio/')) return true;
  return false;
}

export function isSupportedAudioFile(file: Pick<File, 'name' | 'type'>): boolean {
  return isSupportedAudioName(file.name, file.type);
}

export function guessMimeFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'flac':
      return 'audio/flac';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
    case 'm4b':
    case 'mp4':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'ogg':
    case 'oga':
    case 'opus':
      return 'audio/ogg';
    case 'webm':
    case 'weba':
      return 'audio/webm';
    default:
      return 'audio/mpeg';
  }
}

/**
 * 透過前 12 Bytes 檔案魔數（Magic Bytes）偵測真實音訊容器格式：
 * 解決 YouTube 下載工具將 MP4(M4A) 或 WebM 檔硬改副檔名為 .mp3，導致瀏覽器誤用 MP3 解碼器而播到一半中斷或跳歌的問題！
 */
export function sniffAudioMimeFromBytes(bytes: Uint8Array, fallbackMime = ''): string {
  if (bytes.length >= 8) {
    // MP4 / M4A container: bytes[4..7] === 'ftyp'
    if (
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    ) {
      return 'audio/mp4';
    }
  }
  if (bytes.length >= 4) {
    // WebM / Matroska EBML header: 1A 45 DF A3
    if (
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    ) {
      return 'audio/webm';
    }
    // Ogg container: 'OggS'
    if (
      bytes[0] === 0x4f &&
      bytes[1] === 0x67 &&
      bytes[2] === 0x67 &&
      bytes[3] === 0x53
    ) {
      return 'audio/ogg';
    }
    // FLAC: 'fLaC'
    if (
      bytes[0] === 0x66 &&
      bytes[1] === 0x4c &&
      bytes[2] === 0x61 &&
      bytes[3] === 0x43
    ) {
      return 'audio/flac';
    }
    // WAV / RIFF: 'RIFF'
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    ) {
      return 'audio/wav';
    }
  }
  if (bytes.length >= 3) {
    // ID3v2 MP3: 'ID3'
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      return 'audio/mpeg';
    }
  }
  if (bytes.length >= 2) {
    // Raw MPEG audio frame sync: 11111111 111xxxxx
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
      return 'audio/mpeg';
    }
  }
  // 無法辨識時回傳空字串，讓 Chromium 內建容器探測器自行判斷，絕不強塞錯誤 MIME
  return fallbackMime || '';
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);

    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

export function supportsNativeDirectoryPicker(): boolean {
  return (
    typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function supportsNativeFilePicker(): boolean {
  return (
    typeof (window as Window & { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function'
  );
}

/**
 * 直接掃描已取得的資料夾控制代碼（免再彈出系統檔案總管視窗），
 * 僅讀取目錄項目名稱，1,800+ 首歌曲亦可在 1～2 秒內完成。
 */
export async function scanExistingDirectoryHandleFast(
  rootDirHandle: FileSystemDirectoryHandle,
  onScanCount?: (foundCount: number) => void
): Promise<DirectoryScanResult> {
  const entries: FastHandleEntry[] = [];

  const walkDir = async (
    handle: FileSystemDirectoryHandle,
    prefix: string,
    depth = 0
  ) => {
    if (depth > 8) return;
    const iter = (
      handle as unknown as {
        values: () => AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle>;
      }
    ).values();

    for await (const entry of iter) {
      if (entry.name.startsWith('.')) continue;
      if (entry.kind === 'file') {
        if (isSupportedAudioName(entry.name)) {
          const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
          entries.push({
            name: entry.name,
            relativePath: rel,
            handle: entry as FileSystemFileHandle,
          });
          if (entries.length % 40 === 0) {
            onScanCount?.(entries.length);
            await new Promise((r) => window.setTimeout(r, 0));
          }
        }
      } else if (entry.kind === 'directory') {
        // v1.32：「重複」資料夾放的是整理時移出的重複檔，不匯入
        if (isDuplicateFolderName(entry.name)) continue;
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        await walkDir(entry as FileSystemDirectoryHandle, nextPrefix, depth + 1);
      }
    }
  };

  await walkDir(rootDirHandle, '');
  onScanCount?.(entries.length);
  return { rootDirHandle, entries };
}

/**
 * 極速資料夾掃描器（同時適用於 Windows 與新版 Android Chrome）：
 * 掃描時「絕不呼叫 getFile() 或讀取音檔內容」，僅讀取目錄項目名稱，
 * 即使資料夾內有 1,800+ 首歌曲（17GB+）也能在 1～2 秒內完成完整目錄掃描！
 */
export async function scanDirectoryHandlesFast(
  onScanCount?: (foundCount: number) => void
): Promise<DirectoryScanResult | null> {
  const win = window as Window & {
    showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
  };

  if (typeof win.showDirectoryPicker !== 'function') {
    return null;
  }

  const rootDirHandle = await win.showDirectoryPicker({ mode: 'read' });
  return scanExistingDirectoryHandleFast(rootDirHandle, onScanCount);
}

/**
 * 透過 showOpenFilePicker 極速選取多個音檔控制代碼（不讀取音檔本體）
 */
export async function pickAudioHandlesFast(): Promise<FastHandleEntry[] | null> {
  const win = window as Window & {
    showOpenFilePicker?: (options?: unknown) => Promise<FileSystemFileHandle[]>;
  };
  if (typeof win.showOpenFilePicker !== 'function') return null;

  const handles = await win.showOpenFilePicker({
    multiple: true,
    types: [
      {
        description: '音樂與音訊檔案',
        accept: {
          'audio/*': ['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.wma', '.webm'],
        },
      },
    ],
  });

  return handles
    .filter((h) => isSupportedAudioName(h.name))
    .map((h) => ({
      name: h.name,
      relativePath: h.name,
      handle: h,
    }));
}

/**
 * 零 I/O 毫秒級從檔名直接建立 Track 物件（1,800 首歌僅需 ~15ms！）
 */
export function buildTrackFromNameInstant(params: {
  id: string;
  fileName: string;
  albumHint?: string;
  fileSize?: number;
  fileDate?: number;
  fileDateSynced?: boolean;
  mimeType?: string;
}): Track {
  const {
    id,
    fileName,
    albumHint,
    fileSize = 0,
    fileDate = 0,
    fileDateSynced = false,
    mimeType,
  } = params;
  const { title, artist } = extractSmartArtistAndTitle(fileName);
  const album = albumHint || '單曲 / 本機資料夾';
  const language = detectSmartLanguage({ title, artist, album });

  return {
    id,
    title,
    artist,
    album,
    language,
    duration: 0,
    fileName,
    fileSize,
    fileDate,
    fileDateSynced,
    addedAt: Date.now(),
    mimeType: mimeType || guessMimeFromName(fileName),
    playCount: 0,
    isFavorite: false,
    sourceType: 'local',
  };
}

async function compressCoverPictureSafe(
  data: Uint8Array,
  format: string
): Promise<string | undefined> {
  if (!data || data.byteLength === 0 || data.byteLength > 4 * 1024 * 1024) {
    return undefined;
  }
  if (typeof createImageBitmap !== 'function') {
    return undefined;
  }

  const job = async (): Promise<string | undefined> => {
    const blob = new Blob([new Uint8Array(data)], { type: format || 'image/jpeg' });
    const bitmap = await createImageBitmap(blob);
    try {
      const maxDim = 200;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width || maxDim, bitmap.height || maxDim));
      const width = Math.max(1, Math.round((bitmap.width || maxDim) * scale));
      const height = Math.max(1, Math.round((bitmap.height || maxDim) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(bitmap, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.78);
    } finally {
      bitmap.close();
    }
  };

  return withTimeout(job(), 800, undefined);
}

export function buildLocalTrackId(file: Pick<File, 'name' | 'size'>): string {
  return `local_${file.name}_${file.size}`;
}

/** v1.32：整理時移出重複檔的資料夾名稱 */
export const DUPLICATE_FOLDER_NAME = '重複';

export function isDuplicateFolderName(name: string): boolean {
  return name === DUPLICATE_FOLDER_NAME;
}

/** 相對路徑中是否有一層資料夾叫「重複」 */
export function isInDuplicateFolder(relativePath: string): boolean {
  return relativePath.split('/').slice(0, -1).some(isDuplicateFolderName);
}

export function buildHandleTrackId(relativePath: string): string {
  return `handle_${relativePath}`;
}

/**
 * 讀取單一音檔的前 256KB 檔頭補齊 ID3 標籤、秒數與封面（供少量匯入、播放時即時補齊或背景低優先度補齊使用）
 */
export async function parseAudioHeaderEnrichment(
  blob: Blob,
  fileName: string,
  includeCover = true
): Promise<{
  title?: string;
  artist?: string;
  album?: string;
  language?: Track['language'];
  duration?: number;
  coverDataUrl?: string;
  lyrics?: string;
}> {
  const headerSlice = blob.size > 256 * 1024 ? blob.slice(0, 256 * 1024) : blob;
  const metadata = await withTimeout(
    parseBlob(headerSlice, {
      duration: false,
      skipPostHeaders: true,
      skipCovers: !includeCover,
    }),
    900,
    null
  );

  if (!metadata) return {};

  const { title, artist } = extractSmartArtistAndTitle(
    fileName,
    metadata.common.title,
    metadata.common.artist || metadata.common.albumartist
  );
  const album = metadata.common.album?.trim() || undefined;
  const genre = metadata.common.genre?.join(' ') || '';
  const tagLanguage = metadata.common.language || '';
  const lyricsText = metadata.common.lyrics?.length
    ? metadata.common.lyrics
        .map((l) => (typeof l === 'string' ? l : l.text || ''))
        .filter(Boolean)
        .join('\n')
    : undefined;
  const language = detectSmartLanguage({
    title,
    artist,
    album,
    genre,
    tagLanguage,
    lyrics: lyricsText,
  });

  let duration: number | undefined;
  if (metadata.format.duration && Number.isFinite(metadata.format.duration) && metadata.format.duration > 0) {
    duration = metadata.format.duration;
    if (
      blob.size > 256 * 1024 &&
      metadata.format.bitrate &&
      metadata.format.bitrate > 0 &&
      duration < 25
    ) {
      duration = (blob.size * 8) / metadata.format.bitrate;
    }
  } else if (metadata.format.bitrate && metadata.format.bitrate > 0) {
    duration = (blob.size * 8) / metadata.format.bitrate;
  }

  let coverDataUrl: string | undefined;
  if (includeCover && metadata.common.picture?.[0]?.data) {
    const pic = metadata.common.picture[0];
    coverDataUrl = await compressCoverPictureSafe(pic.data, pic.format);
  }

  return {
    title,
    artist,
    album,
    language,
    duration,
    coverDataUrl,
    lyrics: lyricsText,
  };
}

/**
 * 播放時背景自動補抓真實專輯封面 (v1.14)：
 * 從已在記憶體中的音檔 Blob 完整解析內嵌圖片（相容 MP4/M4A 尾端 moov 與 ID3v2 APIC），
 * 壓縮為輕量 DataURL 後回傳，不阻塞音訊播放。
 */
export async function extractCoverFromAudioBlob(blob: Blob): Promise<string | null> {
  try {
    const metadata = await withTimeout(
      parseBlob(blob, {
        duration: false,
        skipCovers: false,
      }),
      2500,
      null
    );
    const pic = metadata?.common.picture?.[0];
    if (!pic?.data) return null;
    const dataUrl = await compressCoverPictureSafe(pic.data, pic.format);
    return dataUrl || null;
  } catch {
    return null;
  }
}
