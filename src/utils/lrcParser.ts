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

/** v1.22：顯示用項目——歌詞句（可含同時間戳的翻譯／副行）或前奏／間奏 */
export type LyricDisplayItem =
  | { kind: 'line'; time: number; text: string; sub: string[] }
  | { kind: 'gap'; time: number; end: number; prelude: boolean };

/** 前奏至少多久才顯示三點動畫 */
const PRELUDE_MIN_SEC = 3;
/** 空白歌詞列（間奏標記）至少多長才顯示三點動畫 */
const EMPTY_GAP_MIN_SEC = 3;
/** 兩句之間超過這個秒數，視為中間有間奏 */
const LONG_GAP_SEC = 12;
/** 推定的「上一句唱完」時間（句子開始後幾秒） */
const ASSUMED_LINE_SEC = 6;

/**
 * v1.22：把排序好的時間軸歌詞轉成顯示項目：
 * - 同一時間戳的多行（常見的「原文＋翻譯」）合併成一句，第一行為主、其餘為副行
 * - 空白歌詞列（[mm:ss] 後面沒字）變成間奏；太短的直接略過
 * - 第一句之前 ≥ 3 秒顯示前奏倒數；兩句相隔 > 12 秒時在中間插入間奏
 */
export function buildLyricDisplayItems(lines: LyricLine[]): LyricDisplayItem[] {
  type Group = { time: number; texts: string[] };
  const groups: Group[] = [];
  for (const line of lines) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(line.time - last.time) < 0.05) last.texts.push(line.text);
    else groups.push({ time: line.time, texts: [line.text] });
  }

  const items: LyricDisplayItem[] = [];
  const firstSung = groups.find((g) => g.texts.some((t) => t !== '♪'));
  if (firstSung && firstSung.time >= PRELUDE_MIN_SEC) {
    items.push({ kind: 'gap', time: 0, end: firstSung.time, prelude: true });
  }

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const next = groups[i + 1];
    const sung = g.texts.filter((t) => t !== '♪');
    if (sung.length === 0) {
      // 空白列＝間奏標記；第一句之前的已由前奏處理
      if (!firstSung || g.time < firstSung.time) continue;
      if (next && next.time - g.time >= EMPTY_GAP_MIN_SEC) {
        items.push({ kind: 'gap', time: g.time, end: next.time, prelude: false });
      }
      continue;
    }
    const main = sung[0];
    const sub = sung.slice(1).filter((t, idx, arr) => t !== main && arr.indexOf(t) === idx);
    items.push({ kind: 'line', time: g.time, text: main, sub });

    const nextSung = next && next.texts.some((t) => t !== '♪') ? next : null;
    if (nextSung && nextSung.time - g.time > LONG_GAP_SEC) {
      items.push({ kind: 'gap', time: g.time + ASSUMED_LINE_SEC, end: nextSung.time, prelude: false });
    }
  }
  return items;
}

/** v1.22：二分搜尋顯示項目中目前的位置；第一項之前回傳 -1 */
export function findActiveItemIndex(items: { time: number }[], currentTime: number): number {
  return findActiveLyricIndex(items as LyricLine[], currentTime);
}

/* v1.25：歌曲列表的歌詞種類標記（動態／估算／文字）。
   1,800 首的列表每次渲染都要判斷，只用 regex 檢查並依 id＋長度快取。 */
export type LyricsKind = 'synced' | 'estimated' | 'plain';

const LRC_TIME_TAG_REGEX = /\[\d{1,3}:\d{1,2}/;
const ESTIMATED_TAG_REGEX = /^\[re:echo[^\]]*estimated/im;
const lyricsKindCache = new Map<string, LyricsKind | null>();

export function isEstimatedLyrics(raw: string | undefined | null): boolean {
  return Boolean(raw && ESTIMATED_TAG_REGEX.test(raw));
}

export function getLyricsKind(id: string, raw: string | undefined | null): LyricsKind | null {
  const text = raw ?? '';
  const key = `${id}:${text.length}`;
  const cached = lyricsKindCache.get(key);
  if (cached !== undefined) return cached;
  let kind: LyricsKind | null = null;
  if (text.trim()) {
    if (!LRC_TIME_TAG_REGEX.test(text)) kind = 'plain';
    else kind = isEstimatedLyrics(text) ? 'estimated' : 'synced';
  }
  if (lyricsKindCache.size > 5000) lyricsKindCache.clear();
  lyricsKindCache.set(key, kind);
  return kind;
}
