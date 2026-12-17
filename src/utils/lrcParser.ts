export interface LyricLine {
  time: number; // 秒數；若為純文字無時間軸歌詞則為 -1
  text: string;
}

export interface ParsedLyrics {
  isSynced: boolean;
  lines: LyricLine[];
}

const TIME_TAG_REGEX = /\[(\d{1,3}):(\d{1,2})(?:[\.:](\d{1,3}))?\]/g;

/**
 * 解析標準 .lrc 動態歌詞（支援單行多時間戳如 [00:12.30][01:24.10] 副歌）與一般純文字歌詞
 */
export function parseLrcLyrics(rawText: string | undefined | null): ParsedLyrics {
  if (!rawText || !rawText.trim()) {
    return { isSynced: false, lines: [] };
  }

  const rawLines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const syncedLines: LyricLine[] = [];
  const plainLines: LyricLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 略過常見 LRC 詮釋標籤如 [ti:...] [ar:...] [al:...] [by:...] [offset:...]
    if (/^\[(?:ti|ar|al|by|offset|re|ve):.*\]$/i.test(trimmed)) {
      continue;
    }

    TIME_TAG_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIME_TAG_REGEX.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] || '0';
      const frac =
        fracStr.length === 1
          ? Number(fracStr) / 10
          : fracStr.length === 2
            ? Number(fracStr) / 100
            : Number(fracStr) / 1000;
      timestamps.push(mins * 60 + secs + frac);
    }

    const content = trimmed.replace(TIME_TAG_REGEX, '').trim();
    if (timestamps.length > 0) {
      for (const time of timestamps) {
        syncedLines.push({ time, text: content || '♪' });
      }
    } else if (content) {
      plainLines.push({ time: -1, text: content });
    }
  }

  if (syncedLines.length > 0) {
    syncedLines.sort((a, b) => a.time - b.time);
    return { isSynced: true, lines: syncedLines };
  }

  return { isSynced: false, lines: plainLines };
}

/**
 * 使用二分搜尋快速找出目前播放秒數對應的高亮歌詞列索引
 */
export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;
  let result = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= currentTime + 0.15) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}
