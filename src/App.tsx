import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowLeft,
  ArrowUpAZ,
  CheckCircle2,
  Download,
  Edit3,
  FileAudio,
  FolderOpen,
  Globe,
  Heart,
  ListMusic,
  Music2,
  Play,
  Plus,
  Search,
  Settings,
  Shuffle,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import {
  AddToPlaylistModal,
  PlaylistFormModal,
  StorageSettingsModal,
  TrackEditModal,
} from './components/Modals';
import { PlayerBar } from './components/PlayerBar';
import { ArtistCategoryGrid, LanguageCategoryGrid } from './components/SmartCategoryGrid';
import { SortableTrackList } from './components/SortableTrackList';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { LocalMusicRepository } from './repositories/LocalMusicRepository';
import {
  LANGUAGE_LABELS,
  NavigationTab,
  Playlist,
  SongLanguage,
  SortField,
  SortOrder,
  Track,
} from './types/music';
import { splitCreators } from './utils/classifier';
import { createDemoAudioFiles } from './utils/demoTracks';
import { formatDuration } from './utils/formatters';
import { buildShuffledOrder, filterTracksByQuery, sortTracks } from './utils/sorter';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const repository = new LocalMusicRepository();

export const App: React.FC = () => {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavigationTab>({ kind: 'all' });
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('addedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  // 匯入進度與提示通知
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isDragOverWindow, setIsDragOverWindow] = useState(false);

  // 彈窗狀態
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [renamingPlaylist, setRenamingPlaylist] = useState<Playlist | null>(null);
  const [addingTrackToPlaylist, setAddingTrackToPlaylist] = useState<Track | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // PWA 安裝提示事件 (Windows Edge/Chrome & Android Chrome)
  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const reloadData = useCallback(async () => {
    await repository.init();
    const [loadedTracks, loadedPlaylists] = await Promise.all([
      repository.getAllTracks(),
      repository.getAllPlaylists(),
    ]);
    setTracks(loadedTracks);
    setPlaylists(loadedPlaylists);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void reloadData();
  }, [reloadData]);

  // 監聽 PWA 安裝事件
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleTrackPlayed = useCallback(async (trackId: string) => {
    setTracks((prev) =>
      prev.map((t) =>
        t.id === trackId
          ? { ...t, playCount: t.playCount + 1, lastPlayedAt: Date.now() }
          : t
      )
    );
    const existing = (await repository.getAllTracks()).find((t) => t.id === trackId);
    if (existing) {
      await repository.updateTrackMetadata(trackId, {
        playCount: existing.playCount + 1,
        lastPlayedAt: Date.now(),
      });
    }
  }, []);

  const player = useAudioPlayer({
    repository,
    allTracks: tracks,
    onTrackPlayed: (id) => void handleTrackPlayed(id),
  });

  // 切換至自訂歌單時，預設自動切為「自訂歌單順序 (custom)」；離開歌單則切回屬性排序
  const switchTab = useCallback(
    (nextTab: NavigationTab) => {
      setActiveTab(nextTab);
      if (nextTab.kind === 'playlist') {
        setSortField('custom');
        setSortOrder('asc');
      } else if (sortField === 'custom') {
        setSortField('title');
        setSortOrder('asc');
      }
    },
    [sortField]
  );

  // 檔案匯入處理
  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;

      setImportProgress({ done: 0, total: arr.length });
      try {
        const result = await repository.importFiles(arr, (done, total) => {
          setImportProgress({ done, total });
        });
        await reloadData();
        if (result.added.length > 0) {
          showToast(
            `成功匯入 ${result.added.length} 首音檔（已完成創作者與語言智慧分類）` +
              (result.skipped > 0 ? `，略過 ${result.skipped} 首重複檔案` : '')
          );
        } else if (result.skipped > 0) {
          showToast(`所選的 ${result.skipped} 首音檔皆已在曲庫中`);
        } else {
          showToast('未偵測到支援的音訊檔案');
        }
      } finally {
        setImportProgress(null);
      }
    },
    [reloadData, showToast]
  );

  const handleLoadDemoTracks = useCallback(async () => {
    const demoFiles = createDemoAudioFiles();
    await handleImportFiles(demoFiles);
  }, [handleImportFiles]);

  // 取得目前檢視下的原始曲目集合
  const activePlaylist = useMemo(() => {
    if (activeTab.kind !== 'playlist') return null;
    return playlists.find((p) => p.id === activeTab.playlistId) ?? null;
  }, [activeTab, playlists]);

  const baseViewTracks = useMemo(() => {
    const trackMap = new Map(tracks.map((t) => [t.id, t]));

    switch (activeTab.kind) {
      case 'all':
        return tracks;
      case 'favorites':
        return tracks.filter((t) => t.isFavorite);
      case 'artists':
        if (!activeTab.selectedArtist) return tracks;
        return tracks.filter((t) =>
          splitCreators(t.artist).includes(activeTab.selectedArtist!)
        );
      case 'languages':
        if (!activeTab.selectedLanguage) return tracks;
        return tracks.filter((t) => t.language === activeTab.selectedLanguage);
      case 'playlist': {
        if (!activePlaylist) return [];
        return activePlaylist.trackIds
          .map((id) => trackMap.get(id))
          .filter((t): t is Track => Boolean(t));
      }
    }
  }, [activePlaylist, activeTab, tracks]);

  const displayedTracks = useMemo(() => {
    const filtered = filterTracksByQuery(baseViewTracks, searchQuery);
    return sortTracks(filtered, sortField, sortOrder);
  }, [baseViewTracks, searchQuery, sortField, sortOrder]);

  // 是否允許在目前列表直接拖曳改順序（位於自訂歌單、自訂排序模式且無搜尋過濾時）
  const canCustomReorder =
    activeTab.kind === 'playlist' &&
    Boolean(activePlaylist) &&
    sortField === 'custom' &&
    sortOrder === 'asc' &&
    !searchQuery.trim();

  // 自訂歌單拖曳重新排序儲存
  const handleReorderPlaylistTracks = useCallback(
    async (newTrackIds: string[]) => {
      if (!activePlaylist) return;
      const updated: Playlist = {
        ...activePlaylist,
        trackIds: newTrackIds,
        updatedAt: Date.now(),
      };
      setPlaylists((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      await repository.savePlaylist(updated);
      player.syncQueueOrder(newTrackIds);
    },
    [activePlaylist, player]
  );

  // 若在歌單內套用了其他排序（例如依名稱或日期），可一鍵將該排序存為新的自訂順序
  const handleApplyCurrentSortToPlaylist = useCallback(async () => {
    if (!activePlaylist) return;
    const newOrderIds = displayedTracks.map((t) => t.id);
    // 保留未顯示於搜尋結果的曲目於末尾
    const missingIds = activePlaylist.trackIds.filter((id) => !newOrderIds.includes(id));
    const merged = [...newOrderIds, ...missingIds];
    await handleReorderPlaylistTracks(merged);
    setSortField('custom');
    setSortOrder('asc');
    showToast('已將目前排序儲存為歌單的自訂順序');
  }, [activePlaylist, displayedTracks, handleReorderPlaylistTracks, showToast]);

  const handleToggleFavorite = useCallback(async (track: Track) => {
    const nextVal = !track.isFavorite;
    setTracks((prev) =>
      prev.map((t) => (t.id === track.id ? { ...t, isFavorite: nextVal } : t))
    );
    await repository.updateTrackMetadata(track.id, { isFavorite: nextVal });
  }, []);

  const handleSaveTrackEdit = useCallback(
    async (
      trackId: string,
      patch: { title: string; artist: string; album: string; language: SongLanguage }
    ) => {
      const updated = await repository.updateTrackMetadata(trackId, {
        ...patch,
        isArtistManual: true,
        isLanguageManual: true,
      });
      if (updated) {
        setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
        showToast('已更新歌曲資訊與分類標籤');
      }
    },
    [showToast]
  );

  const handleCreateOrRenamePlaylist = useCallback(
    async (name: string, description: string) => {
      if (renamingPlaylist) {
        const updated: Playlist = {
          ...renamingPlaylist,
          name,
          description,
          updatedAt: Date.now(),
        };
        await repository.savePlaylist(updated);
        setPlaylists((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setRenamingPlaylist(null);
        showToast(`已更新歌單「${name}」`);
      } else {
        const created: Playlist = {
          id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name,
          description,
          trackIds: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await repository.savePlaylist(created);
        setPlaylists((prev) => [...prev, created]);
        switchTab({ kind: 'playlist', playlistId: created.id });
        showToast(`已建立自訂歌單「${name}」`);
      }
    },
    [renamingPlaylist, showToast, switchTab]
  );

  const handleDeletePlaylist = useCallback(
    async (pl: Playlist) => {
      await repository.deletePlaylist(pl.id);
      setPlaylists((prev) => prev.filter((p) => p.id !== pl.id));
      if (activeTab.kind === 'playlist' && activeTab.playlistId === pl.id) {
        switchTab({ kind: 'all' });
      }
      showToast(`已刪除歌單「${pl.name}」`);
    },
    [activeTab, showToast, switchTab]
  );

  const handleToggleTrackInPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      const exists = target.trackIds.includes(trackId);
      const updated: Playlist = {
        ...target,
        trackIds: exists
          ? target.trackIds.filter((id) => id !== trackId)
          : [...target.trackIds, trackId],
        updatedAt: Date.now(),
      };
      await repository.savePlaylist(updated);
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      showToast(exists ? `已從「${target.name}」移除` : `已加入歌單「${target.name}」`);
    },
    [playlists, showToast]
  );

  const handleQuickCreatePlaylistAndAdd = useCallback(
    async (name: string, trackId: string) => {
      const created: Playlist = {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        trackIds: [trackId],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await repository.savePlaylist(created);
      setPlaylists((prev) => [...prev, created]);
      showToast(`已建立歌單「${name}」並加入歌曲`);
    },
    [showToast]
  );

  const handleRemoveOrDeleteTrack = useCallback(
    async (track: Track) => {
      if (activeTab.kind === 'playlist' && activePlaylist) {
        await handleToggleTrackInPlaylist(activePlaylist.id, track.id);
      } else {
        await repository.deleteTrack(track.id);
        await reloadData();
        showToast(`已從本機曲庫移除「${track.title}」`);
      }
    },
    [activePlaylist, activeTab.kind, handleToggleTrackInPlaylist, reloadData, showToast]
  );

  // 備份匯出與匯入
  const handleExportBackup = useCallback(async () => {
    const json = await repository.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `musebox-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已匯出歌單與智慧分類設定備份');
  }, [showToast]);

  const handleImportBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const res = await repository.importBackupJson(text);
        await reloadData();
        showToast(
          `備份還原完成：載入 ${res.playlistsImported} 個歌單、更新 ${res.tracksUpdated} 首曲目設定`
        );
      } catch {
        showToast('備份檔案格式不正確，無法匯入');
      }
    },
    [reloadData, showToast]
  );

  // 計算標題與麵包屑
  const viewHeaderInfo = useMemo(() => {
    switch (activeTab.kind) {
      case 'all':
        return { title: '全部本機音樂', subtitle: `共 ${tracks.length} 首歌曲` };
      case 'favorites':
        return {
          title: '我的最愛歌曲',
          subtitle: `共 ${baseViewTracks.length} 首收藏曲目`,
        };
      case 'artists':
        if (activeTab.selectedArtist) {
          return {
            title: activeTab.selectedArtist,
            subtitle: `創作者專屬分類 · ${baseViewTracks.length} 首歌曲`,
            backAction: () => setActiveTab({ kind: 'artists' }),
          };
        }
        return {
          title: '智慧分類：依創作者',
          subtitle: '自動從音檔標籤與檔名規則提取歌手與演出者',
        };
      case 'languages':
        if (activeTab.selectedLanguage) {
          return {
            title: `${LANGUAGE_LABELS[activeTab.selectedLanguage]}歌曲`,
            subtitle: `語言智慧分類 · ${baseViewTracks.length} 首歌曲`,
            backAction: () => setActiveTab({ kind: 'languages' }),
          };
        }
        return {
          title: '智慧分類：依語言',
          subtitle: '自動辨識華語、日語、韓語、英語與純音樂曲目',
        };
      case 'playlist':
        return {
          title: activePlaylist?.name ?? '自訂歌單',
          subtitle:
            activePlaylist?.description ||
            `自訂順序歌單 · ${baseViewTracks.length} 首歌曲（可直接拖曳或按上下鍵調整順序）`,
        };
    }
  }, [activePlaylist, activeTab, baseViewTracks.length, tracks.length]);

  const isShowingCategoryCards =
    (activeTab.kind === 'artists' && !activeTab.selectedArtist) ||
    (activeTab.kind === 'languages' && !activeTab.selectedLanguage);

  const totalDisplayedDuration = useMemo(
    () => displayedTracks.reduce((sum, t) => sum + t.duration, 0),
    [displayedTracks]
  );

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOverWindow(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDragOverWindow(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOverWindow(false);
        if (e.dataTransfer.files?.length) {
          void handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* 拖放音檔全畫面提示層 */}
      {isDragOverWindow && (
        <div className="dropzone-overlay">
          <div className="dropzone-box">
            <FileAudio size={44} />
            <h2>放開滑鼠即可匯入本機音樂檔案</h2>
            <p>自動解析歌曲長度、日期，並完成創作者與語言分類</p>
          </div>
        </div>
      )}

      {/* 隱藏的檔案與資料夾選擇器 */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.webm"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void handleImportFiles(e.target.files);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        hidden
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          if (e.target.files) void handleImportFiles(e.target.files);
          e.currentTarget.value = '';
        }}
      />

      {/* 左側導覽側邊欄 (Windows 桌面版常駐) */}
      <aside className="app-sidebar" aria-label="主選單與自訂歌單">
        <div className="brand-header">
          <div className="brand-logo">
            <Music2 size={22} />
          </div>
          <div>
            <div className="brand-name">MuseBox</div>
            <div className="brand-tag">個人本機音樂播放器</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">音樂庫</div>
          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'all' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'all' })}
          >
            <Music2 size={18} />
            <span>全部歌曲</span>
            <span className="nav-count">{tracks.length}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'favorites' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'favorites' })}
          >
            <Heart size={18} />
            <span>我的最愛</span>
            <span className="nav-count">{tracks.filter((t) => t.isFavorite).length}</span>
          </button>

          <div className="nav-section-label">
            <Sparkles size={13} />
            智慧分類
          </div>
          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'artists' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'artists' })}
          >
            <User size={18} />
            <span>依創作者分類</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'languages' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'languages' })}
          >
            <Globe size={18} />
            <span>依語言分類</span>
          </button>

          <div className="nav-section-header">
            <span className="nav-section-label">自訂順序歌單</span>
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={() => {
                setRenamingPlaylist(null);
                setPlaylistModalOpen(true);
              }}
              aria-label="建立新歌單"
              title="建立新歌單"
            >
              <Plus size={16} />
            </button>
          </div>

          <div className="sidebar-playlists">
            {playlists.length === 0 ? (
              <p className="sidebar-empty-hint">點擊右上「＋」建立可自由拖曳順序的個人歌單</p>
            ) : (
              playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  className={`nav-item ${
                    activeTab.kind === 'playlist' && activeTab.playlistId === pl.id
                      ? 'is-active'
                      : ''
                  }`}
                  onClick={() => switchTab({ kind: 'playlist', playlistId: pl.id })}
                >
                  <ListMusic size={17} />
                  <span className="truncate-text">{pl.name}</span>
                  <span className="nav-count">{pl.trackIds.length}</span>
                </button>
              ))
            )}
          </div>
        </nav>

        <div className="sidebar-footer">
          {installPromptEvent && (
            <button
              type="button"
              className="btn btn-secondary full-width"
              onClick={async () => {
                await installPromptEvent.prompt();
                setInstallPromptEvent(null);
              }}
            >
              <Download size={16} />
              安裝為獨立桌面/手機 App
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost full-width"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
            儲存模式與備份設定
          </button>
        </div>
      </aside>

      {/* 主內容區 */}
      <main className="app-main">
        {/* 頂部工具與匯入列 */}
        <header className="top-bar">
          <div className="search-box">
            <Search size={17} className="search-icon" />
            <input
              type="search"
              placeholder="搜尋歌名、創作者、專輯或語言（如：日語、周杰倫）..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="搜尋音樂庫"
            />
          </div>

          <div className="import-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileAudio size={17} />
              <span>匯入音檔</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary desktop-only"
              onClick={() => folderInputRef.current?.click()}
              title="一次選取電腦整個音樂資料夾"
            >
              <FolderOpen size={17} />
              <span>匯入資料夾</span>
            </button>

            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={() => setSettingsOpen(true)}
              aria-label="儲存模式與備份設定"
            >
              <Settings size={19} />
            </button>
          </div>
        </header>

        {/* Android 行動版歌單快捷橫向切換列 */}
        <div className="mobile-playlist-strip mobile-only">
          <button
            type="button"
            className={`pill-chip ${activeTab.kind === 'favorites' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'favorites' })}
          >
            <Heart size={13} />
            最愛 ({tracks.filter((t) => t.isFavorite).length})
          </button>
          {playlists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              className={`pill-chip ${
                activeTab.kind === 'playlist' && activeTab.playlistId === pl.id
                  ? 'is-active'
                  : ''
              }`}
              onClick={() => switchTab({ kind: 'playlist', playlistId: pl.id })}
            >
              <ListMusic size={13} />
              {pl.name} ({pl.trackIds.length})
            </button>
          ))}
          <button
            type="button"
            className="pill-chip pill-chip--add"
            onClick={() => {
              setRenamingPlaylist(null);
              setPlaylistModalOpen(true);
            }}
          >
            <Plus size={13} />
            新歌單
          </button>
        </div>

        {/* 匯入進度橫幅 */}
        {importProgress && (
          <div className="import-banner" role="status">
            <span>
              正在解析本機音檔與智慧分類（{importProgress.done} / {importProgress.total}）...
            </span>
          </div>
        )}

        {/* 檢視區標題與播放／排序控制列 */}
        <section className="content-section">
          <div className="view-hero">
            <div className="view-hero-left">
              {viewHeaderInfo.backAction && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm back-btn"
                  onClick={viewHeaderInfo.backAction}
                >
                  <ArrowLeft size={16} />
                  返回分類總覽
                </button>
              )}
              <div className="view-title-row">
                <h1 className="view-title">{viewHeaderInfo.title}</h1>
                {activePlaylist && (
                  <div className="playlist-manage-btns">
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm"
                      onClick={() => {
                        setRenamingPlaylist(activePlaylist);
                        setPlaylistModalOpen(true);
                      }}
                      aria-label="重新命名歌單"
                      title="重新命名歌單"
                    >
                      <Edit3 size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm danger-hover"
                      onClick={() => void handleDeletePlaylist(activePlaylist)}
                      aria-label="刪除此歌單"
                      title="刪除此歌單"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
              <p className="view-subtitle">
                {viewHeaderInfo.subtitle}
                {!isShowingCategoryCards && displayedTracks.length > 0 && (
                  <> · 總長度 {formatDuration(totalDisplayedDuration)}</>
                )}
              </p>
            </div>

            {!isShowingCategoryCards && displayedTracks.length > 0 && (
              <div className="view-hero-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    player.playTrackFromList(
                      displayedTracks[0].id,
                      displayedTracks.map((t) => t.id)
                    )
                  }
                >
                  <Play size={16} className="play-offset" />
                  播放全部
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    const ids = displayedTracks.map((t) => t.id);
                    const shuffled = buildShuffledOrder(ids);
                    if (!player.isShuffle) {
                      player.toggleShuffle();
                    }
                    player.playTrackFromList(shuffled[0], ids);
                  }}
                >
                  <Shuffle size={16} />
                  隨機播放
                </button>
              </div>
            )}
          </div>

          {/* 檔案排序控制列 */}
          {!isShowingCategoryCards && baseViewTracks.length > 0 && (
            <div className="sort-toolbar">
              <div className="sort-controls">
                <label htmlFor="sort-select" className="sort-label">
                  排序方式：
                </label>
                <select
                  id="sort-select"
                  className="sort-select"
                  value={sortField}
                  onChange={(e) => setSortField(e.target.value as SortField)}
                >
                  {activeTab.kind === 'playlist' && (
                    <option value="custom">自訂歌單順序（支援拖曳調序）</option>
                  )}
                  <option value="title">檔案／歌曲名稱</option>
                  <option value="fileDate">檔案建立／修改日期</option>
                  <option value="duration">歌曲長度</option>
                  <option value="artist">創作者（歌手）</option>
                  <option value="language">語言分類</option>
                  <option value="addedAt">加入曲庫時間</option>
                  <option value="playCount">個人播放次數</option>
                </select>

                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                  }
                  title={sortOrder === 'asc' ? '目前為升冪排序，點擊切換降冪' : '目前為降冪排序，點擊切換升冪'}
                >
                  {sortOrder === 'asc' ? <ArrowDownAZ size={16} /> : <ArrowUpAZ size={16} />}
                  <span>{sortOrder === 'asc' ? '正序' : '倒序'}</span>
                </button>
              </div>

              {activeTab.kind === 'playlist' && sortField !== 'custom' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleApplyCurrentSortToPlaylist()}
                >
                  套用此排序作為歌單新順序
                </button>
              )}
            </div>
          )}

          {/* 主列表或智慧分類卡片 */}
          {isLoading ? (
            <div className="empty-state">
              <p>正在載入本機音樂庫...</p>
            </div>
          ) : tracks.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon-circle">
                <Music2 size={36} />
              </div>
              <h2>歡迎使用你的個人專屬音樂播放器</h2>
              <p>
                支援 Windows 電腦與 Android 手機本機音檔（MP3 / FLAC / WAV / M4A / OGG）。
                匯入後會自動解析長度、日期，並依<strong>創作者</strong>與<strong>語言</strong>自動分類！
              </p>
              <div className="empty-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileAudio size={18} />
                  選擇本機音樂檔案
                </button>
                <button
                  type="button"
                  className="btn btn-secondary desktop-only"
                  onClick={() => folderInputRef.current?.click()}
                >
                  <FolderOpen size={18} />
                  匯入整個音樂資料夾
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void handleLoadDemoTracks()}
                >
                  <Sparkles size={18} />
                  一鍵載入 5 首多語系範例曲目（立即體驗功能）
                </button>
              </div>
            </div>
          ) : isShowingCategoryCards ? (
            activeTab.kind === 'artists' ? (
              <ArtistCategoryGrid
                tracks={filterTracksByQuery(tracks, searchQuery)}
                onSelectArtist={(artist) =>
                  setActiveTab({ kind: 'artists', selectedArtist: artist })
                }
                onPlayArtistAll={(_artist, trackIds) => {
                  if (trackIds.length > 0) {
                    player.playTrackFromList(trackIds[0], trackIds);
                  }
                }}
              />
            ) : (
              <LanguageCategoryGrid
                tracks={filterTracksByQuery(tracks, searchQuery)}
                onSelectLanguage={(lang) =>
                  setActiveTab({ kind: 'languages', selectedLanguage: lang })
                }
                onPlayLanguageAll={(_lang, trackIds) => {
                  if (trackIds.length > 0) {
                    player.playTrackFromList(trackIds[0], trackIds);
                  }
                }}
              />
            )
          ) : displayedTracks.length === 0 ? (
            <div className="empty-state empty-state--compact">
              <h3>此列表中尚無符合的歌曲</h3>
              <p>
                {activeTab.kind === 'playlist'
                  ? '可從「全部歌曲」點擊任一首歌右側的「加入歌單」圖示，將喜歡的音樂排進此歌單！'
                  : '請嘗試清除搜尋關鍵字或匯入更多音檔。'}
              </p>
            </div>
          ) : (
            <SortableTrackList
              tracks={displayedTracks}
              currentTrackId={player.currentTrackId}
              isPlaying={player.isPlaying}
              allowCustomReorder={canCustomReorder}
              isInsidePlaylist={activeTab.kind === 'playlist'}
              onPlayTrack={(id) =>
                player.playTrackFromList(
                  id,
                  displayedTracks.map((t) => t.id)
                )
              }
              onTogglePlayPause={() => void player.togglePlayPause()}
              onReorder={(newIds) => void handleReorderPlaylistTracks(newIds)}
              onToggleFavorite={(t) => void handleToggleFavorite(t)}
              onAddToPlaylist={(t) => setAddingTrackToPlaylist(t)}
              onEditTrack={(t) => setEditingTrack(t)}
              onRemoveTrack={(t) => void handleRemoveOrDeleteTrack(t)}
              onSelectArtist={(artist) =>
                switchTab({ kind: 'artists', selectedArtist: artist })
              }
            />
          )}
        </section>
      </main>

      {/* 底部常駐音樂播放控制列 */}
      <PlayerBar
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        duration={player.duration}
        repeatMode={player.repeatMode}
        isShuffle={player.isShuffle}
        volume={player.volume}
        isMuted={player.isMuted}
        onTogglePlayPause={() => void player.togglePlayPause()}
        onSeekTo={player.seekTo}
        onSeekBy={player.seekBy}
        onPrev={player.playPrev}
        onNext={() => player.playNext(false)}
        onCycleRepeat={player.cycleRepeatMode}
        onToggleShuffle={player.toggleShuffle}
        onVolumeChange={player.setVolume}
        onToggleMute={player.toggleMute}
        onToggleFavorite={(t) => void handleToggleFavorite(t)}
        onSelectArtist={(artist) => switchTab({ kind: 'artists', selectedArtist: artist })}
      />

      {/* Android 手機底部拇指導覽列 */}
      <nav className="mobile-bottom-nav mobile-only" aria-label="行動版主導覽">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab.kind === 'all' ? 'is-active' : ''}`}
          onClick={() => switchTab({ kind: 'all' })}
        >
          <Music2 size={20} />
          <span>全部音樂</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab.kind === 'artists' ? 'is-active' : ''}`}
          onClick={() => switchTab({ kind: 'artists' })}
        >
          <User size={20} />
          <span>創作者</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab.kind === 'languages' ? 'is-active' : ''}`}
          onClick={() => switchTab({ kind: 'languages' })}
        >
          <Globe size={20} />
          <span>語言分類</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab.kind === 'playlist' ? 'is-active' : ''}`}
          onClick={() => {
            if (playlists.length > 0) {
              switchTab({ kind: 'playlist', playlistId: playlists[0].id });
            } else {
              setRenamingPlaylist(null);
              setPlaylistModalOpen(true);
            }
          }}
        >
          <ListMusic size={20} />
          <span>自訂歌單</span>
        </button>
      </nav>

      {/* 輕量狀態提示 Toast */}
      {toastMsg && (
        <div className="toast-banner" role="status" aria-live="polite">
          <CheckCircle2 size={16} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* 彈窗組 */}
      <TrackEditModal
        track={editingTrack}
        onClose={() => setEditingTrack(null)}
        onSave={handleSaveTrackEdit}
      />

      <PlaylistFormModal
        isOpen={playlistModalOpen}
        editingPlaylist={renamingPlaylist}
        onClose={() => {
          setPlaylistModalOpen(false);
          setRenamingPlaylist(null);
        }}
        onSubmit={handleCreateOrRenamePlaylist}
      />

      <AddToPlaylistModal
        track={addingTrackToPlaylist}
        playlists={playlists}
        onClose={() => setAddingTrackToPlaylist(null)}
        onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
        onQuickCreateAndAdd={handleQuickCreatePlaylistAndAdd}
      />

      <StorageSettingsModal
        isOpen={settingsOpen}
        trackCount={tracks.length}
        playlistCount={playlists.length}
        onClose={() => setSettingsOpen(false)}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onClearAll={async () => {
          await repository.clearAllLocalData();
          await reloadData();
          showToast('已清空本機匯入曲庫與歌單');
        }}
      />
    </div>
  );
};
