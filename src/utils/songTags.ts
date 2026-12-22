import { GENRE_ORDER, SongGenre, SongLanguage, Track } from '../types/music';
import { extractTagFeatures, lyricSnippetForModel, predictWithModel, TagModel } from './tagModel';

/**
 * 歌曲語言／風格標籤
 *
 * 1. 內建 AI 標籤檔 public/echo-tags.json：由 AI（Claude）逐首閱讀「檔名 + 創作者 + 歌詞前幾句」
 *    為整個曲庫標註語言與 1～3 個風格，網頁版與 Android App 都會在啟動時讀取。
 * 2. 標籤檔沒有的新歌：用 detectSmartGenres() 的規則從檔名、歌詞推測。
 * 3. 使用者手動編輯（isLanguageManual / isGenreManual）永遠優先。
 */

interface TagPackEntry {
  /** 語言代碼（AI 標籤檔用的短代碼） */
  l: string;
  /** 風格代碼 */
  g: string[];
  /** 1 = AI 也不確定 */
  u?: number;
}

export interface TagPack {
  version: number;
  generatedAt?: string;
  tracks: Record<string, TagPackEntry>;
}

const PACK_LANG_MAP: Record<string, SongLanguage> = {
  zh: 'zh',
  nan: 'nan',
  yue: 'yue',
  ja: 'ja',
  ko: 'ko',
  en: 'en',
  none: 'instrumental',
  other: 'other',
  unk: 'unknown',
};

const VALID_GENRES = new Set<string>(GENRE_ORDER);

