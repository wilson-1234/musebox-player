import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Bot, FileText, HelpCircle, Music2, PenLine, Wand2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  GENRE_EMOJI,
  GENRE_ORDER,
  LANGUAGE_BADGE_COLORS,
  LANGUAGE_LABELS,
  SongGenre,
  SongLanguage,
  Track,
} from '../types/music';
import { splitCreators } from '../utils/classifier';
import { useI18n } from '../utils/i18n';

/* ===================== 1. 多選批次設定語言／風格 ===================== */

export interface BatchTagPatch {
  /** undefined = 不變更語言 */
  language?: SongLanguage;
  /** undefined = 不變更風格 */
  genres?: SongGenre[];
  /** add = 加到原本的風格；replace = 取代原本的風格 */
  mode: 'add' | 'replace';
}

interface BatchTagModalProps {
  trackCount: number;
  isOpen: boolean;
  onClose: () => void;
  onApply: (patch: BatchTagPatch) => Promise<void>;
}

export const BatchTagModal: React.FC<BatchTagModalProps> = ({
  trackCount,
  isOpen,
  onClose,
  onApply,
}) => {
  const { locale, langLabel, genreLabel } = useI18n();
  const isEn = locale === 'en';
  const [language, setLanguage] = useState<SongLanguage | ''>('');
  const [genres, setGenres] = useState<SongGenre[]>([]);
  const [mode, setMode] = useState<'add' | 'replace'>('add');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLanguage('');
      setGenres([]);
      setMode('add');
      setBusy(false);
    }
  }, [isOpen]);

  const toggle = (g: SongGenre) =>
    setGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));

  const nothingToDo = !language && genres.length === 0;

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={isEn ? `Batch Edit Language / Genre (${trackCount} songs)` : `批次設定語言／風格（${trackCount} 首）`}
    >
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (nothingToDo || busy) return;
          setBusy(true);
          await onApply({
            language: language || undefined,
            genres: genres.length > 0 ? GENRE_ORDER.filter((g) => genres.includes(g)) : undefined,
            mode,
          });
          setBusy(false);
          onClose();
        }}
      >
        <div className="form-field">
          <label htmlFor="batch-lang">{isEn ? 'Language' : '語言'}</label>
          <select
            id="batch-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value as SongLanguage | '')}
          >
            <option value="">{isEn ? '(No change)' : '（不變更）'}</option>
            {(Object.keys(LANGUAGE_LABELS) as SongLanguage[]).map((code) => (
              <option key={code} value={code}>
                {langLabel(code)}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <span className="form-label-text">
            {isEn ? 'Genres (multi-select; leave empty for no change)' : '風格（可複選，不選＝不變更）'}
          </span>
          <div className="genre-chip-picker" role="group" aria-label={isEn ? 'Genre tags' : '風格標籤'}>
            {GENRE_ORDER.map((g) => (
              <button
                key={g}
                type="button"
                className={`genre-chip genre-${g} ${genres.includes(g) ? 'is-selected' : ''}`}
                aria-pressed={genres.includes(g)}
                onClick={() => toggle(g)}
              >
                <span aria-hidden>{GENRE_EMOJI[g]}</span>
                {genreLabel(g)}
              </button>
            ))}
          </div>
          {genres.length > 0 && (
            <div className="batch-mode-row" role="radiogroup" aria-label={isEn ? 'Apply mode' : '套用方式'}>
              <label>
                <input
                  type="radio"
                  name="batch-mode"
                  checked={mode === 'add'}
                  onChange={() => setMode('add')}
                />
                {isEn ? 'Add to existing genres' : '加到原本的風格'}
              </label>
              <label>
                <input
                  type="radio"
                  name="batch-mode"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                />
                {isEn ? 'Replace existing genres' : '取代原本的風格'}
              </label>
            </div>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {isEn ? 'Cancel' : '取消'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={nothingToDo || busy}>
            {busy
              ? isEn
                ? 'Applying...'
                : '套用中…'
              : isEn
                ? `Apply to ${trackCount} songs`
                : `套用到 ${trackCount} 首`}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

/* ===================== 2. 列表上方的語言／風格快速篩選 ===================== */

export interface TagFilter {
  language?: SongLanguage;
  genre?: SongGenre;
}

export function applyTagFilter(tracks: Track[], filter: TagFilter): Track[] {
  if (!filter.language && !filter.genre) return tracks;
  return tracks.filter(
    (t) =>
      (!filter.language || t.language === filter.language) &&
      (!filter.genre || t.genres?.includes(filter.genre))
  );
}

interface TagFilterBarProps {
  tracks: Track[];
  filter: TagFilter;
  onChange: (next: TagFilter) => void;
}

export const TagFilterBar: React.FC<TagFilterBarProps> = ({ tracks, filter, onChange }) => {
  const { locale, langLabel, genreLabel } = useI18n();
  const isEn = locale === 'en';
  // 先依語言篩，再計算各風格數量，讓數字跟點下去的結果一致
  const langScoped = useMemo(
    () => (filter.language ? tracks.filter((t) => t.language === filter.language) : tracks),
    [tracks, filter.language]
  );
  const genreCounts = useMemo(() => {
    const counts = new Map<SongGenre, number>();
    for (const t of langScoped) for (const g of t.genres || []) counts.set(g, (counts.get(g) || 0) + 1);
    return GENRE_ORDER.filter((g) => (counts.get(g) || 0) > 0)
      .map((g) => ({ g, n: counts.get(g) || 0 }))
      .sort((a, b) => b.n - a.n);
  }, [langScoped]);
  const langCounts = useMemo(() => {
    const counts = new Map<SongLanguage, number>();
    for (const t of tracks) counts.set(t.language, (counts.get(t.language) || 0) + 1);
    return (Object.keys(LANGUAGE_LABELS) as SongLanguage[])
      .filter((l) => (counts.get(l) || 0) > 0)
      .map((l) => ({ l, n: counts.get(l) || 0 }));
  }, [tracks]);

  const active = Boolean(filter.language || filter.genre);

  return (
    <div className="tag-filter-bar" aria-label={isEn ? 'Filter by language & genre' : '依語言與風格篩選'}>
      <select
        className="tag-filter-lang"
        aria-label={isEn ? 'Filter language' : '篩選語言'}
        value={filter.language || ''}
        onChange={(e) =>
          onChange({ ...filter, language: (e.target.value as SongLanguage) || undefined })
        }
      >
        <option value="">{isEn ? 'All Languages' : '全部語言'}</option>
        {langCounts.map(({ l, n }) => (
          <option key={l} value={l}>
            {langLabel(l)} ({n})
          </option>
        ))}
      </select>
      <div className="tag-filter-chips" role="group" aria-label={isEn ? 'Filter genre' : '篩選風格'}>
        {genreCounts.map(({ g, n }) => (
          <button
            key={g}
            type="button"
            className={`genre-chip genre-${g} ${filter.genre === g ? 'is-selected' : ''}`}
            aria-pressed={filter.genre === g}
            onClick={() => onChange({ ...filter, genre: filter.genre === g ? undefined : g })}
          >
            <span aria-hidden>{GENRE_EMOJI[g]}</span>
            {genreLabel(g)}
            <span className="tag-filter-count">{n}</span>
          </button>
        ))}
      </div>
      {active && (
        <button type="button" className="btn btn-ghost btn-sm tag-filter-clear" onClick={() => onChange({})}>
          {isEn ? 'Clear Filters' : '清除篩選'}
        </button>
      )}
    </div>
  );
};

/* ===================== 3. 曲庫分析 ===================== */

interface LibraryInsightsProps {
  tracks: Track[];
  onOpenGenre: (genre: SongGenre | 'uncertain') => void;
  onOpenLanguage: (lang: SongLanguage) => void;
}

const BarRow: React.FC<{
  label: React.ReactNode;
  count: number;
  max: number;
  total: number;
  className: string;
  onClick?: () => void;
}> = ({ label, count, max, total, className, onClick }) => (
  <button type="button" className="insight-bar-row" onClick={onClick}>
    <span className="insight-bar-label">{label}</span>
    <span className="insight-bar-track">
      <span
        className={`insight-bar-fill ${className}`}
        style={{ inlineSize: `${Math.max(2, (count / Math.max(1, max)) * 100)}%` }}
      />
    </span>
    <span className="insight-bar-num">
      {count}
      <small>{total > 0 ? ` · ${Math.round((count / total) * 100)}%` : ''}</small>
    </span>
  </button>
);

export const LibraryInsights: React.FC<LibraryInsightsProps> = ({
  tracks,
  onOpenGenre,
  onOpenLanguage,
}) => {
  const { locale, langLabel, genreLabel } = useI18n();
  const isEn = locale === 'en';
  const stats = useMemo(() => {
    const total = tracks.length;
    const lang = new Map<SongLanguage, number>();
    const genre = new Map<SongGenre, number>();
    const artist = new Map<string, number>();
    let lyrics = 0;
    let ai = 0;
    let rule = 0;
    let manual = 0;
    let uncertain = 0;
    let totalSec = 0;
    for (const t of tracks) {
      lang.set(t.language, (lang.get(t.language) || 0) + 1);
      for (const g of t.genres || []) genre.set(g, (genre.get(g) || 0) + 1);
      for (const a of splitCreators(t.artist)) {
        if (a !== '未知創作者') artist.set(a, (artist.get(a) || 0) + 1);
      }
      if (t.lyrics?.trim()) lyrics++;
      if (t.isGenreManual || t.isLanguageManual) manual++;
      else if (t.tagSource === 'ai') ai++;
      else rule++;
      if (t.tagUncertain) uncertain++;
      totalSec += t.duration || 0;
    }
    const langList = (Object.keys(LANGUAGE_LABELS) as SongLanguage[])
      .map((l) => ({ l, n: lang.get(l) || 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
    const genreList = GENRE_ORDER.map((g) => ({ g, n: genre.get(g) || 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
    const artistList = Array.from(artist.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    return { total, langList, genreList, artistList, lyrics, ai, rule, manual, uncertain, totalSec };
  }, [tracks]);

  const hours = Math.floor(stats.totalSec / 3600);
  const mins = Math.round((stats.totalSec % 3600) / 60);
  const langMax = stats.langList[0]?.n || 1;
  const genreMax = stats.genreList[0]?.n || 1;
  const artistMax = stats.artistList[0]?.[1] || 1;

  if (stats.total === 0) {
    return (
      <div className="empty-state empty-state--compact">
        {isEn ? 'Import music to view library insights.' : '匯入音樂後就能看到曲庫分析。'}
      </div>
    );
  }

  return (
    <div className="insights">
      <div className="insight-tiles">
        <div className="insight-tile">
          <Music2 size={18} />
          <strong>{stats.total.toLocaleString()}</strong>
          <span>
            {isEn
              ? `songs${stats.totalSec >= 60 ? ` · ~${hours}h ${mins}m` : ''}`
              : `首歌曲${stats.totalSec >= 60 ? ` · 約 ${hours} 小時 ${mins} 分` : ''}`}
          </span>
        </div>
        <div className="insight-tile">
          <FileText size={18} />
          <strong>{Math.round((stats.lyrics / stats.total) * 100)}%</strong>
          <span>{isEn ? `With Lyrics (${stats.lyrics})` : `有歌詞（${stats.lyrics} 首）`}</span>
        </div>
        <div className="insight-tile">
          <Bot size={18} />
          <strong>{Math.round((stats.ai / stats.total) * 100)}%</strong>
          <span>{isEn ? `AI Tagged (${stats.ai})` : `AI 標註（${stats.ai} 首）`}</span>
        </div>
        <div className="insight-tile">
          <Wand2 size={18} />
          <strong>{stats.rule}</strong>
          <span>{isEn ? 'Rule-Inferred New' : '規則推測的新歌'}</span>
        </div>
        <div className="insight-tile">
          <PenLine size={18} />
          <strong>{stats.manual}</strong>
          <span>{isEn ? 'Manually Edited' : '手動修正'}</span>
        </div>
        <button type="button" className="insight-tile insight-tile--btn" onClick={() => onOpenGenre('uncertain')}>
          <HelpCircle size={18} />
          <strong>{stats.uncertain}</strong>
          <span>{isEn ? 'Needs Review (Click)' : '待確認（點我修正）'}</span>
        </button>
      </div>

      <div className="insight-panels">
        <section className="insight-panel">
          <h3>
            <BarChart3 size={16} /> {isEn ? 'Language Distribution' : '語言分布'}
          </h3>
          {stats.langList.map(({ l, n }) => (
            <BarRow
              key={l}
              label={<span className={`lang-badge ${LANGUAGE_BADGE_COLORS[l]}`}>{langLabel(l)}</span>}
              count={n}
              max={langMax}
              total={stats.total}
              className={LANGUAGE_BADGE_COLORS[l]}
              onClick={() => onOpenLanguage(l)}
            />
          ))}
        </section>

        <section className="insight-panel">
          <h3>
            <BarChart3 size={16} /> {isEn ? 'Genre Distribution' : '風格分布'}{' '}
            <small>{isEn ? '(a song can have multiple genres)' : '（一首歌可屬於多個風格）'}</small>
          </h3>
          {stats.genreList.map(({ g, n }) => (
            <BarRow
              key={g}
              label={
                <span className={`genre-badge genre-${g}`}>
                  <span aria-hidden>{GENRE_EMOJI[g]}</span>
                  {genreLabel(g)}
                </span>
              }
              count={n}
              max={genreMax}
              total={stats.total}
              className={`genre-${g}`}
              onClick={() => onOpenGenre(g)}
            />
          ))}
        </section>

        {stats.artistList.length > 0 && (
          <section className="insight-panel">
            <h3>
              <BarChart3 size={16} /> {isEn ? 'Top Artists' : '最常出現的創作者'}
            </h3>
            {stats.artistList.map(([name, n]) => (
              <BarRow
                key={name}
                label={<span className="insight-artist">{name}</span>}
                count={n}
                max={artistMax}
                total={0}
                className="insight-fill-accent"
              />
            ))}
          </section>
        )}
      </div>
      <p className="insight-footnote">
        {isEn
          ? 'Languages and genres are classified by AI from title, artist, and opening lyrics; newly imported songs use rule-based inference. Your manual edits always take priority.'
          : '語言與風格由 AI 逐首閱讀「檔名＋歌手＋歌詞前幾句」標註，新加入的歌曲用規則自動推測；你在「編輯」或「多選 → 設定風格」修改的結果永遠優先。'}
      </p>
    </div>
  );
};
