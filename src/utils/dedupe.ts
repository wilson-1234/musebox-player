/**
 * 三層智慧防重複指紋引擎：
 * 1. exactNameKey：忽略子資料夾路徑與大小寫的純檔名指紋（防止跨「批次選檔 / 綁定資料夾 / ZIP」重複匯入同一檔）
 * 2. smartSongKey：去除 yt1s.com 等下載前綴、_128k/_320k 音質尾綴與瀏覽器重複下載的 " (1)"、" (2)" 編號，
 *    但：
 *    - 絕不合併 videoplayback (1) ~ (31)、audio (1) 等通用無歌名串流檔（每首實為不同歌）
 *    - 絕不誤刪 (2016) 等四位數年份
 *    - 完整保留 Remix / Slowed / Live / DJ版 / 伴奏 等不同版本字樣，不誤殺混音版！
 */

const GENERIC_PLACEHOLDER_BASENAME =
  /^(?:videoplayback|audio|track|music|song|download|recording|untitled|file|output|stream)(?:\s*[\(\[\-_#（]?\s*\d+[\)\]）]?)?$/i;

const DOWNLOADER_PREFIX =
  /^(?:yt1s\.com|y2mate\.com|vd6s\.net|ytmp3\.cc|savefrom\.net|loader\.to|snapinsta\.app|ssstik\.io)\s*[-_]?\s*/i;

export function hasDuplicateCopySuffix(fileName: string): boolean {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '').trim();
  if (GENERIC_PLACEHOLDER_BASENAME.test(withoutExt)) return false;
  return /(?:\s+|_)[\(\（](?:[1-9]|[12]\d)[\)\）]$/.test(withoutExt);
}

export function getExactFileNameKey(fileName: string): string {
  return `exact:${fileName.trim().toLowerCase()}`;
}

export function getSmartSongDedupeKey(fileName: string): string | null {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '').trim();
  if (!withoutExt) return null;

  // 通用串流預設檔名（如 videoplayback (1).m4a ~ videoplayback (31).m4a）實為不同歌曲，僅做精確檔名比對
  if (GENERIC_PLACEHOLDER_BASENAME.test(withoutExt)) {
    return null;
  }

  let normalized = withoutExt
    // 1. 移除結尾瀏覽器重複下載序號，如 " (1)", " (2)"（限制 1~29 且需前導空白或底線，保護 "(2016)" 等年份）
    .replace(/(?:\s+|_)[\(\（](?:[1-9]|[12]\d)[\)\）]$/g, '')
    // 2. 移除常見下載器網站前綴
    .replace(DOWNLOADER_PREFIX, '')
    // 3. 移除尾端音質標記 (_128k, _320k)
    .replace(/_(?:64|96|128|160|192|256|320)k$/gi, '')
    // 4. 移除不影響版本的常見 MV/歌詞平台標記（保留 Remix / Slowed / Live / Acoustic / DJ 等版本詞！）
    .replace(
      /\s*[\(\[（【](?:youtube|official\s*(?:music\s*)?(?:video|audio|mv|lyric\s*video)|mv|hd|hq|4k|lyrics?|動態歌詞\s*lyrics?|動態歌詞|歌詞版|歌词版|高音質|pinyin\s*lyrics?|audio|\d{3,4}p|\d{2,3}kbps)[\)\]）】]\s*/gi,
      ' '
    )
    .toLowerCase()
    // 統一標點與多重空白
    .replace(/[\s\-–—－_·•.,，。!！?？'’"“”]+/g, ' ')
    .trim();

  if (normalized.length < 2 || GENERIC_PLACEHOLDER_BASENAME.test(normalized)) {
    return null;
  }

  return `smart:${normalized}`;
}

export function getAllDedupeKeysForFileName(fileName: string): string[] {
  const keys = [getExactFileNameKey(fileName)];
  const smart = getSmartSongDedupeKey(fileName);
  if (smart) keys.push(smart);
  return keys;
}
