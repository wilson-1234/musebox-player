import React, { useMemo } from 'react';
import { Folder, Globe, HelpCircle, Play, User } from 'lucide-react';
import {
  GENRE_EMOJI,
  GENRE_LABELS,
  GENRE_ORDER,
  LANGUAGE_BADGE_COLORS,
  LANGUAGE_LABELS,
  SEASON_EMOJI,
  SEASON_ORDER,
  SongGenre,
  SongLanguage,
  SongSeason,
  Track,
} from '../types/music';
import { splitCreators } from '../utils/classifier';
import { getCoverGradient } from '../utils/formatters';
import { getCurrentSeason } from '../utils/songTags';
import { useI18n } from '../utils/i18n';

interface ArtistGridProps {
  tracks: Track[];
  onSelectArtist: (artist: string) => void;
  onPlayArtistAll: (artist: string, artistTrackIds: string[]) => void;
}

export const ArtistCategoryGrid: React.FC<ArtistGridProps> = ({
  tracks,
  onSelectArtist,
  onPlayArtistAll,
}) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const artistGroups = useMemo(() => {
    const map = new Map<
      string,
      { name: string; tracks: Track[]; totalDuration: number; coverUrl?: string }
    >();

    for (const track of tracks) {
      const creators = splitCreators(track.artist);
      for (const creator of creators) {
        const existing = map.get(creator);
        if (existing) {
          existing.tracks.push(track);
          existing.totalDuration += track.duration;
          if (!existing.coverUrl && track.coverDataUrl) {
            existing.coverUrl = track.coverDataUrl;
          }
        } else {
          map.set(creator, {
            name: creator,
            tracks: [track],
            totalDuration: track.duration,
            coverUrl: track.coverDataUrl,
          });
        }
      }
    }

    const collator = new Intl.Collator(['zh-Hant', 'ja', 'ko', 'en'], { numeric: true });
    return Array.from(map.values()).sort(
      (a, b) => b.tracks.length - a.tracks.length || collator.compare(a.name, b.name)
    );
  }, [tracks]);

  return (
    <div className="category-grid">
      {artistGroups.map((group) => (
        <div
          key={group.name}
          className="category-card"
          onClick={() => onSelectArtist(group.name)}
        >
          <div
            className="category-avatar"
            style={
              !group.coverUrl ? { background: getCoverGradient(group.name) } : undefined
            }
          >
            {group.coverUrl ? (
              <img src={group.coverUrl} alt={group.name} className="category-avatar-img" />
            ) : (
              <User size={24} />
            )}
          </div>
          <div className="category-info">
            <h3 className="category-title" title={group.name}>
              {group.name}
            </h3>
            <p className="category-sub">
              {isEn ? `${group.tracks.length} songs` : `${group.tracks.length} 首歌曲`}
            </p>
          </div>
          <button
            type="button"
            className="category-play-btn"
            aria-label={isEn ? `Play all songs by ${group.name}` : `播放 ${group.name} 的所有歌曲`}
            title={isEn ? 'Play all songs by this artist' : '立即播放此創作者全部歌曲'}
            onClick={(e) => {
              e.stopPropagation();
              onPlayArtistAll(
                group.name,
                group.tracks.map((t) => t.id)
              );
            }}
          >
            <Play size={16} className="play-offset" />
          </button>
        </div>
      ))}
    </div>
  );
};

interface LanguageGridProps {
  tracks: Track[];
  onSelectLanguage: (lang: SongLanguage) => void;
  onPlayLanguageAll: (lang: SongLanguage, trackIds: string[]) => void;
}

const LANGUAGE_ORDER: SongLanguage[] = [
  'zh',
  'nan',
  'yue',
  'en',
  'ja',
  'ko',
  'other',
  'instrumental',
  'unknown',
];

const LANGUAGE_DESCRIPTIONS: Record<SongLanguage, string> = {
  zh: '國語／普通話演唱的華語歌曲',
  nan: '台語（閩南語）歌曲',
  yue: '粵語（廣東話）歌曲',
  ja: '日語歌曲與日系創作者',
  ko: '韓語歌曲與 K-Pop',
  en: '英語歌曲',
  instrumental: '純音樂、BGM、遊戲配樂等沒有人聲的曲目',
  other: '越南語、葡萄牙語、西班牙語、俄語等其他語言',
  unknown: '檔名資訊不足、無法判斷的錄音或影片音訊',
};