/** 與標籤檔產生腳本一致的檔名正規化：取檔名、去副檔名、NFC、小寫、合併空白 */
export function tagKeyFromFileName(fileName: string): string {
  const base = (fileName || '').split(/[\\/]/).pop() || '';
  return base
    .replace(/\.[^.]+$/, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

let packPromise: Promise<TagPack | null> | null = null;

/** 讀取內建 AI 標籤檔（只讀一次；失敗時回傳 null，App 仍可用規則推測） */
export function loadTagPack(): Promise<TagPack | null> {
  if (!packPromise) {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
    packPromise = fetch(`${base}echo-tags.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => (data && data.tracks ? (data as TagPack) : null))
      .catch(() => null);
  }
  return packPromise;
}

/* ===================== 規則推測（標籤檔沒有的歌） ===================== */

const RULES: { genre: SongGenre; re: RegExp }[] = [
  { genre: 'rec', re: /^(?:標準錄音|标准录音|錄音|录音|record[_ ]|vid_|video_|audio_|sdr_|new recording)|-mc$/i },
  { genre: 'meme', re: /の小曲|哈基米|曼波|洗腦|洗脑|魔性|meme|迷因|抬棺|搞笑|sound effect|音效/i },
  {
    genre: 'game',
    re: /battle ?cats|にゃんこ|貓咪大戰爭|忍者必須死|傳說對決|传说对决|arena of valor|aov|minecraft|pubg|吃雞|吃鸡|部落衝突|英雄聯盟|英雄联盟|王者荣耀|遊戲|游戏|game ?(?:music|bgm|ost)/i,
  },
  {
    genre: 'classical',
    re: /symphony|交響|交响|sonata|concerto|nocturne|mozart|莫札特|莫扎特|beethoven|貝多芬|贝多芬|bach|巴哈|vivaldi|韋瓦第|chopin|蕭邦|萧邦|canon in d|卡農|卡农|拉德斯基|carmen|overture/i,
  },
  { genre: 'phonk', re: /phonk|montagem|\bfunk\b|batid[aã]o|brodyaga|巴西/i },
  { genre: 'slowed', re: /slowed|降調|降调|\b0\.\d{1,2}x?\b|0\.\d倍|reverb|慢速/i },
  { genre: 'dj', re: /\bdj\b|dj版|抖音|douyin|tiktok|越南鼓|咚鼓|空灵鼓|慢搖|慢摇|蹦迪|卡點|卡点/i },
  {
    genre: 'edm',
    re: /\bncs\b|\bedm\b|electro|house|bass ?boost|\btrap\b|dubstep|bootleg|original mix|remix|電音|电音|alan walker|thefatrat|tobu|vicetone/i,
  },
  { genre: 'gufeng', re: /古風|古风|中國風|中国风|國風|国风|戲腔|戏腔|戲曲|戏曲|京劇|京剧/i },
  { genre: 'rap', re: /\brap\b|說唱|说唱|嘻哈|hip ?-?hop|喊麥|喊麦|freestyle|饒舌|饶舌/i },
  { genre: 'rock', re: /\brock\b|搖滾|摇滚|樂團|乐团|metal|punk|電吉他|电吉他/i },
  { genre: 'folk', re: /民謠|民谣|民歌|山歌|\bfolk\b|country road/i },
  { genre: 'oldies', re: /經典老歌|经典老歌|懷舊|怀旧|老歌|鄧麗君|邓丽君|\b19[5-8]\d\b/i },
  {
    genre: 'ost',
    re: /\bost\b|主題曲|主题曲|片尾曲|片頭曲|片头曲|插曲|soundtrack|電影|电影|電視劇|电视剧|動畫|动画|anime|\bop\d*\b/i,
  },
  {
    genre: 'pure',
    re: /純音樂|纯音乐|instrumental|\binst\b|鋼琴版|钢琴版|\bpiano\b|小提琴|大提琴|伴奏|輕音樂|轻音乐|\bbgm\b|lo-?fi|chillhop|無人聲|无人声|演奏|口琴|薩克斯|萨克斯|sax/i,
  },
  {
    genre: 'ballad',
    re: /情歌|抒情|ballad|\bsad\b|傷感|伤感|失戀|失恋/i,
  },
];

/** 歌詞中常見的古風意象字詞，出現 3 個以上視為古風 */
const GUFENG_LYRIC_WORDS =
  /江湖|紅塵|红尘|相思|琵琶|天涯|戲子|戏子|千秋|明月|長安|长安|江南|煙雨|烟雨|春風|春风|酒盞|酒盏|黃昏|黄昏|眉間|眉间|劍|剑|君|妾|朝暮|浮生|山河|歸期|归期|彼岸|離人|离人/g;

/** 依檔名／歌名／歌詞推測風格（最多 3 個） */
export function detectSmartGenres(params: {
  fileName?: string;
  title?: string;
  artist?: string;
  album?: string;
  lyrics?: string;
  language?: SongLanguage;
}): SongGenre[] {
  const { fileName = '', title = '', artist = '', album = '', lyrics = '', language } = params;
  const base = (fileName.split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '');
  const text = `${base} ${title} ${artist} ${album}`;
  const found: SongGenre[] = [];
  for (const rule of RULES) {
    if (rule.re.test(text) && !found.includes(rule.genre)) found.push(rule.genre);
  }

  // 歌詞的古風意象
  if (!found.includes('gufeng') && lyrics) {
    const hits = new Set((lyrics.slice(0, 1500).match(GUFENG_LYRIC_WORDS) || []).map(String));
    if (hits.size >= 3) found.push('gufeng');
  }

  // 「遊戲 BGM」不要同時被當成一般純音樂
  if (found.includes('game') && found.includes('pure')) {
    found.splice(found.indexOf('pure'), 1);
  }
  // 個人錄音不需要其他風格
  if (found.includes('rec')) return ['rec'];

  if (found.length === 0) {
    if (language === 'instrumental') found.push('pure');
    else if (language !== 'unknown') found.push('pop');
  }
  return found.slice(0, 3);
}

/** 依台語／粵語常用字補強語言判斷（只在原本判為華語時使用） */
export function refineChineseDialect(lyrics: string | undefined, text: string): SongLanguage | null {
  const sample = `${text} ${(lyrics || '').slice(0, 1500)}`;
  const nanHits = sample.match(/阮|咱|毋|袂|佮|恁|攏|按怎|欲|佇|遮爾|甘願|甘有|嘛是|媠|歹勢|頭家|查某|囝仔|台語|台语|閩南|闽南/g);
  const yueHits = sample.match(/嘅|咗|唔|喺|佢|冇|嘢|乜|啲|咁|俾|嚟|粵語|粤语|廣東話|广东话/g);
  if (nanHits && nanHits.length >= 3) return 'nan';
  if (yueHits && yueHits.length >= 3) return 'yue';
  return null;
}

/**
 * 將 AI 標籤檔／規則推測套用到歌曲清單（不寫入資料庫，作為顯示層）。
 * 手動設定的語言與風格不會被覆蓋。
 */
export function applySongTags(
  tracks: Track[],
  pack: TagPack | null,
  model: TagModel | null = null
): Track[] {
  return tracks.map((track) => applySongTag(track, pack, model));
}

/** 標籤檔裡沒有的歌曲數（決定要不要載入貝氏分類器） */
export function countUntaggedTracks(tracks: Track[], pack: TagPack | null): number {
  if (!pack) return tracks.length;
  let n = 0;
  for (const t of tracks) if (!pack.tracks[tagKeyFromFileName(t.fileName)]) n++;
  return n;
}

export function applySongTag(
  track: Track,
  pack: TagPack | null,
  model: TagModel | null = null
): Track {
  const entry = pack?.tracks[tagKeyFromFileName(track.fileName)];
  let language = track.language;
  let genres = track.genres;
  let tagSource = track.tagSource;
  let tagUncertain: boolean | undefined;

  if (entry) {
    if (!track.isLanguageManual) {
      const mapped = PACK_LANG_MAP[entry.l];
      if (mapped) language = mapped;
    }
    if (!track.isGenreManual) {
      genres = entry.g.filter((g): g is SongGenre => VALID_GENRES.has(g));
      tagUncertain = entry.u === 1 ? true : undefined;
    }
    tagSource = track.isGenreManual ? 'manual' : 'ai';
  } else if (model) {
    // v1.24：新歌的「語言」交給用 AI 標註訓練出的貝氏分類器（交叉驗證 77%，舊規則 62%）；
    // 「風格」實測仍以關鍵字規則較準，所以維持規則推測。
    const features = extractTagFeatures(
      tagKeyFromFileName(track.fileName),
      lyricSnippetForModel(track.lyrics)
    );
    if (!track.isLanguageManual) language = predictWithModel(model, features).language;
    if (!track.isGenreManual || !genres || genres.length === 0) {
      genres = detectSmartGenres({
        fileName: track.fileName,
        title: track.title,
        artist: track.artist,
        album: track.album,
        lyrics: track.lyrics,
        language,
      });
      tagSource = 'rule';
    } else {
      tagSource = 'manual';
    }
  } else {
    if (!track.isLanguageManual && language === 'zh') {
      language = refineChineseDialect(track.lyrics, `${track.title} ${track.artist}`) || language;
    }
    if (!track.isGenreManual || !genres || genres.length === 0) {
      genres = detectSmartGenres({
        fileName: track.fileName,
        title: track.title,
        artist: track.artist,
        album: track.album,
        lyrics: track.lyrics,
        language,
      });
      tagSource = 'rule';
    } else {
      tagSource = 'manual';
    }
    // 個人錄音沒有「歌曲語言」；遊戲配樂／純音樂且沒有歌詞時視為無人聲
    if (!track.isLanguageManual && genres) {
      if (genres[0] === 'rec') language = 'unknown';
      else if (
        !track.lyrics?.trim() &&
        genres.every((g) => g === 'pure' || g === 'game' || g === 'classical')
      ) {
        language = 'instrumental';
      }
    }
  }

  if (
    language === track.language &&
    genres === track.genres &&
    tagSource === track.tagSource &&
    tagUncertain === track.tagUncertain
  ) {
    return track;
  }
  return { ...track, language, genres, tagSource, tagUncertain };
}

export const TAG_SOURCE_LABELS: Record<NonNullable<Track['tagSource']>, string> = {
  ai: 'AI 標註',
  rule: '自動推測',
  manual: '手動設定',
};
