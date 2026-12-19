import { GENRE_ORDER, SongGenre, SongLanguage } from '../types/music';

/**
 * 輕量貝氏分類器（Naive Bayes），用「AI 標註過的 1,777 首歌」當訓練資料離線訓練，
 * 權重存成 public/echo-tag-model.json。只在曲庫出現「標籤檔沒有的新歌」時才載入，
 * 讓新歌的語言判斷更接近 AI 標註（5-fold 交叉驗證：語言 77%；舊規則 51%，修正「未知創作者」
 * 誤判後的規則 62%）。風格實測仍是關鍵字規則較準（Jaccard 0.56 vs 0.47），所以風格不用模型。
 *
 * 特徵抽取必須與訓練腳本（Python）完全一致。
 */

export interface TagModel {
  version: number;
  langs: string[];
  genres: string[];
  prior: Record<string, number>;
  gprior: Record<string, number>;
  lang: Record<string, Record<string, number>>;
  genre: Record<string, Record<string, number>>;
}

const NOISE =
  /yt1s\.com|y2mate\.com|vd6s\.net|_(64|96|128|160|192|256|320)k|\(youtube\)|official|video|audio|lyrics?|動態歌詞|动态歌词|歌詞|歌词|高音質|pinyin|pīn yīn gē cí|mv|hd|4k/g;
const CJK_RUN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g;

/** name = 正規化後的檔名（tagKeyFromFileName 的結果），lyrics = 歌詞前段文字（去時間標籤） */
export function extractTagFeatures(name: string, lyrics: string): Set<string> {
  const out = new Set<string>();
  const t = name.toLowerCase().replace(NOISE, ' ');
  for (const w of t.match(/[a-z][a-z0-9']+/g) || []) out.add(`w:${w}`);
  for (const seg of t.match(CJK_RUN) || []) {
    const chars = Array.from(seg);
    for (let i = 0; i < chars.length; i++) out.add(`c:${chars[i]}`);
    for (let i = 0; i < chars.length - 1; i++) out.add(`b:${chars[i]}${chars[i + 1]}`);
  }
  const l = Array.from((lyrics || '').toLowerCase()).slice(0, 140).join('');
  for (const w of l.match(/[a-z][a-z']+/g) || []) out.add(`lw:${w}`);
  for (const seg of l.match(CJK_RUN) || []) {
    for (const ch of Array.from(seg)) out.add(`lc:${ch}`);
  }
  const both = name + (lyrics || '');
  if (/[\uac00-\ud7af]/.test(both)) out.add('script:ko');
  if (/[\u3040-\u30ff]/.test(both)) out.add('script:ja');
  if (/[\u3400-\u9fff]/.test(both)) out.add('script:han');
  if (/[\u1ea0-\u1ef9ăơư]/.test(both)) out.add('script:vi');
  if (!lyrics) out.add('nolyrics');
  return out;
}

/** 把 .lrc 歌詞轉成與訓練資料相同格式的前幾句文字 */
export function lyricSnippetForModel(lyrics?: string): string {
  if (!lyrics) return '';
  const lines = lyrics
    .split(/\r?\n/)
    .map((line) => line.replace(/\[[^\]]*\]/g, '').trim())
    .filter((line) => line && !/作词|作曲|编曲|作詞|編曲|:|：/.test(line));
  return lines.slice(0, 6).join(' / ').slice(0, 140);
}

const LANG_MAP: Record<string, SongLanguage> = {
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

const VALID = new Set<string>(GENRE_ORDER);

export function predictWithModel(
  model: TagModel,
  features: Set<string>
): { language: SongLanguage; genres: SongGenre[] } {
  let bestLang = model.langs[0];
  let bestScore = -Infinity;
  for (const L of model.langs) {
    const w = model.lang[L] || {};
    let s = model.prior[L] ?? 0;
    for (const f of features) s += w[f] || 0;
    if (s > bestScore) {
      bestScore = s;
      bestLang = L;
    }
  }
  const scored: { g: string; s: number }[] = [];
  for (const g of model.genres) {
    const w = model.genre[g] || {};
    let s = model.gprior[g] ?? 0;
    for (const f of features) s += w[f] || 0;
    scored.push({ g, s });
  }
  scored.sort((a, b) => b.s - a.s);
  const positive = scored.filter((x) => x.s > 0).slice(0, 3).map((x) => x.g);
  const genres = (positive.length > 0 ? positive : [scored[0].g]).filter((g): g is SongGenre =>
    VALID.has(g)
  );
  return { language: LANG_MAP[bestLang] || 'other', genres };
}

let modelPromise: Promise<TagModel | null> | null = null;

export function loadTagModel(): Promise<TagModel | null> {
  if (!modelPromise) {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
    modelPromise = fetch(`${base}echo-tag-model.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => (data && data.lang && data.genre ? (data as TagModel) : null))
      .catch(() => null);
  }
  return modelPromise;
}
