import React, { useEffect, useRef, useState } from 'react';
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
  MicVocal,
  MoreVertical,
  Square,
  Trash2,
} from 'lucide-react';
import {
  GENRE_EMOJI,
  SEASON_EMOJI,
  LANGUAGE_BADGE_COLORS,
  ListDensity,
  Track,
} from '../types/music';
import { formatDate } from '../utils/formatters';
import { getLyricsKind, type LyricsKind } from '../utils/lrcParser';
import { useI18n } from '../utils/i18n';

const LYRICS_KIND_INFO: Record<LyricsKind, { label: string; title: string }> = {
  synced: { label: '動態', title: '動態歌詞（有時間軸，會跟著唱亮起）' },
  estimated: { label: '估算', title: '時間為估算，可長按歌詞一鍵對齊' },
  plain: { label: '文字', title: '純文字歌詞，無時間軸' },
};
import { ModalDialog } from './ModalDialog';
import { TrackCover } from './TrackCover';
import { MarqueeText } from './MarqueeText';

interface SortableTrackListProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  /** 清單顯示密度（緊湊 / 標準 / 寬鬆），搭配虛擬滾動使用固定行高 */
  density?: ListDensity;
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
}) => {
  const { locale, t, langLabel, genreLabel, seasonLabel } = useI18n();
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
      onClick={isSelectionMode ? onToggleSelect : onPlay}
    >
      {/* 左側：多選方框 或 拖曳手把（一般瀏覽時不顯示此欄） */}
      {(isSelectionMode || allowCustomReorder) && (
      <div className="track-col-leading" onClick={(e) => e.stopPropagation()}>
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

            {/* v1.20：移除左側序號（佔版面且用不到），點曲名或封面即可播放 */}
          </>
        )}
      </div>
      )}

      {/* 主資訊：封面 + 曲名 + 創作者 + 語言標籤 */}
      <div className="track-col-main">
        <TrackCover track={track} size="sm" isPlaying={isActive && isPlaying} />
        <div className="track-main-text">
          <div className="track-title-wrap">
            <MarqueeText
              text={track.title}
              className="track-name"
              mode="mobile-always-desktop-hover"
            />
            {/* v1.25：歌詞種類標記：動態（有時間軸）／估算（時間為估算）／文字（無時間軸） */}
            {(() => {
              const kind = getLyricsKind(track.id, track.lyrics);
              if (!kind) {
                // v1.25：沒有歌詞的歌標「無詞」；純音樂／無人聲本來就沒詞，不標
                const instrumental =
                  track.language === 'instrumental' || track.genres?.some((g) => g === 'pure');
                return instrumental ? null : (
                  <span className="lyrics-badge lyrics-badge--none" title={locale === 'en' ? 'No lyrics' : '這首沒有歌詞'} aria-label={locale === 'en' ? 'No lyrics' : '這首沒有歌詞'} role="img">
                    <span className="lyrics-badge-text">{locale === 'en' ? 'No LRC' : '無詞'}</span>
                  </span>
                );
              }
              const info = LYRICS_KIND_INFO[kind];
              return (
                <span className={`lyrics-badge lyrics-badge--${kind}`} title={t(info.title)} aria-label={t(info.title)} role="img">
                  <MicVocal size={11} strokeWidth={2.4} aria-hidden="true" />
                  <span className="lyrics-badge-text">{t(info.label)}</span>
                </span>
              );
            })()}
            <span className={`lang-badge ${LANGUAGE_BADGE_COLORS[track.language]}`}>
              {langLabel(track.language)}
            </span>
            {/* v1.23：風格標籤（最多顯示 2 個，AI 不確定的加「?」） */}
            {track.genres?.slice(0, 2).map((g) => (
              <span
                key={g}
                className={`genre-badge genre-${g}${track.tagUncertain ? ' is-uncertain' : ''}`}
                title={`${locale === 'en' ? 'Genre: ' : '風格：'}${track.genres!.map((x) => genreLabel(x)).join(locale === 'en' ? ', ' : '、')}${
                  track.tagUncertain ? (locale === 'en' ? ' (AI uncertain)' : '（AI 不確定）') : ''
                }`}
              >
                <span className="genre-badge-emoji" aria-hidden="true">
                  {GENRE_EMOJI[g]}
                </span>
                <span className="genre-badge-text">{genreLabel(g)}</span>
              </span>
            ))}
            {track.seasons?.map((s) => (
              <span
                key={s}
                className={`season-badge season-${s}`}
                title={`${locale === 'en' ? 'Season: ' : '季節：'}${seasonLabel(s)}`}
              >
                <span aria-hidden="true">{SEASON_EMOJI[s]}</span>
                <span className="season-badge-text">{seasonLabel(s)}</span>
              </span>
            ))}
          </div>
          <div className="track-sub-line">
            {/* 點整列任何位置（含創作者文字）都直接播放，三個點選單除外 */}
            <span className="track-artist-text" title={track.artist}>
              {track.artist}
            </span>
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

      {/* 操作按鈕群：寬版直接展開，窄螢幕手機收合為「⋮ 選單」避免右側被切掉 */}
      <div className="track-col-actions" onClick={(e) => e.stopPropagation()}>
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

