import { SongLanguage } from '../types/music';
import { refineChineseDialect } from './songTags';

const DOWNLOADER_PREFIX_PATTERN =
  /^(?:yt1s\.com|y2mate\.com|ytmp3\.cc|savefrom\.net|loader\.to|snapinsta\.app|ssstik\.io)\s*[-_]\s*/i;

const NOISE_SUFFIX_PATTERNS = [
  /_(?:64|96|128|160|192|256|320)k$/gi,
  /\s+[\(\（](?:[1-9]|[12]\d)[\)\）]$/g,
  /\s*[\(\[（【](?:youtube|official\s*(?:music\s*)?(?:video|audio|mv|lyric\s*video)|mv|hd|hq|4k|lyrics?|動態歌詞\s*lyrics?|動態歌詞|歌詞版|歌词版|完整版|高音質|無劇情版|pinyin\s*lyrics?|audio|\d{3,4}p|\d{2,3}kbps)[\)\]）】]\s*/gi,
];

const INSTRUMENTAL_PATTERNS =
  /\b(?:instrumental|inst\.?|off\s*vocal|karaoke|bgm|ost\s*bgm|piano\s*ver\.?|acoustic\s*inst|type\s*beat|postrock\.instrumental)\b|(?:純音樂|伴奏|無人聲|演奏版|配樂|卡拉OK)/i;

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
 * 清理檔名並從「歌手 - 歌名」、「歌手- 歌名」或「【歌手】歌名」等常見命名格式智慧拆解創作者與曲名
 */
export function extractSmartArtistAndTitle(
  fileName: string,
  tagTitle?: string,
  tagArtist?: string
): { title: string; artist: string } {
  const rawBase = fileName.replace(/\.[^/.]+$/, '').trim();
  let cleanedBase = rawBase
    .replace(DOWNLOADER_PREFIX_PATTERN, '')
    .replace(/^\d{1,3}\s*[\.\-_]\s*/, '')
    .trim();

  for (const regex of NOISE_SUFFIX_PATTERNS) {
    cleanedBase = cleanedBase.replace(regex, ' ').trim();
  }
  cleanedBase = cleanedBase.replace(/\s{2,}/g, ' ').trim();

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

  // 支援 "創作者 - 歌名"、"創作者 – 歌名" 以及 "Abba- Gimme..." (破折號後有空白)
  const dashParts = cleanedBase.split(/\s+[-–—－]\s+|(?<=\S)[-–—－]\s+/);
  if (dashParts.length >= 2) {
    const candidateArtist = dashParts[0].trim();
    const candidateTitle = dashParts.slice(1).join(' - ').trim();
    if (candidateArtist && candidateTitle) {
      return {
        artist: validTagArtist || candidateArtist,
        title: validTagTitle || candidateTitle,
      };
    }
  }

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

  const metaCheckText = `${title} ${album} ${genre}`;
  if (INSTRUMENTAL_PATTERNS.test(metaCheckText)) {
    return 'instrumental';
  }

  const normLang = tagLanguage.trim().toLowerCase();
  if (/^(?:zh|zho|chi|cmn|yue|nan|chinese|mandarin)/.test(normLang)) return 'zh';
  if (/^(?:ja|jpn|japanese)/.test(normLang)) return 'ja';
  if (/^(?:ko|kor|korean)/.test(normLang)) return 'ko';
  if (/^(?:en|eng|english)/.test(normLang)) return 'en';

  // v1.24：「未知創作者」等預設文字是中文，不能拿來判斷語言（以前會讓英文歌被誤判為華語）
  const cleanArtist = /^(?:未知創作者|未知歌手|未知演出者)$/.test(artist.trim()) ? '' : artist;
  const cleanAlbum = /^(?:單曲 \/ 未分類專輯|單曲 \/ 本機資料夾|本機資料夾)$/.test(album.trim()) ? '' : album;
  const combinedText = `${title} ${cleanArtist} ${cleanAlbum} ${lyrics.slice(0, 300)}`;

  // 韓文諺文檢測
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(combinedText)) {
    return 'ko';
  }

  // 日文平假名 / 片假名 / 日式漢字迭代符檢測，或知名日語創作者
  if (
    /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\uFF66-\uFF9F々ヶ]/.test(combinedText) ||
    KNOWN_JP_ARTISTS.has(cleanArtist.trim().toLowerCase())
  ) {
    return 'ja';
  }

  // 漢字檢測 (繁體與簡體漢字) -> 歸類為華語
  if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(combinedText)) {
    return refineChineseDialect(lyrics, `${title} ${artist} ${album}`) || 'zh';
  }

  // 其他非英語語系字元檢測 (西里爾字母、泰文、阿拉伯文、越南文聲調等)
  if (/[\u0400-\u04FF\u0E00-\u0E7F\u0600-\u06FF\u1EA0-\u1EF9]/.test(combinedText)) {
    return 'other';
  }

  if (/[A-Za-z]/.test(combinedText)) {
    return 'en';
  }

  return 'other';
}

export function splitCreators(artistField: string): string[] {
  if (!artistField || !artistField.trim()) return ['未知創作者'];
  const parts = artistField
    .split(/\s*(?:,|、|／|\/|&|\bfeat\.?|\bft\.?|\swith\s|×|\sx\s)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : [artistField.trim()];
}
