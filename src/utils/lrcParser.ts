export interface LyricLine {
  time: number; // 秒數（已套用 [offset:]）；若為純文字無時間軸歌詞則為 -1
  text: string;
}

export interface ParsedLyrics {
  isSynced: boolean;
  lines: LyricLine[];
  /** LRC 標準 [offset:毫秒]：正值＝歌詞提早出現，負值＝延後 */
  offsetMs: number;
}

const TIME_TAG_REGEX = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
/** 逐字（Enhanced LRC）時間標籤 <00:12.34>，顯示時移除 */
const WORD_TAG_REGEX = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const OFFSET_TAG_REGEX = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/im;
/** 詮釋標籤如 [ti:...] [ar:...] [by:...] [length: 3:25] [offset:...]（不含時間戳） */
const META_TAG_REGEX = /^\[[a-z#]+:[^\]]*\]$/i;

function parseFraction(fracStr: string | undefined): number {
  if (!fracStr) return 0;
  if (fracStr.length === 1) return Number(fracStr) / 10;
  if (fracStr.length === 2) return Number(fracStr) / 100;
  return Number(fracStr) / 1000;
}

/** 讀取歌詞中的 [offset:毫秒]，沒有則為 0 */
export function getLrcOffsetMs(rawText: string | undefined | null): number {
  if (!rawText) return 0;
  const m = OFFSET_TAG_REGEX.exec(rawText);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}

/** v1.21：改寫（或新增／移除）歌詞中的 [offset:毫秒]，供「時間校正」永久保存 */
export function setLrcOffsetMs(rawText: string, offsetMs: number): string {
  const ms = Math.round(offsetMs);
  const stripped = rawText.replace(/^\s*\[offset:\s*[+-]?\d+\s*\]\s*(?:\r?\n|$)/gim, '');
  if (ms === 0) return stripped;
  return `[offset:${ms}]\n${stripped}`;
}

/**
 * 解析標準 .lrc 動態歌詞（支援單行多時間戳如 [00:12.30][01:24.10] 副歌、[offset:]、逐字標籤）與一般純文字歌詞
 */
export function parseLrcLyrics(rawText: string | undefined | null): ParsedLyrics {
  if (!rawText || !rawText.trim()) {
    return { isSynced: false, lines: [], offsetMs: 0 };
  }

  const offsetMs = getLrcOffsetMs(rawText);
  const shiftSec = offsetMs / 1000;
  // LRCLIB 多位歌手以 \0 分隔，順便清掉 BOM
  const rawLines = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\0/g, ', ')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const syncedLines: LyricLine[] = [];
  const plainLines: LyricLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    TIME_TAG_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIME_TAG_REGEX.exec(trimmed)) !== null) {
      const t = Number(match[1]) * 60 + Number(match[2]) + parseFraction(match[3]);
      timestamps.push(Math.max(0, t - shiftSec));
    }

    if (timestamps.length === 0 && META_TAG_REGEX.test(trimmed)) continue;

    const content = trimmed.replace(TIME_TAG_REGEX, '').replace(WORD_TAG_REGEX, '').trim();
    if (timestamps.length > 0) {
      for (const time of timestamps) {
        syncedLines.push({ time, text: content || '♪' });
      }
    } else if (content) {
      plainLines.push({ time: -1, text: content });
    }
  }

  if (syncedLines.length > 0) {
    // 穩定排序：同時間的列保持原本順序
    syncedLines.sort((a, b) => a.time - b.time);
    return { isSynced: true, lines: syncedLines, offsetMs };
  }

  return { isSynced: false, lines: plainLines, offsetMs };
}

/**
 * 使用二分搜尋找出目前播放秒數對應的高亮歌詞列索引；第一句之前回傳 -1
 */
export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  // 提早約 0.1 秒切換，抵銷畫面繪製延遲
  const t = currentTime + 0.1;
  let low = 0;
  let high = lines.length - 1;
  let result = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= t) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}
