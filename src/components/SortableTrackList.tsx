import React, { useState } from 'react';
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
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Edit3,
  GripVertical,
  Heart,
  ListEnd,
  ListPlus,
  MoreVertical,
  Pause,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { LANGUAGE_BADGE_COLORS, LANGUAGE_LABELS, Track } from '../types/music';
import { formatDate } from '../utils/formatters';
import { ModalDialog } from './ModalDialog';
import { TrackCover } from './TrackCover';

interface SortableTrackListProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  /** 是否開啟歌單內自訂拖曳＆上下移順序模式 */
  allowCustomReorder?: boolean;
  /** 若在自訂歌單檢視內，垃圾桶按鈕代表「從歌單移除」而非刪除檔案 */
  isInsidePlaylist?: boolean;
  /** Samsung Music 風格多選批次模式 */
  isSelectionMode?: boolean;
  selectedTrackIds?: Set<string>;
  onToggleSelectTrack?: (trackId: string) => void;
  onPlayTrack: (trackId: string) => void;
  onTogglePlayPause: () => void;
  onReorder?: (newTrackIds: string[]) => void;
  onPlayNext?: (track: Track) => void;
  onToggleFavorite: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onEditTrack: (track: Track) => void;
  onRemoveTrack: (track: Track) => void;
  onSelectArtist?: (artist: string) => void;
}

interface RowProps {
  track: Track;
  index: number;
  total: number;
  isActive: boolean;
  isPlaying: boolean;
  allowCustomReorder: boolean;
  isInsidePlaylist: boolean;
  isSelectionMode: boolean;
  isSelected: boolean;
  onToggleSelect: () => void;
  onPlay: () => void;
  onMoveStep?: (delta: -1 | 1) => void;
  onPlayNext?: () => void;
  onToggleFavorite: () => void;
  onAddToPlaylist: () => void;
  onEditTrack: () => void;
  onRemoveTrack: () => void;
  onOpenMobileMenu: () => void;
  onSelectArtist?: (artist: string) => void;
}

