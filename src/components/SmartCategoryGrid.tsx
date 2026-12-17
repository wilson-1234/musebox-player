import React, { useMemo } from 'react';
import { Folder, Globe, Play, User } from 'lucide-react';
import {
  LANGUAGE_BADGE_COLORS,
  LANGUAGE_LABELS,
  SongLanguage,
  Track,
} from '../types/music';
import { splitCreators } from '../utils/classifier';
import { getCoverGradient } from '../utils/formatters';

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
            <p className="category-sub">{group.tracks.length} 首歌曲</p>
          </div>
          <button
            type="button"
            className="category-play-btn"
            aria-label={`播放 ${group.name} 的所有歌曲`}
            title="立即播放此創作者全部歌曲"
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

const LANGUAGE_ORDER: SongLanguage[] = ['zh', 'ja', 'ko', 'en', 'instrumental', 'other'];

const LANGUAGE_DESCRIPTIONS: Record<SongLanguage, string> = {
  zh: '漢字語系與華語流行曲目',
  ja: '平假名／片假名與日系創作者曲目',
  ko: '諺文字母與 K-Pop 韓語曲目',
  en: '拉丁字母與歐美英語曲目',
  instrumental: '純音樂、BGM、鋼琴與伴奏曲目',
  other: '其他語系或自訂歸類曲目',
};

export const LanguageCategoryGrid: React.FC<LanguageGridProps> = ({
  tracks,
  onSelectLanguage,
  onPlayLanguageAll,
}) => {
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
              {LANGUAGE_LABELS[group.lang]}
            </span>
            <button
              type="button"
              className="category-play-btn"
              aria-label={`播放全部${LANGUAGE_LABELS[group.lang]}歌曲`}
              title={`播放全部${LANGUAGE_LABELS[group.lang]}歌曲`}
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
              {group.matched.length} 首歌曲{' '}
              <span className="category-pct">({group.percentage}%)</span>
            </h3>
            <p className="category-sub">{LANGUAGE_DESCRIPTIONS[group.lang]}</p>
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
            <p className="category-sub">{group.tracks.length} 首歌曲</p>
          </div>
          <button
            type="button"
            className="category-play-btn"
            aria-label={`播放資料夾「${group.name}」全部歌曲`}
            title="播放此資料夾全部歌曲"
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
