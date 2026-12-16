import { SongLanguage } from '../types/music';

const NOISE_SUFFIX_PATTERNS = [
  /\s*[\(\[【](?:official\s*(?:music\s*)?(?:video|audio|mv|lyric\s*video)|mv|hd|hq|4k|lyrics?|動態歌詞|歌詞版|完整版|高音質|audio|\d{3,4}p|\d{2,3}kbps)[\)\]】]\s*/gi,
];

const INSTRUMENTAL_PATTERNS =
  /\b(?:instrumental|inst\.?|off\s*vocal|karaoke|bgm|ost\s*bgm|piano\s*ver\.?|acoustic\s*inst)\b|(?:純音樂|伴奏|無人聲|演奏版|配樂|卡拉OK)/i;

/** 常見純漢字或羅馬拼音之日語創作者提示詞，輔助無假名歌名時的日語判定 */
const KNOWN_JP_ARTISTS = new Set([
  'yoasobi',
  'lisa',
  'aimer',
  'ado',
  'eve',
  'vaundy',
  'kenshi yonezu',
  '米津玄師',
  'king gnu',
  'radwimps',
  'one ok rock',
  'yorushika',
  'zutomayo',
  'higedan',
  'official髭男dism',
  '藤井風',
  'fujii kaze',
  '優里',
  'yuuri',
  '澤野弘之',
  '久石讓',
  '久石譲',
  '坂本龍一',
  '中島美嘉',
  '宇多田光',
]);

/**
 * 清理檔名並從「歌手 - 歌名」或「【歌手】歌名」等常見命名格式智慧拆解創作者與曲名
 */
export function extractSmartArtistAndTitle(
  fileName: string,
  tagTitle?: string,
  tagArtist?: string
): { title: string; artist: string } {
  // 移除副檔名
  const rawBase = fileName.replace(/\.[^/.]+$/, '').trim();
  // 移除開頭音軌編號 (例如 "01. ", "02 - ", "1_")
  let cleanedBase = rawBase.replace(/^\d{1,3}\s*[\.\-_]\s*/, '').trim();

  for (const regex of NOISE_SUFFIX_PATTERNS) {
    cleanedBase = cleanedBase.replace(regex, ' ').trim();
  }

  const validTagArtist =
    tagArtist &&
    tagArtist.trim() &&
    !/^(?:unknown|unknown artist|未知|未知演出者|未知歌手|various artists?)$/i.test(
      tagArtist.trim()
    )
      ? tagArtist.trim()
      : '';

  const validTagTitle = tagTitle && tagTitle.trim() ? tagTitle.trim() : '';

  if (validTagArtist && validTagTitle) {
    return { title: validTagTitle, artist: validTagArtist };
  }

  // 嘗試從檔名拆解 "創作者 - 歌名" (支援半形與全形破折號)
  const dashParts = cleanedBase.split(/\s+[-–—－]\s+/);
  if (dashParts.length >= 2) {
    const candidateArtist = dashParts[0].trim();
    const candidateTitle = dashParts.slice(1).join(' - ').trim();
    return {
      artist: validTagArtist || candidateArtist || '未知創作者',
      title: validTagTitle || candidateTitle || cleanedBase,
    };
  }

  // 嘗試從 "【創作者】歌名" 拆解
  const bracketMatch = cleanedBase.match(/^【([^】]{1,30})】\s*(.+)$/);
  if (bracketMatch) {
    return {
      artist: validTagArtist || bracketMatch[1].trim(),
      title: validTagTitle || bracketMatch[2].trim(),
    };
  }

  return {
    artist: validTagArtist || '未知創作者',
    title: validTagTitle || cleanedBase || rawBase,
  };
}

/**
 * 結合音檔標籤與歌名／創作者／專輯／歌詞的文字語系特徵，自動分類歌曲語言
 */
export function detectSmartLanguage(params: {
  title: string;
  artist: string;
  album?: string;
  genre?: string;
  tagLanguage?: string;
  lyrics?: string;
}): SongLanguage {
  const { title, artist, album = '', genre = '', tagLanguage = '', lyrics = '' } = params;

  // 1. 優先檢查是否為純音樂 / 伴奏
  const metaCheckText = `${title} ${album} ${genre}`;
  if (INSTRUMENTAL_PATTERNS.test(metaCheckText)) {
    return 'instrumental';
  }

  // 2. 檢查標準音檔語言標籤 (ISO 639)
  const normLang = tagLanguage.trim().toLowerCase();
  if (/^(?:zh|zho|chi|cmn|yue|nan|chinese|mandarin)/.test(normLang)) return 'zh';
  if (/^(?:ja|jpn|japanese)/.test(normLang)) return 'ja';
  if (/^(?:ko|kor|korean)/.test(normLang)) return 'ko';
  if (/^(?:en|eng|english)/.test(normLang)) return 'en';

  const combinedText = `${title} ${artist} ${album} ${lyrics.slice(0, 300)}`;

  // 3. 韓文諺文檢測 (Hangul)
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(combinedText)) {
    return 'ko';
  }

  // 4. 日文平假名 / 片假名 / 日式漢字迭代符檢測，或知名日語創作者比對
  if (
    /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\uFF66-\uFF9F々ヶ]/.test(combinedText) ||
    KNOWN_JP_ARTISTS.has(artist.trim().toLowerCase())
  ) {
    return 'ja';
  }

  // 5. 漢字檢測 (CJK Unified Ideographs) -> 歸類為華語
  if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(combinedText)) {
    return 'zh';
  }

  // 6. 其他非英語語系字元檢測 (西里爾字母、泰文、阿拉伯文、越南文特殊聲調等)
  if (/[\u0400-\u04FF\u0E00-\u0E7F\u0600-\u06FF\u1EA0-\u1EF9]/.test(combinedText)) {
    return 'other';
  }

  // 7. 純拉丁字母 -> 英語
  if (/[A-Za-z]/.test(combinedText)) {
    return 'en';
  }

  return 'other';
}

/**
 * 將多位合唱創作者拆出主要創作者與所有參與創作者（例如 "周杰倫 feat. 阿信" / "A / B"）
 */
export function splitCreators(artistField: string): string[] {
  if (!artistField || !artistField.trim()) return ['未知創作者'];
  const parts = artistField
    .split(/\s*(?:,|、|／|\/|&|\bfeat\.?|\bft\.?|\swith\s|×)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : [artistField.trim()];
}