const SortableTrackRow: React.FC<RowProps> = ({
  track,
  index,
  total,
  isActive,
  isPlaying,
  allowCustomReorder,
  isInsidePlaylist,
  isSelectionMode,
  isSelected,
  onToggleSelect,
  onPlay,
  onMoveStep,
  onPlayNext,
  onToggleFavorite,
  onAddToPlaylist,
  onEditTrack,
  onRemoveTrack,
  onOpenMobileMenu,
  onSelectArtist,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: track.id,
    disabled: !allowCustomReorder,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`track-row ${isActive ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''} ${isDragging ? 'is-dragging' : ''}`}
      onDoubleClick={isSelectionMode ? onToggleSelect : onPlay}
    >
      {/* 左側：多選方框 或 拖曳手把／序號 */}
      <div className="track-col-leading">
        {isSelectionMode ? (
          <button
            type="button"
            className={`icon-btn icon-btn--sm ${isSelected ? 'is-highlighted' : ''}`}
            onClick={onToggleSelect}
            aria-label={isSelected ? `取消選取 ${track.title}` : `選取 ${track.title}`}
          >
            {isSelected ? <CheckSquare size={18} /> : <Square size={18} />}
          </button>
        ) : (
          <>
            {allowCustomReorder && (
              <button
                type="button"
                className="drag-handle-btn"
                aria-label={`拖曳調整 ${track.title} 順序`}
                title="按住上下拖曳調整歌單順序"
                {...attributes}
                {...listeners}
              >
                <GripVertical size={17} />
              </button>
            )}

            <button
              type="button"
              className="track-index-play"
              onClick={onPlay}
              aria-label={isActive && isPlaying ? `暫停 ${track.title}` : `播放 ${track.title}`}
            >
              {isActive && isPlaying ? (
                <Pause size={15} className="accent-icon" />
              ) : isActive ? (
                <Play size={15} className="accent-icon" />
              ) : (
                <>
                  <span className="row-num">{index + 1}</span>
                  <Play size={15} className="row-hover-play" />
                </>
              )}
            </button>
          </>
        )}
      </div>

      {/* 主資訊：封面 + 曲名 + 創作者 + 語言標籤 */}
      <div className="track-col-main" onClick={isSelectionMode ? onToggleSelect : onPlay}>
        <TrackCover track={track} size="sm" isPlaying={isActive && isPlaying} />
        <div className="track-main-text">
          <div className="track-title-wrap">
            <span className="track-name" title={track.title}>
              {track.title}
            </span>
            <span className={`lang-badge ${LANGUAGE_BADGE_COLORS[track.language]}`}>
              {LANGUAGE_LABELS[track.language]}
            </span>
          </div>
          <div className="track-sub-line">
            <button
              type="button"
              className="artist-inline-btn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectArtist?.(track.artist);
              }}
              title={`篩選創作者：${track.artist}`}
            >
              {track.artist}
            </button>
            {track.fileDateSynced && track.fileDate > 0 && (
              <span className="mobile-date-hint">· {formatDate(track.fileDate)}</span>
            )}
            <span className="meta-dot">·</span>
            <span className="track-album-inline" title={track.album}>
              {track.album}
            </span>
          </div>
        </div>
      </div>

      {/* 檔案真實建立/修改日期 */}
      <div
        className="track-col-date"
        title={
          track.fileDateSynced && track.fileDate > 0
            ? `檔案日期：${formatDate(track.fileDate)}`
            : '尚未同步真實檔案日期'
        }
      >
        {track.fileDateSynced && track.fileDate > 0 ? formatDate(track.fileDate) : '--'}
      </div>

      {/* 操作按鈕群：寬版直接展開，窄螢幕手機收合為「最愛 + ⋮ 選單」避免右側被切掉 */}
      <div className="track-col-actions">
        {allowCustomReorder && onMoveStep && (
          <div className="reorder-step-btns wide-row-action">
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              disabled={index === 0}
              onClick={() => onMoveStep(-1)}
              aria-label="上移一首"
              title="上移一首"
            >
              <ArrowUp size={15} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              disabled={index === total - 1}
              onClick={() => onMoveStep(1)}
              aria-label="下移一首"
              title="下移一首"
            >
              <ArrowDown size={15} />
            </button>
          </div>
        )}

        <button
          type="button"
          className={`icon-btn icon-btn--sm fav-btn ${track.isFavorite ? 'is-active' : ''}`}
          onClick={onToggleFavorite}
          aria-label={track.isFavorite ? '取消最愛' : '加入最愛'}
          title={track.isFavorite ? '取消最愛' : '加入最愛'}
        >
          <Heart size={16} fill={track.isFavorite ? 'currentColor' : 'none'} />
        </button>

        {onPlayNext && (
          <button
            type="button"
            className="icon-btn icon-btn--sm wide-row-action"
            onClick={onPlayNext}
            aria-label="插播為下一首"
            title="插播為下一首 (Play Next)"
          >
            <ListEnd size={16} />
          </button>
        )}

        <button
          type="button"
          className="icon-btn icon-btn--sm wide-row-action"
          onClick={onAddToPlaylist}
          aria-label="加入歌單"
          title="加入自訂歌單"
        >
          <ListPlus size={16} />
        </button>

        <button
          type="button"
          className="icon-btn icon-btn--sm wide-row-action"
          onClick={onEditTrack}
          aria-label="編輯創作者與語言分類"
          title="編輯歌名／創作者／語言分類"
        >
          <Edit3 size={15} />
        </button>

        <button
          type="button"
          className="icon-btn icon-btn--sm danger-hover wide-row-action"
          onClick={onRemoveTrack}
          aria-label={isInsidePlaylist ? '從此歌單移除' : '從曲庫刪除此歌'}
          title={isInsidePlaylist ? '從此歌單移除' : '從曲庫刪除此歌'}
        >
          <Trash2 size={15} />
        </button>

        {/* 窄螢幕專用「⋮」操作選單按鈕 */}
        <button
          type="button"
          className="icon-btn icon-btn--sm compact-row-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label={`更多操作：${track.title}`}
        >
          <MoreVertical size={17} />
        </button>
      </div>
    </div>
  );
};

