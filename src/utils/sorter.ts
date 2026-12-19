import { GENRE_LABELS, LANGUAGE_LABELS, SortField, SortOrder, Track } from '../types/music';

const naturalCollator = new Intl.Collator(['zh-Hant', 'ja', 'ko', 'en'], {
  numeric: true,
  sensitivity: 'base',
});

export function filterTracksByQuery(tracks: Track[], query: string): Track[] {
  const q = query.trim().toLowerCase();
  if (!q) return tracks;

  return tracks.filter((t) => {
    const langLabel = LANGUAGE_LABELS[t.language] || '';
    const genreLabels = (t.genres || []).map((g) => GENRE_LABELS[g] || '').join(' ');
    return (
      genreLabels.toLowerCase().includes(q) ||
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q) ||
      t.album.toLowerCase().includes(q) ||
      t.fileName.toLowerCase().includes(q) ||
      langLabel.toLowerCase().includes(q)
    );
  });
}

export function sortTracks(
  tracks: Track[],
  sortField: SortField,
  sortOrder: SortOrder
): Track[] {
  if (sortField === 'custom') {
    return sortOrder === 'asc' ? [...tracks] : [...tracks].reverse();
  }

  const dir = sortOrder === 'asc' ? 1 : -1;
  return [...tracks].sort((a, b) => {
    let cmp = 0;
    switch (sortField) {
      case 'title':
        cmp = naturalCollator.compare(a.title, b.title);
        break;
      case 'artist':
        cmp =
          naturalCollator.compare(a.artist, b.artist) ||
          naturalCollator.compare(a.title, b.title);
        break;
      case 'language':
        cmp =
          naturalCollator.compare(LANGUAGE_LABELS[a.language], LANGUAGE_LABELS[b.language]) ||
          naturalCollator.compare(a.title, b.title);
        break;
      case 'fileDate':
        cmp = a.fileDate - b.fileDate;
        break;
      case 'addedAt':
        cmp = a.addedAt - b.addedAt;
        break;
      case 'duration':
        cmp = a.duration - b.duration;
        break;
      case 'playCount':
        cmp = a.playCount - b.playCount;
        break;
      default:
        cmp = 0;
    }
    return cmp * dir;
  });
}

/**
 * Fisher-Yates 洗牌演算法：將目前播放曲目固定於首位，其餘曲目均勻隨機排列
 */
export function buildShuffledOrder(trackIds: string[], anchorTrackId?: string): string[] {
  const rest = anchorTrackId ? trackIds.filter((id) => id !== anchorTrackId) : [...trackIds];
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return anchorTrackId && trackIds.includes(anchorTrackId) ? [anchorTrackId, ...rest] : rest;
}