const DENSITY_ROW_STRIDE: Record<ListDensity, number> = {
  compact: 42, // 40px 列高 + 2px gap
  standard: 58, // 56px 列高 + 2px gap
  comfortable: 72, // 70px 列高 + 2px gap
};

const VIRTUAL_OVERSCAN = 14;

export const SortableTrackList: React.FC<SortableTrackListProps> = ({
  tracks,
  currentTrackId,
  isPlaying,
  density = 'compact',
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
}) => {
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const listBodyRef = useRef<HTMLDivElement | null>(null);

  // 非拖曳自訂歌單模式下啟用虛擬滾動（Virtual List），1,800+ 首歌免分頁直接一路滑到底
  const isVirtualized = !allowCustomReorder && tracks.length > 80;
  const rowStride = DENSITY_ROW_STRIDE[density];

  const [virtualRange, setVirtualRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: Math.min(tracks.length, 60),
  });

  useEffect(() => {
    if (!isVirtualized) return;
    const bodyEl = listBodyRef.current;
    if (!bodyEl) return;

    const scrollContainer = (bodyEl.closest('.app-main') as HTMLElement | null) ?? null;
    let rafId = 0;

    const computeRange = () => {
      rafId = 0;
      const bodyRect = bodyEl.getBoundingClientRect();
      let visibleTop = 0;
      let viewportHeight = window.innerHeight || 800;

      if (scrollContainer) {
        const scRect = scrollContainer.getBoundingClientRect();
        visibleTop = Math.max(0, scRect.top - bodyRect.top);
        viewportHeight = scRect.height || viewportHeight;
      } else {
        visibleTop = Math.max(0, -bodyRect.top);
      }

      const start = Math.max(0, Math.floor(visibleTop / rowStride) - VIRTUAL_OVERSCAN);
      const end = Math.min(
        tracks.length,
        Math.ceil((visibleTop + viewportHeight) / rowStride) + VIRTUAL_OVERSCAN
      );

      setVirtualRange((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end }
      );
    };

    const scheduleCompute = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(computeRange);
      }
    };

    computeRange();

    const target: EventTarget = scrollContainer ?? window;
    target.addEventListener('scroll', scheduleCompute, { passive: true });
    window.addEventListener('resize', scheduleCompute, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && scrollContainer) {
      resizeObserver = new ResizeObserver(scheduleCompute);
      resizeObserver.observe(scrollContainer);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      target.removeEventListener('scroll', scheduleCompute);
      window.removeEventListener('resize', scheduleCompute);
      resizeObserver?.disconnect();
    };
  }, [isVirtualized, tracks.length, rowStride]);

  const startIndex = isVirtualized ? Math.min(virtualRange.start, tracks.length) : 0;
  const endIndex = isVirtualized ? Math.min(virtualRange.end, tracks.length) : tracks.length;
  const renderedTracks = isVirtualized ? tracks.slice(startIndex, endIndex) : tracks;
  const topSpacerPx = isVirtualized ? startIndex * rowStride : 0;
  const bottomSpacerPx = isVirtualized ? Math.max(0, (tracks.length - endIndex) * rowStride) : 0;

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

  const { locale, t, langLabel, genreLabel, seasonLabel } = useI18n();
  const effectiveReorder = allowCustomReorder && !isSelectionMode;

  return (
    <div
      className={`track-list-container density-${density} ${effectiveReorder ? 'is-reorder-mode' : ''} ${!effectiveReorder && !isSelectionMode ? 'no-leading' : ''}`}
    >
      <div className="track-list-header">
        {(effectiveReorder || isSelectionMode) && <div className="track-col-leading" />}
        <div className="track-col-main">{t('歌曲名稱 / 創作者 / 語言')}</div>
        <div className="track-col-date">{t('檔案日期')}</div>
        <div className="track-col-actions">{t('操作')}</div>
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
          <div
            ref={listBodyRef}
            className="track-list-body"
            style={
              isVirtualized
                ? {
                    paddingBlockStart: `${topSpacerPx}px`,
                    paddingBlockEnd: `${bottomSpacerPx}px`,
                  }
                : undefined
            }
          >
            {renderedTracks.map((track, localIdx) => {
              const globalIdx = startIndex + localIdx;
              const isActive = track.id === currentTrackId;
              return (
                <SortableTrackRow
                  key={track.id}
                  track={track}
                  index={globalIdx}
                  total={tracks.length}
                  isActive={isActive}
                  isPlaying={isPlaying}
                  allowCustomReorder={effectiveReorder}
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
                    effectiveReorder
                      ? (delta) => handleMoveStep(globalIdx, delta)
                      : undefined
                  }
                  onPlayNext={onPlayNext ? () => onPlayNext(track) : undefined}
                  onToggleFavorite={() => onToggleFavorite(track)}
                  onAddToPlaylist={() => onAddToPlaylist(track)}
                  onEditTrack={() => onEditTrack(track)}
                  onRemoveTrack={() => onRemoveTrack(track)}
                  onOpenMobileMenu={() => setMenuTrackId(track.id)}
                />
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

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
              {menuTrack.artist} · {langLabel(menuTrack.language)}
              {menuTrack.genres?.length
                ? ` · ${menuTrack.genres.map((g) => genreLabel(g)).join(locale === 'en' ? ', ' : '、')}`
                : ''}
              {menuTrack.seasons?.length
                ? ` · ${menuTrack.seasons.map((s) => `${SEASON_EMOJI[s]} ${seasonLabel(s)}`).join(' ')}`
                : ''}{' '}
              · {t('檔案日期')}{' '}
              {menuTrack.fileDateSynced && menuTrack.fileDate > 0
                ? formatDate(menuTrack.fileDate)
                : locale === 'en'
                  ? 'Pending'
                  : '待同步'}
            </p>

            <button
              type="button"
              className="action-sheet-btn"
              onClick={() => {
                const target = menuTrack;
                setMenuTrackId(null);
                onToggleFavorite(target);
              }}
            >
              <Heart size={18} fill={menuTrack.isFavorite ? 'currentColor' : 'none'} />
              <span>
                {menuTrack.isFavorite
                  ? locale === 'en'
                    ? 'Remove from Favorites'
                    : '取消我的最愛'
                  : locale === 'en'
                    ? 'Add to Favorites'
                    : '加入我的最愛'}
              </span>
            </button>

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
                <span>{locale === 'en' ? 'Play Next' : '插播為下一首 (Play Next)'}</span>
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
              <span>{locale === 'en' ? 'Add to Playlist' : '加入自訂歌單'}</span>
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
              <span>{locale === 'en' ? 'Edit Title / Artist / Tags' : '編輯歌名／創作者／語言分類'}</span>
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
                  <span>{locale === 'en' ? 'Move Up in Playlist' : '在歌單中上移一首'}</span>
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
                  <span>{locale === 'en' ? 'Move Down in Playlist' : '在歌單中下移一首'}</span>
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
              <span>
                {isInsidePlaylist
                  ? locale === 'en'
                    ? 'Remove from Playlist'
                    : '從此歌單移除'
                  : locale === 'en'
                    ? 'Delete from Local Library'
                    : '從本機曲庫刪除此歌'}
              </span>
            </button>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