export const SortableTrackList: React.FC<SortableTrackListProps> = ({
  tracks,
  currentTrackId,
  isPlaying,
  allowCustomReorder = false,
  isInsidePlaylist = false,
  isSelectionMode = false,
  selectedTrackIds,
  onToggleSelectTrack,
  onPlayTrack,
  onTogglePlayPause,
  onReorder,
  onPlayNext,
  onToggleFavorite,
  onAddToPlaylist,
  onEditTrack,
  onRemoveTrack,
  onSelectArtist,
}) => {
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(120);

  // 非拖曳自訂歌單模式下採分段渲染，確保匯入數百至上千首歌時手機滑動依然 60fps 順暢
  const renderedTracks =
    allowCustomReorder || tracks.length <= visibleLimit
      ? tracks
      : tracks.slice(0, visibleLimit);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !onReorder) return;
    const oldIndex = tracks.findIndex((t) => t.id === active.id);
    const newIndex = tracks.findIndex((t) => t.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(
      tracks.map((t) => t.id),
      oldIndex,
      newIndex
    );
    onReorder(reordered);
  };

  const handleMoveStep = (index: number, delta: -1 | 1) => {
    if (!onReorder) return;
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= tracks.length) return;
    const reordered = arrayMove(
      tracks.map((t) => t.id),
      index,
      targetIndex
    );
    onReorder(reordered);
  };

  const menuTrackIndex = menuTrackId ? tracks.findIndex((t) => t.id === menuTrackId) : -1;
  const menuTrack = menuTrackIndex >= 0 ? tracks[menuTrackIndex] : null;

  return (
    <div className="track-list-container">
      <div className="track-list-header">
        <div className="track-col-leading">#</div>
        <div className="track-col-main">歌曲名稱 / 創作者 / 語言</div>
        <div className="track-col-date">檔案日期</div>
        <div className="track-col-actions">操作</div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={renderedTracks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="track-list-body">
            {renderedTracks.map((track, idx) => {
              const isActive = track.id === currentTrackId;
              return (
                <SortableTrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  total={tracks.length}
                  isActive={isActive}
                  isPlaying={isPlaying}
                  allowCustomReorder={allowCustomReorder && !isSelectionMode}
                  isInsidePlaylist={isInsidePlaylist}
                  isSelectionMode={isSelectionMode}
                  isSelected={Boolean(selectedTrackIds?.has(track.id))}
                  onToggleSelect={() => onToggleSelectTrack?.(track.id)}
                  onPlay={() => {
                    if (isActive) {
                      onTogglePlayPause();
                    } else {
                      onPlayTrack(track.id);
                    }
                  }}
                  onMoveStep={
                    allowCustomReorder && !isSelectionMode
                      ? (delta) => handleMoveStep(idx, delta)
                      : undefined
                  }
                  onPlayNext={onPlayNext ? () => onPlayNext(track) : undefined}
                  onToggleFavorite={() => onToggleFavorite(track)}
                  onAddToPlaylist={() => onAddToPlaylist(track)}
                  onEditTrack={() => onEditTrack(track)}
                  onRemoveTrack={() => onRemoveTrack(track)}
                  onOpenMobileMenu={() => setMenuTrackId(track.id)}
                  onSelectArtist={onSelectArtist}
                />
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

      {!allowCustomReorder && tracks.length > visibleLimit && (
        <div className="load-more-wrap">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setVisibleLimit((prev) => prev + 150)}
          >
            顯示更多歌曲（目前已顯示 {visibleLimit} / {tracks.length} 首）
          </button>
        </div>
      )}

      {/* 手機窄螢幕單曲大按鈕操作選單 */}
      <ModalDialog
        isOpen={Boolean(menuTrack)}
        onClose={() => setMenuTrackId(null)}
        title={menuTrack ? menuTrack.title : '歌曲操作'}
        maxWidth="24rem"
      >
        {menuTrack && (
          <div className="action-sheet-list">
            <p className="action-sheet-sub">
              {menuTrack.artist} · {LANGUAGE_LABELS[menuTrack.language]} · 檔案日期{' '}
              {menuTrack.fileDateSynced && menuTrack.fileDate > 0
                ? formatDate(menuTrack.fileDate)
                : '待同步'}
            </p>

            {onPlayNext && (
              <button
                type="button"
                className="action-sheet-btn"
                onClick={() => {
                  const target = menuTrack;
                  setMenuTrackId(null);
                  onPlayNext(target);
                }}
              >
                <ListEnd size={18} />
                <span>插播為下一首 (Play Next)</span>
              </button>
            )}

            <button
              type="button"
              className="action-sheet-btn"
              onClick={() => {
                const target = menuTrack;
                setMenuTrackId(null);
                onAddToPlaylist(target);
              }}
            >
              <ListPlus size={18} />
              <span>加入自訂歌單</span>
            </button>

            <button
              type="button"
              className="action-sheet-btn"
              onClick={() => {
                const target = menuTrack;
                setMenuTrackId(null);
                onEditTrack(target);
              }}
            >
              <Edit3 size={18} />
              <span>編輯歌名／創作者／語言分類</span>
            </button>

            {allowCustomReorder && (
              <>
                <button
                  type="button"
                  className="action-sheet-btn"
                  disabled={menuTrackIndex <= 0}
                  onClick={() => {
                    handleMoveStep(menuTrackIndex, -1);
                  }}
                >
                  <ArrowUp size={18} />
                  <span>在歌單中上移一首</span>
                </button>
                <button
                  type="button"
                  className="action-sheet-btn"
                  disabled={menuTrackIndex >= tracks.length - 1}
                  onClick={() => {
                    handleMoveStep(menuTrackIndex, 1);
                  }}
                >
                  <ArrowDown size={18} />
                  <span>在歌單中下移一首</span>
                </button>
              </>
            )}

            <button
              type="button"
              className="action-sheet-btn action-sheet-btn--danger"
              onClick={() => {
                const target = menuTrack;
                setMenuTrackId(null);
                onRemoveTrack(target);
              }}
            >
              <Trash2 size={18} />
              <span>{isInsidePlaylist ? '從此歌單移除' : '從本機曲庫刪除此歌'}</span>
            </button>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