const EN_LANGUAGE_DESCRIPTIONS: Record<SongLanguage, string> = {
  zh: 'Mandarin Chinese vocal songs',
  nan: 'Taiwanese (Hokkien) vocal songs',
  yue: 'Cantonese vocal songs',
  ja: 'Japanese songs & J-Pop artists',
  ko: 'Korean songs & K-Pop',
  en: 'English songs',
  instrumental: 'Pure instrumentals, BGM & game soundtracks without vocals',
  other: 'Vietnamese, Portuguese, Spanish, Russian & other languages',
  unknown: 'Recordings or audio clips with limited metadata',
};

export const LanguageCategoryGrid: React.FC<LanguageGridProps> = ({
  tracks,
  onSelectLanguage,
  onPlayLanguageAll,
}) => {
  const { locale, langLabel } = useI18n();
  const isEn = locale === 'en';
  const langGroups = useMemo(() => {
    return LANGUAGE_ORDER.map((lang) => {
      const matched = tracks.filter((t) => t.language === lang);
      const totalDuration = matched.reduce((acc, t) => acc + t.duration, 0);
      const percentage = tracks.length > 0 ? Math.round((matched.length / tracks.length) * 100) : 0;
      return { lang, matched, totalDuration, percentage };
    }).filter((g) => g.matched.length > 0);
  }, [tracks]);

  return (
    <div className="category-grid">
      {langGroups.map((group) => (
        <div
          key={group.lang}
          className="category-card category-card--lang"
          onClick={() => onSelectLanguage(group.lang)}
        >
          <div className="category-lang-top">
            <span className={`lang-badge lang-badge--lg ${LANGUAGE_BADGE_COLORS[group.lang]}`}>
              <Globe size={14} />
              {langLabel(group.lang)}
            </span>
            <button
              type="button"
              className="category-play-btn"
              aria-label={isEn ? `Play all ${langLabel(group.lang)} songs` : `播放全部${LANGUAGE_LABELS[group.lang]}歌曲`}
              title={isEn ? `Play all ${langLabel(group.lang)} songs` : `播放全部${LANGUAGE_LABELS[group.lang]}歌曲`}
              onClick={(e) => {
                e.stopPropagation();
                onPlayLanguageAll(
                  group.lang,
                  group.matched.map((t) => t.id)
                );
              }}
            >
              <Play size={16} className="play-offset" />
            </button>
          </div>

          <div className="category-info">
            <h3 className="category-title">
              {isEn ? `${group.matched.length} songs` : `${group.matched.length} 首歌曲`}{' '}
              <span className="category-pct">({group.percentage}%)</span>
            </h3>
            <p className="category-sub">
              {isEn ? EN_LANGUAGE_DESCRIPTIONS[group.lang] : LANGUAGE_DESCRIPTIONS[group.lang]}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
};

interface FolderGridProps {
  tracks: Track[];
  onSelectFolder: (folderName: string) => void;
  onPlayFolderAll: (folderName: string, trackIds: string[]) => void;
}

export const FolderCategoryGrid: React.FC<FolderGridProps> = ({
  tracks,
  onSelectFolder,
  onPlayFolderAll,
}) => {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const folderGroups = useMemo(() => {
    const map = new Map<string, { name: string; tracks: Track[] }>();
    for (const track of tracks) {
      const folderName = track.album?.trim() || '本機資料夾';
      const existing = map.get(folderName);
      if (existing) {
        existing.tracks.push(track);
      } else {
        map.set(folderName, { name: folderName, tracks: [track] });
      }
    }
    const collator = new Intl.Collator(['zh-Hant', 'ja', 'ko', 'en'], { numeric: true });
    return Array.from(map.values()).sort(
      (a, b) => b.tracks.length - a.tracks.length || collator.compare(a.name, b.name)
    );
  }, [tracks]);

  return (
    <div className="category-grid">
      {folderGroups.map((group) => (
        <div
          key={group.name}
          className="category-card"
          onClick={() => onSelectFolder(group.name)}
        >
          <div
            className="category-avatar"
            style={{ background: getCoverGradient(`folder-${group.name}`) }}
          >
            <Folder size={24} />
          </div>
          <div className="category-info">
            <h3 className="category-title" title={group.name}>
              {group.name}
            </h3>
            <p className="category-sub">
              {isEn ? `${group.tracks.length} songs` : `${group.tracks.length} 首歌曲`}
            </p>
          </div>
          <button
            type="button"
            className="category-play-btn"
            aria-label={isEn ? `Play all songs in ${group.name}` : `播放資料夾「${group.name}」全部歌曲`}
            title={isEn ? 'Play all songs in this folder' : '播放此資料夾全部歌曲'}
            onClick={(e) => {
              e.stopPropagation();
              onPlayFolderAll(
                group.name,
                group.tracks.map((t) => t.id)
              );
            }}
          >
            <Play size={16} className="play-offset" />
          </button>
        </div>
      ))}
    </div>
  );
};

const GENRE_DESCRIPTIONS: Record<SongGenre, string> = {
  pop: '華語、歐美、日韓流行歌曲',
  ballad: '慢板情歌、抒情慢歌',
  gufeng: '古風、中國風、戲腔與江湖意象',
  dj: '抖音熱播 DJ 版、越南鼓、卡點舞曲',
  edm: '電子舞曲、House、NCS 與 Remix',
  phonk: 'Phonk、Montagem 與巴西放克',
  slowed: 'Slowed + Reverb、0.8x 降調版',
  rock: '搖滾、樂團與吉他曲',
  rap: '說唱、嘻哈、喊麥',
  folk: '民謠、民歌、山歌',
  oldies: '經典老歌、懷舊金曲',
  pure: '鋼琴、輕音樂、BGM 等無人聲曲目',
  classical: '古典樂、交響曲、進行曲',
  game: '遊戲背景音樂（貓咪大戰爭、忍者必須死、傳說對決…）',
  ost: '電影、電視劇與動漫主題曲／插曲',
  meme: '迷因、洗腦神曲、の小曲',
  rec: '自己錄的音檔、課堂錄音',
};

interface GenreGridProps {
  tracks: Track[];
  onSelectGenre: (genre: SongGenre | 'uncertain') => void;
  onPlayGenreAll: (genre: SongGenre | 'uncertain', trackIds: string[]) => void;
}

const EN_GENRE_DESCRIPTIONS: Record<SongGenre, string> = {
  pop: 'Mandarin, Western, J-Pop & K-Pop hits',
  ballad: 'Slow ballads & emotional love songs',
  gufeng: 'Chinese traditional style, opera vocals & poetic themes',
  dj: 'Viral TikTok DJ edits, Viet-bass & club beats',
  edm: 'Electronic dance, House, NCS & Remixes',
  phonk: 'Phonk, Montagem & Brazilian Funk',
  slowed: 'Slowed + Reverb & 0.8x pitched-down edits',
  rock: 'Rock, bands & guitar-driven tracks',
  rap: 'Rap, Hip-Hop & spoken-word rhythms',
  folk: 'Acoustic folk & traditional songs',
  oldies: 'Timeless classics & nostalgic hits',
  pure: 'Piano, ambient & instrumental BGM without vocals',
  classical: 'Classical, symphonies & orchestral marches',
  game: 'Video game soundtracks & BGM',
  ost: 'Film, TV drama & anime theme songs',
  meme: 'Viral memes & catchy novelty tracks',
  rec: 'Personal recordings & voice memos',
};

/** 依風格分類：一首歌可同時出現在多個風格卡片中 */
export const GenreCategoryGrid: React.FC<GenreGridProps> = ({
  tracks,
  onSelectGenre,
  onPlayGenreAll,
}) => {
  const { locale, genreLabel } = useI18n();
  const isEn = locale === 'en';
  const groups = useMemo(() => {
    const list: {
      key: SongGenre | 'uncertain';
      label: string;
      emoji: string;
      desc: string;
      matched: Track[];
    }[] = GENRE_ORDER.map((g) => ({
      key: g,
      label: isEn ? genreLabel(g) : GENRE_LABELS[g],
      emoji: GENRE_EMOJI[g],
      desc: isEn ? EN_GENRE_DESCRIPTIONS[g] : GENRE_DESCRIPTIONS[g],
      matched: tracks.filter((t) => t.genres?.includes(g)),
    }));
    const uncertain = tracks.filter((t) => t.tagUncertain);
    list.push({
      key: 'uncertain',
      label: isEn ? 'Needs Review' : '待確認',
      emoji: '❓',
      desc: isEn
        ? 'Filename has limited clues; genre is a best guess and can be edited anytime'
        : '檔名看不出歌名的歌曲，風格僅供參考，可在「編輯」中修正',
      matched: uncertain,
    });
    return list
      .filter((g) => g.matched.length > 0)
      .sort((a, b) =>
        a.key === 'uncertain' ? 1 : b.key === 'uncertain' ? -1 : b.matched.length - a.matched.length
      );
  }, [genreLabel, isEn, tracks]);

  return (
    <div className="category-grid category-grid--genre">
      {groups.map((group) => (
        <div
          key={group.key}
          className={`category-card category-card--lang category-card--genre genre-${group.key}`}
          onClick={() => onSelectGenre(group.key)}
        >
          <div className="category-lang-top">
            <span className={`genre-badge genre-badge--lg genre-${group.key}`}>
              {group.key === 'uncertain' ? <HelpCircle size={14} /> : <span aria-hidden>{group.emoji}</span>}
              {group.label}
            </span>
            <button
              type="button"
              className="category-play-btn"
              aria-label={isEn ? `Play all ${group.label} songs` : `播放全部「${group.label}」歌曲`}
              title={isEn ? `Play all ${group.label} songs` : `播放全部「${group.label}」歌曲`}
              onClick={(e) => {
                e.stopPropagation();
                onPlayGenreAll(
                  group.key,
                  group.matched.map((t) => t.id)
                );
              }}
            >
              <Play size={16} className="play-offset" />
            </button>
          </div>
          <div className="category-info">
            <h3 className="category-title">
              {isEn ? `${group.matched.length} songs` : `${group.matched.length} 首歌曲`}
            </h3>
            <p className="category-sub">{group.desc}</p>
          </div>
        </div>
      ))}
    </div>
  );
};

interface SeasonGridProps {
  tracks: Track[];
  onSelectSeason: (season: SongSeason) => void;
  onPlaySeasonAll: (season: SongSeason, trackIds: string[]) => void;
}

/** 四季卡片：當季排第一並標「當季推薦」，其餘依季節順序接在後面 */
export const SeasonCategoryGrid: React.FC<SeasonGridProps> = ({
  tracks,
  onSelectSeason,
  onPlaySeasonAll,
}) => {
  const { locale, t, seasonLabel } = useI18n();
  const isEn = locale === 'en';
  const current = getCurrentSeason();
  const groups = useMemo(() => {
    const start = SEASON_ORDER.indexOf(current);
    return [...SEASON_ORDER.slice(start), ...SEASON_ORDER.slice(0, start)].map((season) => ({
      season,
      matched: tracks.filter((track) => track.seasons?.includes(season)),
    }));
  }, [current, tracks]);

  return (
    <div className="category-grid category-grid--season">
      {groups.map(({ season, matched }) => {
        const label = seasonLabel(season);
        const playLabel = isEn ? `Play all ${label} songs` : `播放全部「${label}」歌曲`;
        return (
          <div
            key={season}
            className={`category-card category-card--lang category-card--season season-${season} ${
              season === current ? 'is-current' : ''
            }`}
            onClick={() => onSelectSeason(season)}
          >
            <div className="category-lang-top">
              <span className="season-card-emoji" aria-hidden>
                {SEASON_EMOJI[season]}
              </span>
              <button
                type="button"
                className="category-play-btn"
                aria-label={playLabel}
                title={playLabel}
                disabled={matched.length === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  onPlaySeasonAll(
                    season,
                    matched.map((track) => track.id)
                  );
                }}
              >
                <Play size={16} className="play-offset" />
              </button>
            </div>
            <div className="category-info">
              <h3 className="category-title">{label}</h3>
              <p className="category-sub">
                {isEn ? `${matched.length} songs` : `${matched.length} 首歌曲`}
              </p>
              {season === current && <span className="season-now-badge">{t('當季推薦')}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
};
