import React, { useMemo, useState } from 'react';
import { Play, Trash2, X } from 'lucide-react';
import { Track } from '../types/music';
import { ModalDialog } from './ModalDialog';
import { TrackCover } from './TrackCover';
import { MarqueeText } from './MarqueeText';
import { useI18n } from '../utils/i18n';

interface QueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  queueIds: string[];
  allTracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onJumpToTrack: (trackId: string) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onClearUpcoming: () => void;
}

export const QueueModal: React.FC<QueueModalProps> = ({
  isOpen,
  onClose,
  queueIds,
  allTracks,
  currentTrackId,
  isPlaying,
  onJumpToTrack,
  onRemoveFromQueue,
  onClearUpcoming,
}) => {
  const { locale, t } = useI18n();
  const [limit, setLimit] = useState(80);
  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);

  const { current, upcoming } = useMemo(() => {
    const idx = currentTrackId ? queueIds.indexOf(currentTrackId) : -1;
    const cur = currentTrackId ? trackMap.get(currentTrackId) ?? null : null;
    const restIds = idx >= 0 ? queueIds.slice(idx + 1) : queueIds;
    const restTracks = restIds
      .map((id) => trackMap.get(id))
      .filter((t): t is Track => Boolean(t));
    return { current: cur, upcoming: restTracks };
  }, [currentTrackId, queueIds, trackMap]);

  const visibleUpcoming = upcoming.slice(0, limit);

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={locale === 'en' ? `Up Next Queue (${upcoming.length})` : `待播佇列（接下來 ${upcoming.length} 首）`}
      maxWidth="32rem"
    >
      <div className="form-stack">
        {current && (
          <div>
            <div className="queue-section-label">{t('正在播放')}</div>
            <div className="queue-row is-current">
              <TrackCover track={current} size="sm" isPlaying={isPlaying} />
              <div className="queue-row-text">
                <MarqueeText
                  text={current.title}
                  className="track-name"
                  mode="mobile-always-desktop-hover"
                />
                <div className="queue-row-sub">{current.artist}</div>
              </div>
            </div>
          </div>
        )}

        <div>
          <div className="queue-header-row">
            <span className="queue-section-label">{t('接下來播放')}</span>
            {upcoming.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClearUpcoming}
              >
                <Trash2 size={14} />
                {t('清空待播')}
              </button>
            )}
          </div>

          {upcoming.length === 0 ? (
            <p className="form-hint">
              {locale === 'en'
                ? 'No upcoming tracks yet. Tap "Play Next" on any song or play a playlist to build a queue.'
                : '目前沒有後續待播曲目。你可以在任何歌曲列點「插播下一首」或直接點播歌單建立佇列。'}
            </p>
          ) : (
            <div className="queue-list">
              {visibleUpcoming.map((track, idx) => (
                <div key={`${track.id}-${idx}`} className="queue-row">
                  <button
                    type="button"
                    className="queue-row-main"
                    onClick={() => onJumpToTrack(track.id)}
                  >
                    <span className="queue-idx">{idx + 1}</span>
                    <TrackCover track={track} size="sm" />
                    <div className="queue-row-text">
                      <MarqueeText
                        text={track.title}
                        className="track-name"
                        mode="mobile-always-desktop-hover"
                      />
                      <div className="queue-row-sub">{track.artist}</div>
                    </div>
                    <Play size={14} className="queue-play-hint" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm"
                    onClick={() => onRemoveFromQueue(track.id)}
                    aria-label={
                      locale === 'en'
                        ? `Remove ${track.title} from queue`
                        : `從待播佇列移除 ${track.title}`
                    }
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}

              {upcoming.length > limit && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm full-width"
                  onClick={() => setLimit((prev) => prev + 100)}
                >
                  {locale === 'en'
                    ? `Show more upcoming (${limit} / ${upcoming.length})`
                    : `顯示更多待播歌曲（已顯示 ${limit} / ${upcoming.length} 首）`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalDialog>
  );
};
