import React, { useMemo, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Play, Trash2, X } from 'lucide-react';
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
  onReorderUpcoming?: (fromTrackId: string, toTrackId: string) => void;
  onClearUpcoming: () => void;
}

interface SortableQueueRowProps {
  track: Track;
  idx: number;
  locale: 'zh' | 'en';
  canReorder: boolean;
  onJumpToTrack: (trackId: string) => void;
  onRemoveFromQueue: (trackId: string) => void;
}

const SortableQueueRow: React.FC<SortableQueueRowProps> = ({
  track,
  idx,
  locale,
  canReorder,
  onJumpToTrack,
  onRemoveFromQueue,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: track.id,
    disabled: !canReorder,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.65 : 1,
    zIndex: isDragging ? 5 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} className={`queue-row ${isDragging ? 'is-dragging' : ''}`}>
      {canReorder && (
        <button
          type="button"
          className="drag-handle-btn"
          aria-label={locale === 'en' ? `Reorder ${track.title}` : `拖曳調整 ${track.title} 順序`}
          title={locale === 'en' ? 'Drag to reorder' : '按住上下拖曳調整待播順序'}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={16} />
        </button>
      )}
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
  );
};

export const QueueModal: React.FC<QueueModalProps> = ({
  isOpen,
  onClose,
  queueIds,
  allTracks,
  currentTrackId,
  isPlaying,
  onJumpToTrack,
  onRemoveFromQueue,
  onReorderUpcoming,
  onClearUpcoming,
}) => {
  const { locale, t } = useI18n();
  const [limit, setLimit] = useState(80);
  const trackMap = useMemo(() => new Map(allTracks.map((tr) => [tr.id, tr])), [allTracks]);

  const { current, upcoming } = useMemo(() => {
    const idx = currentTrackId ? queueIds.indexOf(currentTrackId) : -1;
    const cur = currentTrackId ? trackMap.get(currentTrackId) ?? null : null;
    const restIds = idx >= 0 ? queueIds.slice(idx + 1) : queueIds;
    const seen = new Set<string>();
    const restTracks: Track[] = [];
    for (const id of restIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const tr = trackMap.get(id);
      if (tr) restTracks.push(tr);
    }
    return { current: cur, upcoming: restTracks };
  }, [currentTrackId, queueIds, trackMap]);

  const visibleUpcoming = upcoming.slice(0, limit);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !onReorderUpcoming) return;
    onReorderUpcoming(String(active.id), String(over.id));
  };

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
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={visibleUpcoming.map((tr) => tr.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="queue-list">
                  {visibleUpcoming.map((track, idx) => (
                    <SortableQueueRow
                      key={track.id}
                      track={track}
                      idx={idx}
                      locale={locale}
                      canReorder={Boolean(onReorderUpcoming)}
                      onJumpToTrack={onJumpToTrack}
                      onRemoveFromQueue={onRemoveFromQueue}
                    />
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
              </SortableContext>
            </DndContext>
          )}
        </div>
      </div>
    </ModalDialog>
  );
};
