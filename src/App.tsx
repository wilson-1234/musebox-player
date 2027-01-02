import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BarChart3,
  ArrowDownAZ,
  ArrowLeft,
  ArrowUpAZ,
  CheckCircle2,
  ChevronDown,
  CheckSquare,
  Clock,
  Download,
  Edit3,
  Files,
  Flame,
  Flower2,
  Folder,
  FolderOpen,
  Globe,
  Heart,
  Leaf,
  ListEnd,
  ListMusic,
  ListPlus,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shuffle,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Tags,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { EqualizerModal } from './components/EqualizerModal';
import { LyricsModal, LyricsPackImportButton } from './components/LyricsModal';
import {
  APP_VERSION,
  AddToPlaylistModal,
  BulkImportModal,
  PlaylistFormModal,
  StorageSettingsModal,
  TrackEditModal,
} from './components/Modals';
import { PlayerBar } from './components/PlayerBar';
import { QueueModal } from './components/QueueModal';
import {
  ArtistCategoryGrid,
  FolderCategoryGrid,
  GenreCategoryGrid,
  LanguageCategoryGrid,
  SeasonCategoryGrid,
} from './components/SmartCategoryGrid';
import { SortableTrackList } from './components/SortableTrackList';
import {
  applyBatchSeason,
  applyTagFilter,
  BatchSeasonModal,
  BatchSeasonPatch,
  BatchTagModal,
  BatchTagPatch,
  LibraryInsights,
  TagFilter,
  TagFilterBar,
} from './components/TagTools';
import { applySongTags, countUntaggedTracks, getCurrentSeason, loadTagPack, TagPack } from './utils/songTags';
import { loadTagModel, TagModel } from './utils/tagModel';
import { useI18n } from './utils/i18n';
import { VersionPill } from './components/VersionPill';
import { SimplePlayer } from './components/SimplePlayer';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { IMusicRepository, ImportResult } from './repositories/IMusicRepository';
import { LocalMusicRepository } from './repositories/LocalMusicRepository';
import { RemoteStreamRepository } from './repositories/RemoteStreamRepository';
import {
  GENRE_EMOJI,
  GENRE_LABELS,
  LANGUAGE_LABELS,
  ListDensity,
  NavigationTab,
  Playlist,
  SEASON_EMOJI,
  SongGenre,
  SongLanguage,
  SongSeason,
  SortField,
  SortOrder,
  StorageSourceType,
  ThemeMode,
  Track,
  V3_PLAYLIST_ID,
} from './types/music';
import {
  pickAudioHandlesFast,
  scanDirectoryHandlesFast,
  scanExistingDirectoryHandleFast,
  supportsNativeDirectoryPicker,
  supportsNativeFilePicker,
} from './utils/audioParser';
import { splitCreators } from './utils/classifier';
import { createDemoAudioFiles } from './utils/demoTracks';
import { buildShuffledOrder, filterTracksByQuery, sortTracks } from './utils/sorter';
import { mountZipAudioArchiveFast } from './utils/zipExtractor';
import {
  applyDynamicPalette,
  buildDynamicPaletteFromSeed,
  extractDynamicPaletteFromCover,
} from './utils/colorExtractor';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const WEBKIT_FOLDER_INPUT_ID = 'musebox-webkit-folder-input';
const BATCH_INPUT_ID = 'musebox-batch-file-input';
const AUDIO_INPUT_ID = 'musebox-audio-file-input';
const ZIP_INPUT_ID = 'musebox-zip-file-input';

/** 是否要在開啟 App 時自動連回音樂主機 */
const REMOTE_ACTIVE_KEY = 'echo_remote_active';
/** 上次停在隱藏播放器時，重開 App 仍停在那裡 */
const SIMPLE_VIEW_KEY = 'echo_simple_view';
const HIDDEN_PLAYLIST_NAME = '隱藏播放器歌單';

const localRepository = new LocalMusicRepository();

const SEASON_ICONS = { spring: Flower2, summer: Sun, autumn: Leaf, winter: Snowflake };


/** v1.20：收合工具列上顯示目前排序的精簡標籤 */
const SORT_FIELD_SHORT_LABELS: Record<SortField, string> = {
  custom: '自訂順序',
  title: '名稱',
  fileDate: '修改日期',
  artist: '歌手',
  language: '語言',
  addedAt: '加入時間',
  duration: '長度',
  playCount: '播放次數',
};

export const App: React.FC = () => {
  const { locale, toggleLocale, t, langLabel, genreLabel, seasonLabel } = useI18n();
  const SeasonIcon = SEASON_ICONS[getCurrentSeason()];
  const [storageMode, setStorageMode] = useState<StorageSourceType>('local');
  const [remoteServerUrl, setRemoteServerUrl] = useState<string>(
    () => localStorage.getItem('musebox_remote_url') || ''
  );
  const [repository, setRepository] = useState<IMusicRepository>(localRepository);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('musebox_theme');
    return saved === 'daylight' || saved === 'cream' || saved === 'matcha' || saved === 'sakura'
      ? saved
      : 'daylight';
  });

  const [dynamicAccentEnabled, setDynamicAccentEnabled] = useState<boolean>(
    () => localStorage.getItem('musebox_dynamic_accent') !== 'false'
  );

  const [listDensity, setListDensity] = useState<ListDensity>(() => {
    const saved = localStorage.getItem('musebox_list_density');
    return saved === 'compact' || saved === 'standard' || saved === 'comfortable'
      ? saved
      : 'compact';
  });

  useEffect(() => {
    localStorage.setItem('musebox_list_density', listDensity);
  }, [listDensity]);

  // v1.20：清單上方「排序與顯示」工具列可收縮，預設收起以保持版面整潔（記住使用者上次的選擇）
  const [isSortToolbarOpen, setIsSortToolbarOpen] = useState<boolean>(
    () => localStorage.getItem('musebox_sort_toolbar_open') === '1'
  );

  useEffect(() => {
    localStorage.setItem('musebox_sort_toolbar_open', isSortToolbarOpen ? '1' : '0');
  }, [isSortToolbarOpen]);

  const [rawTracks, setTracks] = useState<Track[]>([]);
  const rawTracksRef = useRef(rawTracks);
  rawTracksRef.current = rawTracks;
  // v1.23：AI 語言／風格標籤檔（public/echo-tags.json），作為顯示層套用，不覆蓋手動設定
  const [tagPack, setTagPack] = useState<TagPack | null>(null);
  const [tagPackReady, setTagPackReady] = useState(false);
  useEffect(() => {
    let alive = true;
    loadTagPack().then((pack) => {
      if (alive) {
        setTagPack(pack);
        setTagPackReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);
  // v1.24：有標籤檔沒收錄的新歌時，才載入「AI 標註訓練出的貝氏分類器」
  const [tagModel, setTagModel] = useState<TagModel | null>(null);
  const needsTagModel = useMemo(
    () => tagPackReady && countUntaggedTracks(rawTracks, tagPack) > 0,
    [rawTracks, tagPack, tagPackReady]
  );
  useEffect(() => {
    if (!needsTagModel || tagModel) return;
    let alive = true;
    loadTagModel().then((m) => {
      if (alive && m) setTagModel(m);
    });
    return () => {
      alive = false;
    };
  }, [needsTagModel, tagModel]);
  const tracks = useMemo(
    () => applySongTags(rawTracks, tagPack, tagModel),
    [rawTracks, tagPack, tagModel]
  );
  // v1.24：列表快速篩選（語言＋風格）與多選批次設定標籤
  const [tagFilter, setTagFilter] = useState<TagFilter>({});
  const [isBatchTagOpen, setIsBatchTagOpen] = useState(false);
  const [isBatchSeasonOpen, setIsBatchSeasonOpen] = useState(false);
  const [savedPlaylists, setPlaylists] = useState<Playlist[]>([]);
  // v3：「隱藏播放器歌單」固定排第一；還沒存過之前先放一份空的，讓使用者可以直接加歌
  const playlists = useMemo<Playlist[]>(() => {
    const v3 = savedPlaylists.find((p) => p.id === V3_PLAYLIST_ID) ?? {
      id: V3_PLAYLIST_ID,
      name: HIDDEN_PLAYLIST_NAME,
      description: '加入歌曲後，隱藏播放器就只會播放這份歌單',
      trackIds: [],
      createdAt: 1,
      updatedAt: 1,
    };
    // 早期版本存的預設名稱是「V3 歌單」，統一顯示成新名稱；使用者自己取的名字不動
    const named = v3.name === 'V3 歌單' ? { ...v3, name: HIDDEN_PLAYLIST_NAME } : v3;
    return [named, ...savedPlaylists.filter((p) => p.id !== V3_PLAYLIST_ID)];
  }, [savedPlaylists]);
  const [isLoading, setIsLoading] = useState(true);
  // v3：隱藏播放器，連點版本號 5 次與正常播放器互相切換
  const [isSimpleView, setIsSimpleView] = useState(
    () => localStorage.getItem(SIMPLE_VIEW_KEY) === '1'
  );

  const [activeTab, setActiveTab] = useState<NavigationTab>({ kind: 'all' });
  const [searchQuery, setSearchQuery] = useState('');
  // v1.20：預設排序改為「檔案修改日期、遞減」（最新的歌在最上面）
  const [sortField, setSortField] = useState<SortField>('fileDate');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  // Samsung Music 風格批次多選狀態
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(new Set());
  const [bulkAddTrackIds, setBulkAddTrackIds] = useState<string[]>([]);

  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    stageLabel?: string;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isDragOverWindow, setIsDragOverWindow] = useState(false);

  // 彈窗狀態
  const [bulkImportModalOpen, setBulkImportModalOpen] = useState(false);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [renamingPlaylist, setRenamingPlaylist] = useState<Playlist | null>(null);
  const [addingTrackToPlaylist, setAddingTrackToPlaylist] = useState<Track | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [equalizerOpen, setEqualizerOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  const [dateSyncProgress, setDateSyncProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [needsDateSyncPermission, setNeedsDateSyncPermission] = useState(false);
  /** v1.16：Android 滑掉 App 後資料夾權限被清空時顯示「一鍵恢復音樂庫存取」橫幅 */
  const [needsRootPermission, setNeedsRootPermission] = useState(false);
  const [isRestoringAccess, setIsRestoringAccess] = useState(false);
  /** v3.3.3：目前綁定的本機音樂資料夾名稱（存在時頂部按鈕直接一鍵重掃，不再開檔案總管） */
  const [boundFolderName, setBoundFolderName] = useState<string | null>(null);
  /** 重啟還原時因權限不足而暫停在播放列上的曲目，授權後自動續播 */
  const restoreWaitingPermissionRef = useRef(false);

  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);

  const hasNativeDirPicker = useMemo(() => supportsNativeDirectoryPicker(), []);

  // 套用主題至根節點並同步瀏覽器頂部狀態列顏色
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
    localStorage.setItem('musebox_theme', themeMode);
    const themeColors: Record<ThemeMode, string> = {
      daylight: '#f8fafc',
      cream: '#faf6f0',
      matcha: '#f2f8f5',
      sakura: '#fdf5f7',
    };
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeColors[themeMode]);
    }
  }, [themeMode]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 4500);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  /** 存歌單並更新畫面；主機連不上時提示並回傳 false */
  const commitPlaylist = useCallback(
    async (playlist: Playlist) => {
      try {
        await repository.savePlaylist(playlist);
      } catch {
        showToast('⚠️ 歌單沒有存成功，請確認音樂主機有開著');
        return false;
      }
      setPlaylists((prev) =>
        prev.some((p) => p.id === playlist.id)
          ? prev.map((p) => (p.id === playlist.id ? playlist : p))
          : [...prev, playlist]
      );
      return true;
    },
    [repository, showToast]
  );

  const reloadData = useCallback(async (repoToUse: IMusicRepository = repository) => {
    await repoToUse.init();
    const [loadedTracks, loadedPlaylists, savedDir] = await Promise.all([
      repoToUse.getAllTracks(),
      repoToUse.getAllPlaylists(),
      repoToUse.getSavedRootDirHandle ? repoToUse.getSavedRootDirHandle() : Promise.resolve(null),
    ]);
    setTracks(loadedTracks);
    setPlaylists(loadedPlaylists);
    setBoundFolderName(savedDir?.name ?? null);
    setIsLoading(false);
  }, [repository]);

  // v1.19：背景掃描同名 .lrc，讓歌曲列表能直接標示「有歌詞」（不跳授權視窗、不阻塞介面）
  const runSidecarLyricsScan = useCallback(
    async (toastDelayMs = 0) => {
      if (repository.mode !== 'local' || !repository.scanAllSidecarLyrics) return;
      try {
        const count = await repository.scanAllSidecarLyrics();
        if (count <= 0) return;
        const loaded = await repository.getAllTracks();
        setTracks(loaded);
        const msg = `🎤 已自動載入 ${count} 首歌的同名歌詞`;
        if (toastDelayMs > 0) window.setTimeout(() => showToast(msg), toastDelayMs);
        else showToast(msg);
      } catch {
        // 背景掃描失敗不影響使用
      }
    },
    [repository, showToast]
  );

  const triggerRealFileDateSync = useCallback(
    async (requestPermission: boolean) => {
      if (!repository.syncRealFileDates) return;
      try {
        const res = await repository.syncRealFileDates(
          (done, total) => setDateSyncProgress({ done, total }),
          (batch) => {
            const batchMap = new Map(batch.map((t) => [t.id, t]));
            setTracks((prev) => prev.map((t) => batchMap.get(t.id) ?? t));
          },
          requestPermission
        );
        setNeedsDateSyncPermission(res.needsPermission);
        if (res.syncedCount > 0 && requestPermission) {
          showToast(`已成功同步 ${res.syncedCount} 首歌曲的真實檔案日期！`);
        }
      } finally {
        setDateSyncProgress(null);
      }
    },
    [repository, showToast]
  );

  useEffect(() => {
    void (async () => {
      await reloadData(repository);
      if (repository.mode === 'local') {
        // v1.29：啟動時依改名對照表合併殘留的舊檔名曲目（不必重新掃描）
        if (repository.mergeRenamedGhostsFromMap) {
          const merged = await repository.mergeRenamedGhostsFromMap();
          if (merged > 0) {
            await reloadData(repository);
            showToast(`🔗 已把 ${merged} 首改名前的舊曲目合併到新檔名（收藏、歌單、播放次數都保留）`);
          }
        }
        void triggerRealFileDateSync(false);
        if (repository.getRootPermissionState) {
          const state = await repository.getRootPermissionState();
          setNeedsRootPermission(state === 'prompt');
        }
        void runSidecarLyricsScan();
      } else {
        setNeedsRootPermission(false);
      }
    })();
  }, [reloadData, repository, runSidecarLyricsScan, showToast, triggerRealFileDateSync]);

  // v1.14：若網頁直接由方案 A FastAPI 主機託管開啟（例如手機直連 http://IP:8000），自動切換為方案 A 串流模式
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const origin = window.location.origin;
    if (!origin.startsWith('http') || origin.includes('github.io')) return;

    let cancelled = false;
    void fetch(`${origin}/api/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.status === 'ok' && typeof data.trackCount === 'number') {
          const remote = new RemoteStreamRepository(origin);
          setRemoteServerUrl(origin);
          setStorageMode('remote');
          setRepository(remote);
          localStorage.setItem('musebox_remote_url', origin);
          showToast(`已自動連線方案 A 個人主機（${data.trackCount} 首曲目即時串流）`);
        }
      })
      .catch(() => {
        // 非方案 A 主機，維持本機方案 B 模式
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // v3：連著音樂主機時定期讀回歌單，別台裝置改了隱藏播放器歌單，這台就會跟著換
  useEffect(() => {
    if (repository.mode !== 'remote') return;
    let cancelled = false;
    let lastUnknownKey = '';
    const refresh = async () => {
      try {
        const latest = await repository.getAllPlaylists();
        if (cancelled) return;
        setPlaylists((prev) => (JSON.stringify(prev) === JSON.stringify(latest) ? prev : latest));
        // 歌單裡有這台還不認識的歌（主機剛加入的新檔案）才重新讀曲庫
        const known = new Set(rawTracksRef.current.map((t) => t.id));
        const v3 = latest.find((p) => p.id === V3_PLAYLIST_ID);
        const unknownKey = (v3?.trackIds ?? []).filter((id) => !known.has(id)).join();
        if (unknownKey && unknownKey !== lastUnknownKey) {
          const loaded = await repository.getAllTracks();
          if (!cancelled) setTracks(loaded);
        }
        lastUnknownKey = unknownKey;
      } catch {
        // 暫時連不上主機時維持目前歌單，下次再試
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(() => void refresh(), 5000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [repository]);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // 切換方案 B (本機) 與方案 A (遠端 Python 主機串流)
  const handleSwitchToLocalMode = useCallback(async () => {
    localStorage.removeItem(REMOTE_ACTIVE_KEY);
    setStorageMode('local');
    setRepository(localRepository);
    await reloadData(localRepository);
    showToast('已切換回方案 B：純本機檔案儲存模式');
  }, [reloadData, showToast]);

  const handleConnectRemoteServer = useCallback(
    async (url: string) => {
      try {
        const remote = new RemoteStreamRepository(url);
        await remote.init();
        localStorage.setItem('musebox_remote_url', url);
        localStorage.setItem(REMOTE_ACTIVE_KEY, '1');
        setRemoteServerUrl(url);
        setStorageMode('remote');
        setRepository(remote);
        await reloadData(remote);
        showToast(`已連線至方案 A 個人音樂主機：${url}`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? `無法連線主機：${err.message}`
            : '無法連線至個人音樂主機，請確認 server/main.py 已啟動'
        );
      }
    },
    [reloadData, showToast]
  );

  // v3：上次連著音樂主機，重開 App 後自動連回去
  useEffect(() => {
    const savedUrl = localStorage.getItem('musebox_remote_url');
    if (savedUrl && localStorage.getItem(REMOTE_ACTIVE_KEY) === '1') {
      void handleConnectRemoteServer(savedUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTrackPlayed = useCallback(
    async (trackId: string) => {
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
    },
    [repository]
  );

  const handleDurationResolved = useCallback(
    async (trackId: string, durationSec: number) => {
      setTracks((prev) =>
        prev.map((t) => (t.id === trackId ? { ...t, duration: durationSec } : t))
      );
      await repository.updateTrackMetadata(trackId, { duration: durationSec });
    },
    [repository]
  );

  const handleCoverResolved = useCallback(
    async (trackId: string, coverDataUrl: string) => {
      setTracks((prev) =>
        prev.map((t) => (t.id === trackId ? { ...t, coverDataUrl } : t))
      );
      await repository.updateTrackMetadata(trackId, { coverDataUrl });
    },
    [repository]
  );

  const handleTrackSourceMissing = useCallback(
    (track: Track | undefined) => {
      showToast(
        `需要重新授權讀取音檔「${track?.title || ''}」：請點右上角「＋ 匯入音樂」重新連結一次資料夾（歌單與排序皆已保留）`
      );
      setBulkImportModalOpen(true);
    },
    [showToast]
  );

  const handlePlaybackError = useCallback(
    (track: Track | undefined) => {
      showToast(`「${track?.title || '目前音檔'}」讀取中斷或格式損毀，已自動跳至下一首`);
    },
    [showToast]
  );

  const handleSleepTimerTriggered = useCallback(() => {
    showToast('🌙 睡眠定時時間到，已自動暫停播放，晚安！');
  }, [showToast]);

  const handlePlaybackRestored = useCallback(
    (
      track: Track,
      resumeTimeSec: number,
      status: 'auto_playing' | 'waiting_gesture' | 'needs_permission'
    ) => {
      const mm = Math.floor(resumeTimeSec / 60);
      const ss = Math.floor(resumeTimeSec % 60)
        .toString()
        .padStart(2, '0');
      const posLabel = resumeTimeSec >= 1 ? ` (${mm}:${ss})` : '';
      if (status === 'auto_playing') {
        showToast(`▶️ 已從上次進度繼續播放：《${track.title}》${posLabel}`);
      } else if (status === 'waiting_gesture') {
        showToast(`⏯️ 已恢復上次播放：《${track.title}》${posLabel}，點擊任意處即可繼續`);
      } else {
        restoreWaitingPermissionRef.current = true;
        showToast(`⏯️ 已恢復上次曲目：《${track.title}》${posLabel}，按播放鍵即可繼續`);
      }
    },
    [showToast]
  );

  // v3：隱藏播放器只播隱藏播放器歌單；歌單從沒存過就不限制
  const v3TrackIds = useMemo(() => {
    const v3 = savedPlaylists.find((p) => p.id === V3_PLAYLIST_ID);
    if (!v3) return null;
    const known = new Set(tracks.map((t) => t.id));
    return Array.from(new Set(v3.trackIds)).filter((id) => known.has(id));
  }, [savedPlaylists, tracks]);

  const player = useAudioPlayer({
    repository,
    allTracks: tracks,
    allowedTrackIds: isSimpleView ? v3TrackIds : null,
    onTrackPlayed: (id) => void handleTrackPlayed(id),
    onDurationResolved: (id, dur) => void handleDurationResolved(id, dur),
    onCoverResolved: (id, coverDataUrl) => void handleCoverResolved(id, coverDataUrl),
    onTrackSourceMissing: handleTrackSourceMissing,
    onPlaybackError: handlePlaybackError,
    onSleepTimerTriggered: handleSleepTimerTriggered,
    onPlaybackRestored: handlePlaybackRestored,
  });

  const handleRestoreLibraryAccess = useCallback(async () => {
    if (!repository.ensureRootPermission || isRestoringAccess) return false;
    setIsRestoringAccess(true);
    try {
      const granted = await repository.ensureRootPermission();
      if (!granted) {
        showToast('⚠️ 尚未取得音樂資料夾權限，請再點一次並選擇「允許」');
        return false;
      }
      setNeedsRootPermission(false);
      setNeedsDateSyncPermission(false);
      void runSidecarLyricsScan(5000);
      if (restoreWaitingPermissionRef.current && player.currentTrackId && !player.isPlaying) {
        restoreWaitingPermissionRef.current = false;
        showToast('✅ 已恢復音樂庫存取，繼續播放上次的歌曲');
        await player.togglePlayPause();
      } else {
        showToast('✅ 已恢復音樂庫存取，全部歌曲可直接播放');
      }
      return true;
    } finally {
      setIsRestoringAccess(false);
    }
  }, [isRestoringAccess, player, repository, runSidecarLyricsScan, showToast]);

  // 隨專輯封面動態取色 (v1.12)：有內嵌封面時即時萃取真實封面主色，無封面時自動呼應漸層封面主色
  useEffect(() => {
    localStorage.setItem('musebox_dynamic_accent', String(dynamicAccentEnabled));
    const track = player.currentTrack;
    if (!dynamicAccentEnabled || !track) {
      applyDynamicPalette(null);
      return;
    }

    const fallbackPalette = buildDynamicPaletteFromSeed(`${track.artist}-${track.title}`);
    if (!track.coverDataUrl) {
      applyDynamicPalette(fallbackPalette);
      return;
    }

    let cancelled = false;
    void extractDynamicPaletteFromCover(track.coverDataUrl).then((palette) => {
      if (!cancelled) {
        applyDynamicPalette(palette ?? fallbackPalette);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [dynamicAccentEnabled, player.currentTrack]);

  // v1.18：目前歌曲沒有歌詞時，自動載入音檔旁的同名 .lrc（開始播放或打開歌詞視窗時嘗試）
  const sidecarTrackId = player.currentTrack?.id;
  const sidecarNeedsLyrics = Boolean(player.currentTrack && !player.currentTrack.lyrics?.trim());
  useEffect(() => {
    if (!sidecarTrackId || !sidecarNeedsLyrics || !repository.loadSidecarLyrics) return;
    if (!player.isPlaying && !lyricsOpen) return;
    let cancelled = false;
    void repository
      .loadSidecarLyrics(sidecarTrackId)
      .then((updated) => {
        if (!cancelled && updated) {
          setTracks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sidecarTrackId, sidecarNeedsLyrics, player.isPlaying, lyricsOpen, repository]);

  // 電腦端擴充快捷鍵：A 加入歌單、L 動態歌詞、Q 待播佇列
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === 'KeyA' && player.currentTrack) {
        e.preventDefault();
        setAddingTrackToPlaylist(player.currentTrack);
      } else if (e.code === 'KeyL' && player.currentTrack) {
        e.preventDefault();
        setLyricsOpen((prev) => !prev);
      } else if (e.code === 'KeyQ') {
        e.preventDefault();
        setQueueOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player.currentTrack]);

  const switchTab = useCallback(
    (nextTab: NavigationTab) => {
      setActiveTab(nextTab);
      setTagFilter({});
      setIsSelectionMode(false);
      setSelectedTrackIds(new Set());
      if (nextTab.kind === 'playlist') {
        setSortField('custom');
        setSortOrder('asc');
      } else if (nextTab.kind === 'mostPlayed') {
        setSortField('playCount');
        setSortOrder('desc');
      } else if (sortField === 'custom') {
        setSortField('fileDate');
        setSortOrder('desc');
      }
    },
    [sortField]
  );

  const announceImportSummary = useCallback(
    (result: ImportResult) => {
      if (result.added.length > 0) {
        const extra = [
          result.skipped > 0 ? `更新連結 ${result.skipped} 首既有曲目` : '',
          result.failed > 0 ? `${result.failed} 首略過` : '',
        ]
          .filter(Boolean)
          .join('、');
        showToast(
          `成功匯入 ${result.added.length} 首音檔！` + (extra ? `（${extra}）` : '')
        );
      } else if (result.skipped > 0) {
        showToast(`已重新連結 ${result.skipped} 首既有曲目，現在可直接播放！`);
      } else {
        showToast('所選項目中未發現支援的音樂檔案（MP3/FLAC/WAV/M4A/OGG 或 .zip）');
      }
      // v1.30：資料夾掃描後的失效曲目清理結果（接在匯入摘要之後顯示）
      const c = result.cleanup;
      if (c?.skippedTooMany) {
        window.setTimeout(() => showToast('偵測到大量檔案找不到，已略過清理'), 4600);
      } else if (c && c.removed > 0) {
        window.setTimeout(
          () => showToast(`🧹 已移除 ${c.removed} 首找不到檔案的失效曲目`),
          4600
        );
      }
    },
    [showToast]
  );

  const handleImportFilesOrZips = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setBulkImportModalOpen(false);

      const zipFiles = files.filter((f) => /\.zip$/i.test(f.name));
      const normalFiles = files.filter((f) => !/\.zip$/i.test(f.name));

      const totalAdded: Track[] = [];
      let totalSkipped = 0;
      let totalFailed = 0;

      try {
        for (const zf of zipFiles) {
          if (!repository.importLazyZipEntries) continue;
          setImportProgress({
            done: 0,
            total: 1,
            stageLabel: `正在讀取「${zf.name}」目錄索引...`,
          });
          await new Promise((r) => window.setTimeout(r, 15));

          try {
            const lazyEntries = await mountZipAudioArchiveFast(zf);
            if (lazyEntries.length === 0) {
              showToast(`壓縮包「${zf.name}」內未發現音樂檔案`);
              continue;
            }
            setImportProgress({
              done: 0,
              total: lazyEntries.length,
              stageLabel: `正在極速掛載 ZIP 曲庫`,
            });
            const res = await repository.importLazyZipEntries(
              lazyEntries,
              zf.lastModified || Date.now(),
              (done, total) => {
                setImportProgress({
                  done,
                  total,
                  stageLabel: `正在極速掛載 ZIP 曲庫`,
                });
              }
            );
            totalAdded.push(...res.added);
            totalSkipped += res.skipped;
            totalFailed += res.failed;
          } catch (err) {
            showToast(err instanceof Error ? err.message : `無法讀取「${zf.name}」`);
          }
        }

        if (normalFiles.length > 0) {
          setImportProgress({
            done: 0,
            total: normalFiles.length,
            stageLabel: '正在建立曲庫與智慧分類',
          });
          await new Promise((r) => window.setTimeout(r, 15));

          const res = await repository.importFiles(normalFiles, (done, total) => {
            setImportProgress({
              done,
              total,
              stageLabel: '正在建立曲庫與智慧分類',
            });
          });
          totalAdded.push(...res.added);
          totalSkipped += res.skipped;
          totalFailed += res.failed;
        }

        await reloadData();
        if (zipFiles.length > 0 || normalFiles.length > 0) {
          announceImportSummary({
            added: totalAdded,
            skipped: totalSkipped,
            failed: totalFailed,
          });
        }
        void runSidecarLyricsScan(5000);
      } finally {
        setImportProgress(null);
      }
    },
    [announceImportSummary, reloadData, repository, runSidecarLyricsScan, showToast]
  );

  const handlePickNativeDirectory = useCallback(async () => {
    if (!repository.importFastHandles) return;
    try {
      setImportProgress({
        done: 0,
        total: 1,
        stageLabel: '等待選擇音樂資料夾...',
      });

      const scanResult = await scanDirectoryHandlesFast((found) => {
        setImportProgress({
          done: 0,
          total: Math.max(1, found),
          stageLabel: `正在高速掃描目錄：已找到 ${found} 首音樂...`,
        });
      });

      if (!scanResult || scanResult.entries.length === 0) {
        setImportProgress(null);
        if (scanResult && scanResult.entries.length === 0) {
          showToast('所選資料夾內沒有找到支援的音樂檔案');
        }
        return;
      }

      setImportProgress({
        done: 0,
        total: scanResult.entries.length,
        stageLabel: '正在寫入曲庫與創作者／語言分類',
      });

      const res = await repository.importFastHandles(
        scanResult.entries,
        scanResult.rootDirHandle,
        (done, total) => {
          setImportProgress({
            done,
            total,
            stageLabel: '正在寫入曲庫與創作者／語言分類',
          });
        }
      );

      await reloadData();
      announceImportSummary(res);
      void triggerRealFileDateSync(false);
      void runSidecarLyricsScan(5000);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      showToast(
        '無法直接存取此系統保護根目錄（如 Android 根目錄 Download），請點進裡面的子資料夾（如 我的音樂）再按「使用這個資料夾」！'
      );
    } finally {
      setImportProgress(null);
    }
  }, [announceImportSummary, reloadData, repository, runSidecarLyricsScan, showToast, triggerRealFileDateSync]);

  // v3.3.3：直接從已綁定的資料夾重新掃描匯入，不需再開啟檔案總管（若尚未綁定則自動改走初次綁定）
  const handleRefreshBoundFolder = useCallback(async () => {
    if (!repository.importFastHandles || importProgress) return;
    const savedHandle = repository.getSavedRootDirHandle
      ? await repository.getSavedRootDirHandle()
      : null;

    if (!savedHandle) {
      await handlePickNativeDirectory();
      return;
    }

    try {
      const granted = repository.ensureRootPermission
        ? await repository.ensureRootPermission()
        : true;
      if (!granted) {
        showToast('需要允許讀取已綁定的音樂資料夾才能重新整理，請再點一次並按允許');
        return;
      }
      setNeedsRootPermission(false);

      setImportProgress({
        done: 0,
        total: 1,
        stageLabel: `正在重新整理「${savedHandle.name}」...`,
      });

      const scanResult = await scanExistingDirectoryHandleFast(savedHandle, (found) => {
        setImportProgress({
          done: 0,
          total: Math.max(1, found),
          stageLabel: `正在重新整理「${savedHandle.name}」：已掃描 ${found} 首...`,
        });
      });

      if (scanResult.entries.length === 0) {
        setImportProgress(null);
        showToast(`資料夾「${savedHandle.name}」內沒有找到支援的音樂檔案`);
        return;
      }

      setImportProgress({
        done: 0,
        total: scanResult.entries.length,
        stageLabel: '正在比對新歌與更新曲庫索引',
      });

      const res = await repository.importFastHandles(
        scanResult.entries,
        scanResult.rootDirHandle,
        (done, total) => {
          setImportProgress({
            done,
            total,
            stageLabel: '正在比對新歌與更新曲庫索引',
          });
        }
      );

      await reloadData();
      announceImportSummary(res);
      void triggerRealFileDateSync(false);
      void runSidecarLyricsScan(5000);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      showToast('找不到原綁定資料夾或權限已失效，請透過「匯入音樂」重新選擇資料夾');
    } finally {
      setImportProgress(null);
    }
  }, [
    announceImportSummary,
    handlePickNativeDirectory,
    importProgress,
    reloadData,
    repository,
    runSidecarLyricsScan,
    showToast,
    triggerRealFileDateSync,
  ]);

  const handlePickNativeFiles = useCallback(async () => {
    if (!supportsNativeFilePicker() || !repository.importFastHandles) return;
    try {
      const entries = await pickAudioHandlesFast();
      if (!entries || entries.length === 0) return;

      setImportProgress({
        done: 0,
        total: entries.length,
        stageLabel: '正在寫入曲庫與創作者／語言分類',
      });

      const res = await repository.importFastHandles(entries, undefined, (done, total) => {
        setImportProgress({
          done,
          total,
          stageLabel: '正在寫入曲庫與創作者／語言分類',
        });
      });
      await reloadData();
      announceImportSummary(res);
      void triggerRealFileDateSync(false);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        showToast('選取檔案失敗');
      }
    } finally {
      setImportProgress(null);
    }
  }, [announceImportSummary, reloadData, repository, showToast, triggerRealFileDateSync]);

  const handleDeduplicateLibrary = useCallback(async () => {
    if (!repository.deduplicateExistingLibrary) return;
    const res = await repository.deduplicateExistingLibrary();
    await reloadData();
    if (res.removedCount > 0) {
      showToast(
        `已完成智慧去重：合併移除 ${res.removedCount} 首重複歌曲` +
          (res.playlistsUpdated > 0 ? `，並同步更新 ${res.playlistsUpdated} 個自訂歌單` : '')
      );
    } else {
      showToast('曲庫非常乾淨，沒有發現重複歌曲！');
    }
  }, [reloadData, repository, showToast]);

  const handleLoadDemoTracks = useCallback(async () => {
    const demoFiles = createDemoAudioFiles();
    await handleImportFilesOrZips(demoFiles);
  }, [handleImportFilesOrZips]);

  const handleForceRefreshApp = useCallback(async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore
    }
    window.location.reload();
  }, []);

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
      case 'recent':
        return tracks
          .filter((t) => Boolean(t.lastPlayedAt))
          .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
      case 'mostPlayed':
        return tracks
          .filter((t) => t.playCount > 0)
          .sort((a, b) => b.playCount - a.playCount);
      case 'folders':
        if (!activeTab.selectedFolder) return tracks;
        return tracks.filter(
          (t) => (t.album?.trim() || '本機資料夾') === activeTab.selectedFolder
        );
      case 'artists':
        if (!activeTab.selectedArtist) return tracks;
        return tracks.filter((t) =>
          splitCreators(t.artist).includes(activeTab.selectedArtist!)
        );
      case 'languages':
        if (!activeTab.selectedLanguage) return tracks;
        return tracks.filter((t) => t.language === activeTab.selectedLanguage);
      case 'insights':
        return tracks;
      case 'genres': {
        const g = activeTab.selectedGenre;
        if (!g) return tracks;
        if (g === 'uncertain') return tracks.filter((t) => t.tagUncertain);
        return tracks.filter((t) => t.genres?.includes(g));
      }
      case 'seasons': {
        const s = activeTab.selectedSeason;
        return s ? tracks.filter((t) => t.seasons?.includes(s)) : tracks;
      }
      case 'playlist': {
        if (!activePlaylist) return [];
        return activePlaylist.trackIds
          .map((id) => trackMap.get(id))
          .filter((t): t is Track => Boolean(t));
      }
    }
  }, [activePlaylist, activeTab, tracks]);

  const displayedTracks = useMemo(() => {
    const filtered = applyTagFilter(filterTracksByQuery(baseViewTracks, searchQuery), tagFilter);
    if (activeTab.kind === 'recent') {
      return filtered;
    }
    return sortTracks(filtered, sortField, sortOrder);
  }, [activeTab.kind, baseViewTracks, searchQuery, sortField, sortOrder, tagFilter]);

  const canCustomReorder =
    activeTab.kind === 'playlist' &&
    Boolean(activePlaylist) &&
    sortField === 'custom' &&
    sortOrder === 'asc' &&
    !searchQuery.trim();

  const handleReorderPlaylistTracks = useCallback(
    async (newTrackIds: string[]) => {
      if (!activePlaylist) return;
      const updated: Playlist = {
        ...activePlaylist,
        trackIds: newTrackIds,
        updatedAt: Date.now(),
      };
      if (!(await commitPlaylist(updated))) return;
      player.syncQueueOrder(newTrackIds);
    },
    [activePlaylist, commitPlaylist, player]
  );

  const handleApplyCurrentSortToPlaylist = useCallback(async () => {
    if (!activePlaylist) return;
    const newOrderIds = displayedTracks.map((t) => t.id);
    const missingIds = activePlaylist.trackIds.filter((id) => !newOrderIds.includes(id));
    const merged = [...newOrderIds, ...missingIds];
    await handleReorderPlaylistTracks(merged);
    setSortField('custom');
    setSortOrder('asc');
    showToast('已將目前排序儲存為歌單的自訂順序');
  }, [activePlaylist, displayedTracks, handleReorderPlaylistTracks, showToast]);

  const handleToggleFavorite = useCallback(
    async (track: Track) => {
      const nextVal = !track.isFavorite;
      setTracks((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, isFavorite: nextVal } : t))
      );
      await repository.updateTrackMetadata(track.id, { isFavorite: nextVal });
    },
    [repository]
  );

  const handleSaveLyrics = useCallback(
    async (trackId: string, lyricsText: string, options?: { silent?: boolean }) => {
      const updated = await repository.updateTrackMetadata(trackId, { lyrics: lyricsText });
      if (updated) {
        setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
        if (!options?.silent) showToast('已儲存動態歌詞');
      }
    },
    [repository, showToast]
  );

  // v1.21：匯入歌詞包（echo-lyrics-pack.json），一次替全部歌曲配對同名歌詞
  const handleImportLyricsPack = useCallback(
    async (file: File) => {
      if (!repository.importLyricsPack) {
        showToast('目前的曲庫模式不支援匯入歌詞包');
        return;
      }
      try {
        const data = JSON.parse(await file.text()) as { format?: string; lyrics?: unknown };
        if (data?.format !== 'echo-lyrics-pack' || !data.lyrics || typeof data.lyrics !== 'object') {
          showToast('這不是余音 Echo 的歌詞包（echo-lyrics-pack.json）');
          return;
        }
        const res = await repository.importLyricsPack(data.lyrics as Record<string, string>);
        if (res.matched > 0) {
          setTracks(await repository.getAllTracks());
          showToast(`已從歌詞包更新 ${res.matched} 首歌詞`);
        } else {
          showToast(`歌詞包共 ${res.total} 首，所有相符歌曲的歌詞都已是最新版本`);
        }
      } catch {
        showToast('歌詞包讀取失敗，請確認檔案是 echo-lyrics-pack.json');
      }
    },
    [repository, showToast]
  );

  // v1.32：編輯歌曲資訊中的檔案位置（固定參照，避免每次重繪重新讀取）
  const getTrackFileLocation = useCallback(
    async (trackId: string) =>
      repository.getTrackFileLocation ? repository.getTrackFileLocation(trackId) : null,
    [repository]
  );

  const handleSaveTrackEdit = useCallback(
    async (
      trackId: string,
      patch: {
        title: string;
        artist: string;
        album: string;
        language: SongLanguage;
        genres: SongGenre[];
        seasons: SongSeason[];
      }
    ) => {
      // 只有使用者真的改了語言／風格／季節才標記為手動，否則保留 AI 標籤檔的結果
      const shown = tracks.find((t) => t.id === trackId);
      const languageChanged = !shown || shown.language !== patch.language;
      const genresChanged =
        !shown || (shown.genres || []).slice().sort().join(',') !== patch.genres.slice().sort().join(',');
      const seasonsChanged =
        !shown || (shown.seasons || []).slice().sort().join(',') !== patch.seasons.slice().sort().join(',');
      const { genres, language, seasons, ...rest } = patch;
      const updated = await repository.updateTrackMetadata(trackId, {
        ...rest,
        isArtistManual: true,
        ...(languageChanged || shown?.isLanguageManual
          ? { language, isLanguageManual: true }
          : {}),
        ...(genresChanged || shown?.isGenreManual ? { genres, isGenreManual: true } : {}),
        ...(seasonsChanged || shown?.isSeasonManual ? { seasons, isSeasonManual: true } : {}),
      });
      if (updated) {
        setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
        showToast('已更新歌曲資訊與分類標籤');
      }
    },
    [repository, showToast, tracks]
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
        if (!(await commitPlaylist(updated))) return;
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
        if (!(await commitPlaylist(created))) return;
        switchTab({ kind: 'playlist', playlistId: created.id });
        showToast(`已建立自訂歌單「${name}」`);
      }
    },
    [commitPlaylist, renamingPlaylist, showToast, switchTab]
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
    [activeTab, repository, showToast, switchTab]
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
      if (!(await commitPlaylist(updated))) return;
      showToast(exists ? `已從「${target.name}」移除` : `已加入歌單「${target.name}」`);
    },
    [commitPlaylist, playlists, showToast]
  );

  const handleAddBulkTracksToPlaylist = useCallback(
    async (playlistId: string, trackIds: string[]) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target || trackIds.length === 0) return;
      const existingSet = new Set(target.trackIds);
      const newlyAdded = trackIds.filter((id) => !existingSet.has(id));
      if (newlyAdded.length === 0) {
        showToast(`所選歌曲皆已在「${target.name}」中`);
        return;
      }
      const updated: Playlist = {
        ...target,
        trackIds: [...target.trackIds, ...newlyAdded],
        updatedAt: Date.now(),
      };
      if (!(await commitPlaylist(updated))) return;
      setIsSelectionMode(false);
      setSelectedTrackIds(new Set());
      showToast(`已批次加入 ${newlyAdded.length} 首歌曲至「${target.name}」`);
    },
    [commitPlaylist, playlists, showToast]
  );

  const handleQuickCreatePlaylistAndAdd = useCallback(
    async (name: string, trackIds: string[]) => {
      const uniqueIds = Array.from(new Set(trackIds));
      const created: Playlist = {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        trackIds: uniqueIds,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      if (!(await commitPlaylist(created))) return;
      setIsSelectionMode(false);
      setSelectedTrackIds(new Set());
      showToast(`已建立歌單「${name}」並加入 ${uniqueIds.length} 首歌曲`);
    },
    [commitPlaylist, showToast]
  );

  const handleBulkFavoriteSelected = useCallback(async () => {
    const ids = Array.from(selectedTrackIds);
    if (ids.length === 0) return;
    setTracks((prev) =>
      prev.map((t) => (selectedTrackIds.has(t.id) ? { ...t, isFavorite: true } : t))
    );
    await Promise.all(
      ids.map((id) => repository.updateTrackMetadata(id, { isFavorite: true }))
    );
    setIsSelectionMode(false);
    setSelectedTrackIds(new Set());
    showToast(`已將 ${ids.length} 首歌曲批次加入「我的最愛」`);
  }, [repository, selectedTrackIds, showToast]);

  const handleBulkRemoveFromCurrentPlaylist = useCallback(async () => {
    if (activeTab.kind !== 'playlist' || selectedTrackIds.size === 0) return;
    const target = playlists.find((p) => p.id === activeTab.playlistId);
    if (!target) return;
    const nextTrackIds = target.trackIds.filter((id) => !selectedTrackIds.has(id));
    const removedCount = target.trackIds.length - nextTrackIds.length;
    if (removedCount === 0) return;
    const updated: Playlist = {
      ...target,
      trackIds: nextTrackIds,
      updatedAt: Date.now(),
    };
    if (!(await commitPlaylist(updated))) return;
    setIsSelectionMode(false);
    setSelectedTrackIds(new Set());
    showToast(
      locale === 'en'
        ? `Removed ${removedCount} songs from "${target.name}"`
        : `已從「${target.name}」批次移除 ${removedCount} 首歌曲`
    );
  }, [activeTab, commitPlaylist, playlists, selectedTrackIds, locale, showToast]);

  const handleBulkTagSelected = useCallback(
    async (patch: BatchTagPatch) => {
      const ids = Array.from(selectedTrackIds);
      if (ids.length === 0) return;
      const shownById = new Map(tracks.map((t) => [t.id, t]));
      const updates = await Promise.all(
        ids.map((id) => {
          const shown = shownById.get(id);
          const nextGenres = patch.genres
            ? patch.mode === 'replace'
              ? patch.genres
              : Array.from(new Set([...(shown?.genres || []), ...patch.genres]))
            : undefined;
          return repository.updateTrackMetadata(id, {
            ...(patch.language ? { language: patch.language, isLanguageManual: true } : {}),
            ...(nextGenres ? { genres: nextGenres, isGenreManual: true } : {}),
          });
        })
      );
      const byId = new Map(updates.filter((t): t is Track => Boolean(t)).map((t) => [t.id, t]));
      setTracks((prev) => prev.map((t) => byId.get(t.id) ?? t));
      setIsSelectionMode(false);
      setSelectedTrackIds(new Set());
      showToast(`已更新 ${byId.size} 首歌曲的語言／風格`);
    },
    [repository, selectedTrackIds, showToast, tracks]
  );

  const handleBulkSeasonSelected = useCallback(
    async (patch: BatchSeasonPatch) => {
      const ids = Array.from(selectedTrackIds);
      if (ids.length === 0) return;
      const shownById = new Map(tracks.map((t) => [t.id, t]));
      const updates = await Promise.all(
        ids.map((id) =>
          repository.updateTrackMetadata(id, {
            seasons: applyBatchSeason(shownById.get(id)?.seasons, patch),
            isSeasonManual: true,
          })
        )
      );
      const byId = new Map(updates.filter((t): t is Track => Boolean(t)).map((t) => [t.id, t]));
      setTracks((prev) => prev.map((t) => byId.get(t.id) ?? t));
      setIsSelectionMode(false);
      setSelectedTrackIds(new Set());
      showToast(
        locale === 'en' ? `Updated season for ${byId.size} songs` : `已更新 ${byId.size} 首歌曲的季節`
      );
    },
    [locale, repository, selectedTrackIds, showToast, tracks]
  );

  const handleRemoveOrDeleteTrack = useCallback(
    async (track: Track) => {
      if (activeTab.kind === 'playlist' && activePlaylist) {
        await handleToggleTrackInPlaylist(activePlaylist.id, track.id);
      } else {
        await repository.deleteTrack(track.id);
        await reloadData();
        showToast(`已從曲庫移除「${track.title}」`);
      }
    },
    [activePlaylist, activeTab.kind, handleToggleTrackInPlaylist, reloadData, repository, showToast]
  );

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
  }, [repository, showToast]);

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
    [reloadData, repository, showToast]
  );

  const viewHeaderInfo = useMemo(() => {
    const isEn = locale === 'en';
    switch (activeTab.kind) {
      case 'all':
        return {
          title:
            storageMode === 'remote'
              ? isEn
                ? 'Personal Server Library (Mode A)'
                : '雲端個人主機曲庫 (方案 A)'
              : isEn
                ? 'All Local Music'
                : '全部本機音樂',
          subtitle: isEn ? `${tracks.length} songs` : `共 ${tracks.length} 首歌曲`,
        };
      case 'favorites':
        return {
          title: isEn ? 'Favorites' : '我的最愛歌曲',
          subtitle: isEn ? `${baseViewTracks.length} favorite tracks` : `共 ${baseViewTracks.length} 首收藏曲目`,
        };
      case 'recent':
        return {
          title: isEn ? 'Recently Played' : '最近播放紀錄',
          subtitle: isEn
            ? `Sorted by last played · ${baseViewTracks.length} songs`
            : `依最後播放時間排序 · ${baseViewTracks.length} 首歌曲`,
        };
      case 'mostPlayed':
        return {
          title: isEn ? 'Most Played' : '最常播放排行榜',
          subtitle: isEn
            ? `Sorted by play count · ${baseViewTracks.length} songs`
            : `依你的個人聆聽次數排序 · ${baseViewTracks.length} 首歌曲`,
        };
      case 'folders':
        if (activeTab.selectedFolder) {
          return {
            title: activeTab.selectedFolder,
            subtitle: isEn
              ? `Folder View · ${baseViewTracks.length} songs`
              : `資料夾檢視 · ${baseViewTracks.length} 首歌曲`,
            backAction: () => setActiveTab({ kind: 'folders' }),
          };
        }
        return {
          title: isEn ? 'Browse by Folder' : '依資料夾瀏覽',
          subtitle: isEn
            ? 'Browse your music organized by original folders'
            : '仿照 Samsung Music，依原始資料夾快速切換音樂清單',
        };
      case 'artists':
        if (activeTab.selectedArtist) {
          return {
            title: activeTab.selectedArtist,
            subtitle: isEn
              ? `Artist Collection · ${baseViewTracks.length} songs`
              : `創作者專屬分類 · ${baseViewTracks.length} 首歌曲`,
            backAction: () => setActiveTab({ kind: 'artists' }),
          };
        }
        return {
          title: isEn ? 'Smart Categories: Artists' : '智慧分類：依創作者',
          subtitle: isEn
            ? 'Automatically extracted from audio tags and filenames'
            : '自動從音檔標籤與檔名規則提取歌手與演出者',
        };
      case 'languages':
        if (activeTab.selectedLanguage) {
          return {
            title: isEn
              ? `${langLabel(activeTab.selectedLanguage)} Songs`
              : `${LANGUAGE_LABELS[activeTab.selectedLanguage]}歌曲`,
            subtitle: isEn
              ? `Language Category · ${baseViewTracks.length} songs`
              : `語言智慧分類 · ${baseViewTracks.length} 首歌曲`,
            backAction: () => setActiveTab({ kind: 'languages' }),
          };
        }
        return {
          title: isEn ? 'Smart Categories: Languages' : '智慧分類：依語言',
          subtitle: isEn
            ? 'AI-tagged + auto-detected: Mandarin, Taiwanese, Cantonese, English, Japanese, Korean, Other & Instrumental'
            : 'AI 標註＋自動辨識：華語、台語、粵語、英語、日語、韓語、其他語言與無人聲',
        };
      case 'genres': {
        const g = activeTab.selectedGenre;
        if (g) {
          return {
            title:
              g === 'uncertain'
                ? isEn
                  ? 'Uncertain Genre Tracks'
                  : '待確認風格的歌曲'
                : `${GENRE_EMOJI[g]} ${isEn ? genreLabel(g) : GENRE_LABELS[g]}`,
            subtitle: isEn
              ? `Genre Category · ${baseViewTracks.length} songs (a song can have multiple genres)`
              : `風格智慧分類 · ${baseViewTracks.length} 首歌曲（一首歌可屬於多個風格）`,
            backAction: () => setActiveTab({ kind: 'genres' }),
          };
        }
        return {
          title: isEn ? 'Smart Categories: Genres' : '智慧分類：依風格',
          subtitle: isEn
            ? 'AI-classified by title, artist & lyrics: Pop, Chinese Style, DJ, Instrumental, Game OST...'
            : 'AI 逐首閱讀歌名、歌手與歌詞標註：流行、古風、DJ、純音樂、遊戲配樂…',
        };
      }
      case 'seasons': {
        const s = activeTab.selectedSeason;
        if (s) {
          return {
            title: `${SEASON_EMOJI[s]} ${seasonLabel(s)}`,
            subtitle: isEn
              ? `Season Category · ${baseViewTracks.length} songs`
              : `季節智慧分類 · ${baseViewTracks.length} 首歌曲`,
            backAction: () => setActiveTab({ kind: 'seasons' }),
          };
        }
        return {
          title: isEn ? 'Smart Categories: By Season' : '智慧分類：依季節',
          subtitle: isEn
            ? 'AI-tagged by title & lyrics; songs without a clear season are left out'
            : 'AI 依歌名與歌詞標註，沒有明顯季節感的歌不列入',
        };
      }
      case 'insights':
        return {
          title: isEn ? 'Library Insights' : '曲庫分析',
          subtitle: isEn
            ? `Languages, genres, lyrics & AI tagging stats · ${tracks.length} songs`
            : `語言、風格、歌詞與 AI 標註統計 · ${tracks.length} 首歌曲`,
        };
      case 'playlist':
        return {
          title: activePlaylist?.name ?? (isEn ? 'Custom Playlist' : '自訂歌單'),
          subtitle:
            activePlaylist?.description ||
            (isEn
              ? `Custom Playlist · ${baseViewTracks.length} songs (drag handle or tap "⋮" to reorder)`
              : `自訂順序歌單 · ${baseViewTracks.length} 首歌曲（按住手把拖曳或點「⋮」調整順序）`),
        };
    }
  }, [activePlaylist, activeTab, baseViewTracks.length, genreLabel, langLabel, locale, seasonLabel, storageMode, tracks.length]);

  const seasonGrid = (
    <SeasonCategoryGrid
      tracks={filterTracksByQuery(tracks, searchQuery)}
      onSelectSeason={(season) => setActiveTab({ kind: 'seasons', selectedSeason: season })}
      onPlaySeasonAll={(_season, trackIds) => {
        if (trackIds.length > 0) {
          player.playTrackFromList(trackIds[0], trackIds);
        }
      }}
    />
  );

  const isShowingCategoryCards =
    (activeTab.kind === 'artists' && !activeTab.selectedArtist) ||
    (activeTab.kind === 'languages' && !activeTab.selectedLanguage) ||
    (activeTab.kind === 'genres' && !activeTab.selectedGenre) ||
    (activeTab.kind === 'seasons' && !activeTab.selectedSeason) ||
    activeTab.kind === 'insights' ||
    (activeTab.kind === 'folders' && !activeTab.selectedFolder);

  // 電腦版快捷鍵：Ctrl+A 一鍵全選目前歌單／清單所有歌曲、Esc 結束多選
  useEffect(() => {
    const onSelectShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyA') {
        if (!isShowingCategoryCards && displayedTracks.length > 0) {
          e.preventDefault();
          const allSelected =
            isSelectionMode && selectedTrackIds.size === displayedTracks.length;
          if (allSelected) {
            setSelectedTrackIds(new Set());
            setIsSelectionMode(false);
          } else {
            setIsSelectionMode(true);
            setSelectedTrackIds(new Set(displayedTracks.map((tr) => tr.id)));
            showToast(
              locale === 'en'
                ? `Selected all ${displayedTracks.length} songs (Esc to cancel)`
                : `已全選 ${displayedTracks.length} 首歌曲（按 Esc 取消）`
            );
          }
        }
        return;
      }
      if (e.code === 'Escape' && isSelectionMode) {
        e.preventDefault();
        setIsSelectionMode(false);
        setSelectedTrackIds(new Set());
      }
    };
    window.addEventListener('keydown', onSelectShortcut);
    return () => window.removeEventListener('keydown', onSelectShortcut);
  }, [isShowingCategoryCards, displayedTracks, isSelectionMode, selectedTrackIds, locale, showToast]);

  const unsyncedDateCount = useMemo(
    () =>
      storageMode === 'local'
        ? tracks.filter((t) => !t.fileDateSynced || t.fileDate <= 0).length
        : 0,
    [storageMode, tracks]
  );

  const onFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const picked = inputEl.files ? Array.from(inputEl.files) : [];
    if (picked.length === 0) return;

    setBulkImportModalOpen(false);
    setImportProgress({
      done: 0,
      total: picked.length,
      stageLabel: `已接收 ${picked.length} 個檔案，正在快速建立索引...`,
    });

    try {
      await handleImportFilesOrZips(picked);
    } finally {
      inputEl.value = '';
    }
  };

  const switchSimpleView = (next: boolean) => {
    // 回正常播放器後正在播的內容不變，仍照隱藏播放器歌單接下一首
    if (!next && v3TrackIds && player.isPlaying) player.syncQueueOrder(v3TrackIds);
    localStorage.setItem(SIMPLE_VIEW_KEY, next ? '1' : '0');
    setIsSimpleView(next);
    showToast(next ? t('已切換到隱藏播放器') : t('已回到正常播放器'));
  };

  const renderVersionPill = (className?: string) => (
    <VersionPill
      className={className}
      onUnlock={() => switchSimpleView(!isSimpleView)}
      onCountdown={(n) =>
        showToast(
          locale === 'en' ? `${n} more taps to switch layout` : `再點 ${n} 次就切換版面`
        )
      }
    />
  );

  const handleSimplePlay = () => {
    if (tracks.length === 0) {
      switchSimpleView(false);
    } else if (needsRootPermission && repository.mode === 'local' && !player.isPlaying) {
      const resumesByItself = restoreWaitingPermissionRef.current;
      void handleRestoreLibraryAccess().then((granted) => {
        if (granted && !resumesByItself) void player.togglePlayPause();
      });
    } else if (v3TrackIds?.length === 0 && !player.isPlaying) {
      switchSimpleView(false);
      switchTab({ kind: 'playlist', playlistId: V3_PLAYLIST_ID });
    } else {
      void player.togglePlayPause();
    }
  };

  const simpleTitle = isLoading
    ? t('正在載入音樂庫...')
    : tracks.length === 0
      ? t('加入音樂')
      : v3TrackIds?.length === 0 && !player.isPlaying
        ? t('隱藏播放器歌單是空的')
        : player.currentTrack?.title ?? t('選一首歌');

  const importPercent =
    importProgress && importProgress.total > 0
      ? Math.min(100, Math.round((importProgress.done / importProgress.total) * 100))
      : 0;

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
          void handleImportFilesOrZips(Array.from(e.dataTransfer.files));
        }
      }}
    >
      {isDragOverWindow && (
        <div className="dropzone-overlay">
          <div className="dropzone-box">
            <Archive size={44} />
            <h2>放開滑鼠即可匯入音樂檔案或 .zip 音樂包</h2>
            <p>支援千首歌曲秒速零拷貝匯入，自動完成創作者與語言分類</p>
          </div>
        </div>
      )}

      {/* 原生檔案輸入元件 */}
      <input
        id={WEBKIT_FOLDER_INPUT_ID}
        type="file"
        multiple
        className="sr-only-file-input"
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => void onFileInputChange(e)}
      />
      <input
        id={AUDIO_INPUT_ID}
        type="file"
        accept="audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg,.opus"
        multiple
        className="sr-only-file-input"
        onChange={(e) => void onFileInputChange(e)}
      />
      <input
        id={BATCH_INPUT_ID}
        type="file"
        multiple
        className="sr-only-file-input"
        onChange={(e) => void onFileInputChange(e)}
      />
      <input
        id={ZIP_INPUT_ID}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="sr-only-file-input"
        onChange={(e) => void onFileInputChange(e)}
      />

      {isSimpleView ? (
        <SimplePlayer
          track={tracks.length > 0 ? player.currentTrack : null}
          title={simpleTitle}
          isPlaying={player.isPlaying}
          isDisabled={isLoading || isRestoringAccess}
          onTogglePlay={handleSimplePlay}
          onPrev={player.playPrev}
          onNext={() => player.playNext(false)}
          repeatMode={player.repeatMode}
          onCycleRepeat={player.cycleRepeatMode}
          onReload={() => window.location.reload()}
          versionPill={renderVersionPill()}
          volume={player.isMuted ? 0 : player.volume}
          sleepTimerMode={player.sleepTimerMode}
          sleepRemainingSec={player.sleepRemainingSec}
          onVolumeChange={player.setVolume}
          onSetSleepTimerMinutes={player.setSleepTimerMinutes}
          onSetSleepTimerEndOfTrack={player.setSleepTimerEndOfTrack}
          onCancelSleepTimer={player.cancelSleepTimer}
        />
      ) : (
      <>
      {/* 左側導覽側邊欄 (Windows 桌面版) */}
      <aside className="app-sidebar" aria-label="主選單與自訂歌單">
        <div className="brand-header">
          <div className="brand-logo">
            <Music2 size={22} />
          </div>
          <div>
            <div className="brand-name">
              余音 Echo {renderVersionPill()}
            </div>
            <div className="brand-tag">
              {storageMode === 'remote' ? t('方案 A・雲端主機串流') : t('個人專屬離線音樂播放器')}
            </div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">{t('音樂庫')}</div>
          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'all' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'all' })}
          >
            <Music2 size={18} />
            <span>{t('全部歌曲')}</span>
            <span className="nav-count">{tracks.length}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'favorites' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'favorites' })}
          >
            <Heart size={18} />
            <span>{t('我的最愛')}</span>
            <span className="nav-count">{tracks.filter((t) => t.isFavorite).length}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'recent' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'recent' })}
          >
            <Clock size={18} />
            <span>{t('最近播放')}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'mostPlayed' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'mostPlayed' })}
          >
            <Flame size={18} />
            <span>{t('最常播放')}</span>
          </button>

          <div className="nav-section-label">
            <Sparkles size={13} />
            {t('智慧分類與資料夾')}
          </div>
          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'artists' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'artists' })}
          >
            <User size={18} />
            <span>{t('依創作者分類')}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'languages' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'languages' })}
          >
            <Globe size={18} />
            <span>{t('依語言分類')}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'genres' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'genres' })}
          >
            <Tags size={18} />
            <span>{t('依風格分類')}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'seasons' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'seasons' })}
          >
            <SeasonIcon size={18} />
            <span>{t('依季節分類')}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'insights' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'insights' })}
          >
            <BarChart3 size={18} />
            <span>{t('曲庫分析')}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab.kind === 'folders' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'folders' })}
          >
            <Folder size={18} />
            <span>{t('依資料夾瀏覽')}</span>
          </button>

          <div className="nav-section-header">
            <span className="nav-section-label">{t('自訂順序歌單')}</span>
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={() => {
                setRenamingPlaylist(null);
                setPlaylistModalOpen(true);
              }}
              aria-label={t('建立新歌單')}
              title={t('建立新歌單')}
            >
              <Plus size={16} />
            </button>
          </div>

          <div className="sidebar-playlists">
            {playlists.length === 0 ? (
              <p className="sidebar-empty-hint">{t('點擊右上「＋」建立可自由拖曳順序的個人歌單')}</p>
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
          <div className="sidebar-theme-row">
            <div className="sidebar-theme-dots" role="group" aria-label={t('主題、串流與設定')}>
              {(
                [
                  { id: 'daylight', label: '晨光純白', color: '#4f46e5' },
                  { id: 'cream', label: '暖陽奶茶', color: '#c26a3b' },
                  { id: 'matcha', label: '清新薄荷', color: '#0d9488' },
                  { id: 'sakura', label: '櫻花柔粉', color: '#e11d74' },
                ] as const
              ).map((themeOpt) => (
                <button
                  key={themeOpt.id}
                  type="button"
                  className={`theme-dot-btn ${themeMode === themeOpt.id ? 'is-active' : ''}`}
                  style={{ '--dot-color': themeOpt.color } as React.CSSProperties}
                  onClick={() => setThemeMode(themeOpt.id)}
                  title={t(themeOpt.label)}
                  aria-label={t(themeOpt.label)}
                />
              ))}
            </div>
            <button
              type="button"
              className="lang-toggle-btn"
              onClick={toggleLocale}
              title={locale === 'zh' ? 'Switch to English' : '切換為繁體中文'}
              aria-label={locale === 'zh' ? 'Switch to English' : '切換為繁體中文'}
            >
              <Globe size={13} />
              <span>{locale === 'zh' ? 'EN' : '中文'}</span>
            </button>
          </div>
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
              {t('安裝為獨立離線 App')}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost full-width"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
            {t('主題、串流與設定')} ({APP_VERSION})
          </button>
        </div>
      </aside>

      {/* 主內容區 */}
      <main className="app-main">
        <header className="top-bar">
          <div className="search-box">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              placeholder={t('搜尋歌名、創作者、語言、風格、季節...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label={t('搜尋音樂庫')}
            />
          </div>

          <div className="import-actions">
            {storageMode === 'local' && (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-compact-mobile"
                  onClick={() => setBulkImportModalOpen(true)}
                >
                  <Plus size={17} />
                  <span>{t('匯入音樂')}</span>
                </button>

                {hasNativeDirPicker && (
                  <button
                    type="button"
                    className="btn btn-secondary desktop-only"
                    onClick={() => void handleRefreshBoundFolder()}
                    disabled={Boolean(importProgress)}
                    title={
                      boundFolderName
                        ? locale === 'en'
                          ? `Rescan bound folder "${boundFolderName}" directly`
                          : `直接重新掃描已綁定資料夾「${boundFolderName}」（免開檔案總管；若要更換資料夾請點左側「匯入音樂」）`
                        : t('千首歌曲 1 秒免複製匯入')
                    }
                  >
                    {boundFolderName ? (
                      <RefreshCw size={17} className={importProgress ? 'spin-icon' : undefined} />
                    ) : (
                      <FolderOpen size={17} />
                    )}
                    <span>{boundFolderName ? t('重新整理曲庫') : t('綁定資料夾')}</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              className="lang-toggle-btn mobile-only"
              onClick={toggleLocale}
              title={locale === 'zh' ? 'Switch to English' : '切換為繁體中文'}
              aria-label={locale === 'zh' ? 'Switch to English' : '切換為繁體中文'}
            >
              <Globe size={14} />
              <span>{locale === 'zh' ? 'EN' : '中'}</span>
            </button>

            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={() => setSettingsOpen(true)}
              aria-label={t('主題與系統設定')}
              title={`${t('余音 Echo')} ${APP_VERSION}`}
            >
              <Settings size={19} />
            </button>
          </div>
        </header>

        {/* Android 手機快捷分類條 */}
        <div className="mobile-playlist-strip mobile-only">
          {renderVersionPill('mobile-ver-pill')}
          <button
            type="button"
            className={`pill-chip ${activeTab.kind === 'favorites' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'favorites' })}
          >
            <Heart size={13} />
            {t('最愛')} ({tracks.filter((tr) => tr.isFavorite).length})
          </button>
          <button
            type="button"
            className={`pill-chip ${activeTab.kind === 'folders' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'folders' })}
          >
            <Folder size={13} />
            {t('資料夾')}
          </button>
          <button
            type="button"
            className={`pill-chip ${activeTab.kind === 'recent' ? 'is-active' : ''}`}
            onClick={() => switchTab({ kind: 'recent' })}
          >
            <Clock size={13} />
            {t('最近')}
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
            {t('新歌單')}
          </button>
        </div>

        {needsRootPermission && repository.mode === 'local' && (
          <div className="import-banner access-restore-banner" role="status">
            <span>{t('重新開啟 App 後需要再次允許讀取音樂資料夾')}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm-mobile"
              onClick={() => void handleRestoreLibraryAccess()}
              disabled={isRestoringAccess}
            >
              <FolderOpen size={15} />
              {t('點一下恢復音樂庫存取')}
            </button>
          </div>
        )}

        {importProgress && (
          <div className="import-banner" role="status">
            <div className="import-banner-row">
              <span>
                {importProgress.stageLabel || '正在匯入音檔'}
                {importProgress.done > 0
                  ? `（${importProgress.done} / ${importProgress.total}）`
                  : ''}
              </span>
              <strong>{importPercent}%</strong>
            </div>
            <div className="import-progress-track">
              <div
                className="import-progress-fill"
                style={{ inlineSize: `${importPercent}%` }}
              />
            </div>
          </div>
        )}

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
                  {t('返回分類總覽')}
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
                      aria-label={t('重新命名歌單')}
                      title={t('重新命名歌單')}
                    >
                      <Edit3 size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm danger-hover"
                      onClick={() => void handleDeletePlaylist(activePlaylist)}
                      aria-label={t('刪除此歌單')}
                      title={t('刪除此歌單')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
              <p className="view-subtitle">{viewHeaderInfo.subtitle}</p>
            </div>

            {!isShowingCategoryCards && displayedTracks.length > 0 && (
              <div className="view-hero-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm-mobile"
                  onClick={() =>
                    player.playTrackFromList(
                      displayedTracks[0].id,
                      displayedTracks.map((tr) => tr.id)
                    )
                  }
                >
                  <Play size={16} className="play-offset" />
                  {t('播放全部')}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm-mobile"
                  onClick={() => {
                    const ids = displayedTracks.map((tr) => tr.id);
                    const shuffled = buildShuffledOrder(ids);
                    if (!player.isShuffle) {
                      player.toggleShuffle();
                    }
                    player.playTrackFromList(shuffled[0], ids);
                  }}
                >
                  <Shuffle size={16} />
                  {t('隨機播放')}
                </button>

                {/* 電腦版一鍵全選目前歌單／清單所有歌曲 */}
                <button
                  type="button"
                  className={`btn btn-sm-mobile desktop-only-action ${
                    isSelectionMode && selectedTrackIds.size === displayedTracks.length
                      ? 'btn-primary'
                      : 'btn-ghost'
                  }`}
                  title={
                    locale === 'en'
                      ? 'Select all songs in this list (Ctrl+A)'
                      : '一鍵全選目前歌單／清單所有歌曲 (Ctrl+A)'
                  }
                  onClick={() => {
                    const allSelected =
                      isSelectionMode && selectedTrackIds.size === displayedTracks.length;
                    if (allSelected) {
                      setSelectedTrackIds(new Set());
                      setIsSelectionMode(false);
                    } else {
                      setIsSelectionMode(true);
                      setSelectedTrackIds(new Set(displayedTracks.map((tr) => tr.id)));
                    }
                  }}
                >
                  <CheckSquare size={16} />
                  {isSelectionMode && selectedTrackIds.size === displayedTracks.length
                    ? t('取消全選')
                    : t('一鍵全選')}
                </button>
              </div>
            )}
          </div>

          {/* 批次多選操作工具列 */}
          {isSelectionMode && (
            <div className="bulk-select-bar">
              <span className="bulk-select-count">
                {locale === 'en' ? `${selectedTrackIds.size} selected` : `已選取 ${selectedTrackIds.size} 首`}
              </span>
              <div className="bulk-select-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    if (selectedTrackIds.size === displayedTracks.length) {
                      setSelectedTrackIds(new Set());
                    } else {
                      setSelectedTrackIds(new Set(displayedTracks.map((tr) => tr.id)));
                    }
                  }}
                >
                  {selectedTrackIds.size === displayedTracks.length ? t('取消全選') : t('全選此頁')}
                </button>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={selectedTrackIds.size === 0}
                  onClick={() => setBulkAddTrackIds(Array.from(selectedTrackIds))}
                >
                  <ListPlus size={14} />
                  {t('加入歌單')}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={selectedTrackIds.size === 0}
                  onClick={() => void handleBulkFavoriteSelected()}
                >
                  <Heart size={14} />
                  {t('批次最愛')}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={selectedTrackIds.size === 0}
                  onClick={() => setIsBatchTagOpen(true)}
                >
                  <Tags size={14} />
                  {t('設定風格')}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={selectedTrackIds.size === 0}
                  onClick={() => setIsBatchSeasonOpen(true)}
                >
                  <SeasonIcon size={14} />
                  {t('設季節')}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={selectedTrackIds.size === 0}
                  onClick={() => {
                    const ids = Array.from(selectedTrackIds);
                    player.enqueueTracks(ids);
                    setIsSelectionMode(false);
                    setSelectedTrackIds(new Set());
                    showToast(
                      locale === 'en'
                        ? `Added ${ids.length} songs to Up Next queue`
                        : `已將 ${ids.length} 首歌曲加入待播佇列`
                    );
                  }}
                >
                  <ListEnd size={14} />
                  {t('加入待播')}
                </button>

                {activeTab.kind === 'playlist' && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={selectedTrackIds.size === 0}
                    onClick={() => void handleBulkRemoveFromCurrentPlaylist()}
                  >
                    <Trash2 size={14} />
                    {t('從歌單移除')}
                  </button>
                )}

                <button
                  type="button"
                  className="icon-btn icon-btn--sm"
                  onClick={() => {
                    setIsSelectionMode(false);
                    setSelectedTrackIds(new Set());
                  }}
                  aria-label={t('結束多選模式')}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          {!isShowingCategoryCards &&
            baseViewTracks.length > 0 &&
            activeTab.kind !== 'genres' &&
            activeTab.kind !== 'languages' && (
              <TagFilterBar
                tracks={filterTracksByQuery(baseViewTracks, searchQuery)}
                filter={tagFilter}
                onChange={setTagFilter}
                hideSeasons={activeTab.kind === 'seasons'}
              />
            )}

          {!isShowingCategoryCards && baseViewTracks.length > 0 && (
            <div className={`sort-toolbar ${isSortToolbarOpen ? 'is-open' : 'is-collapsed'}`}>
              <button
                type="button"
                className="sort-toolbar-toggle"
                onClick={() => setIsSortToolbarOpen((prev) => !prev)}
                aria-expanded={isSortToolbarOpen}
                aria-controls="sort-controls-panel"
                title={isSortToolbarOpen ? '收起排序與顯示選項' : '展開排序與顯示選項'}
              >
                <SlidersHorizontal size={15} />
                <span className="sort-toolbar-toggle-label">{t('排序與顯示')}</span>
                <span className="sort-toolbar-summary">
                  {t(SORT_FIELD_SHORT_LABELS[sortField])}・{sortOrder === 'asc' ? t('正序') : t('倒序')}
                  {isSelectionMode ? `・${t('多選中')}` : ''}
                </span>
                <ChevronDown size={16} className="sort-toolbar-chevron" />
              </button>
              {isSortToolbarOpen && (
              <div className="sort-controls" id="sort-controls-panel">
                <label htmlFor="sort-select" className="sort-label">
                  {t('排序：')}
                </label>
                <select
                  id="sort-select"
                  className="sort-select"
                  value={sortField}
                  onChange={(e) => setSortField(e.target.value as SortField)}
                >
                  {activeTab.kind === 'playlist' && (
                    <option value="custom">{t('自訂歌單順序（拖曳調序）')}</option>
                  )}
                  <option value="title">{t('檔案／歌曲名稱')}</option>
                  <option value="fileDate">{t('檔案建立／修改日期')}</option>
                  <option value="artist">{t('創作者（歌手）')}</option>
                  <option value="language">{t('語言分類')}</option>
                  <option value="addedAt">{t('加入曲庫時間')}</option>
                  <option value="playCount">{t('個人播放次數')}</option>
                </select>

                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                  }
                >
                  {sortOrder === 'asc' ? <ArrowDownAZ size={16} /> : <ArrowUpAZ size={16} />}
                  <span>{sortOrder === 'asc' ? t('正序') : t('倒序')}</span>
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${isSelectionMode ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => {
                    setIsSelectionMode((prev) => !prev);
                    setSelectedTrackIds(new Set());
                  }}
                >
                  <CheckSquare size={15} />
                  <span>{isSelectionMode ? t('退出多選') : t('多選')}</span>
                </button>

                <div className="density-segmented" role="group" aria-label={t('排序與顯示')}>
                  {(
                    [
                      { id: 'compact', label: '緊湊' },
                      { id: 'standard', label: '標準' },
                      { id: 'comfortable', label: '寬鬆' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`density-seg-btn ${listDensity === opt.id ? 'is-active' : ''}`}
                      onClick={() => setListDensity(opt.id)}
                      aria-pressed={listDensity === opt.id}
                    >
                      {t(opt.label)}
                    </button>
                  ))}
                </div>
              </div>
              )}

              {dateSyncProgress ? (
                <span className="sync-date-pill">
                  {locale === 'en'
                    ? `Syncing file dates (${dateSyncProgress.done} / ${dateSyncProgress.total})...`
                    : `正在同步真實檔案日期 (${dateSyncProgress.done} / ${dateSyncProgress.total})...`}
                </span>
              ) : (
                (needsDateSyncPermission || unsyncedDateCount > 0) &&
                activeTab.kind === 'all' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void triggerRealFileDateSync(true)}
                  >
                    <RefreshCw size={14} />
                    <span>
                      {locale === 'en'
                        ? `Sync File Dates (${unsyncedDateCount})`
                        : `同步真實日期 (${unsyncedDateCount})`}
                    </span>
                  </button>
                )
              )}

              {activeTab.kind === 'all' && tracks.length > 1 && storageMode === 'local' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleDeduplicateLibrary()}
                >
                  <Sparkles size={15} />
                  <span>{t('清理重複')}</span>
                </button>
              )}

              {/* v1.21：Android 無法讀取音檔旁的 .lrc，改匯入整份歌詞包 */}
              {activeTab.kind === 'all' && tracks.length > 0 && storageMode === 'local' && (
                <LyricsPackImportButton
                  onImport={(f) => void handleImportLyricsPack(f)}
                  className="btn btn-ghost btn-sm file-label-btn"
                />
              )}

              {activeTab.kind === 'playlist' && sortField !== 'custom' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleApplyCurrentSortToPlaylist()}
                >
                  {t('套用此排序作為歌單新順序')}
                </button>
              )}
            </div>
          )}

          {isLoading ? (
            <div className="empty-state">
              <p>{t('正在載入音樂庫...')}</p>
            </div>
          ) : tracks.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon-circle">
                <Music2 size={36} />
              </div>
              <h2>歡迎使用 余音 Echo 個人音樂播放器 ({APP_VERSION})</h2>
              <p>
                支援零拷貝秒速綁定上千首音樂資料夾、10 段圖形等化器、同步動態歌詞、睡眠定時、倍速與 A-B 區間循環！
              </p>
              <div className="empty-actions">
                {hasNativeDirPicker && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handlePickNativeDirectory()}
                  >
                    <FolderOpen size={18} />
                    直接綁定音樂資料夾（千首 1 秒首選）
                  </button>
                )}

                <label htmlFor={ZIP_INPUT_ID} className="btn btn-secondary file-label-btn">
                  <Archive size={18} />
                  秒速掛載 .zip 音樂包
                </label>

                <label htmlFor={BATCH_INPUT_ID} className="btn btn-secondary file-label-btn">
                  <Files size={18} />
                  批次選取音檔
                </label>

                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void handleLoadDemoTracks()}
                >
                  <Sparkles size={18} />
                  載入 5 首範例曲目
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
            ) : activeTab.kind === 'folders' ? (
              <FolderCategoryGrid
                tracks={filterTracksByQuery(tracks, searchQuery)}
                onSelectFolder={(folder) =>
                  setActiveTab({ kind: 'folders', selectedFolder: folder })
                }
                onPlayFolderAll={(_folder, trackIds) => {
                  if (trackIds.length > 0) {
                    player.playTrackFromList(trackIds[0], trackIds);
                  }
                }}
              />
            ) : activeTab.kind === 'insights' ? (
              <>
                <CategoryKindSwitch value="insights" onChange={(kind) => switchTab({ kind })} />
                <LibraryInsights
                  tracks={tracks}
                  onOpenGenre={(genre) => setActiveTab({ kind: 'genres', selectedGenre: genre })}
                  onOpenLanguage={(lang) => setActiveTab({ kind: 'languages', selectedLanguage: lang })}
                />
              </>
            ) : activeTab.kind === 'genres' ? (
              <>
                <CategoryKindSwitch
                  value="genres"
                  onChange={(kind) => switchTab({ kind })}
                />
                <GenreCategoryGrid
                  tracks={filterTracksByQuery(tracks, searchQuery)}
                  onSelectGenre={(genre) =>
                    setActiveTab({ kind: 'genres', selectedGenre: genre })
                  }
                  onPlayGenreAll={(_genre, trackIds) => {
                    if (trackIds.length > 0) {
                      player.playTrackFromList(trackIds[0], trackIds);
                    }
                  }}
                />
              </>
            ) : activeTab.kind === 'seasons' ? (
              <>
                <CategoryKindSwitch value="seasons" onChange={(kind) => switchTab({ kind })} />
                {seasonGrid}
              </>
            ) : (
              <>
                <CategoryKindSwitch
                  value="languages"
                  onChange={(kind) => switchTab({ kind })}
                />
                {/* 手機底部沒有季節鈕，從這個分類頁最上面直接進 */}
                <section className="mobile-season-block">
                  <h2>{t('季節')}</h2>
                  {seasonGrid}
                </section>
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
              </>
            )
          ) : displayedTracks.length === 0 ? (
            <div className="empty-state empty-state--compact">
              <h3>此列表中尚無符合的歌曲</h3>
              <p>
                {activeTab.kind === 'playlist'
                  ? '可從「全部音樂」點擊歌曲右側選單（或開啟「多選」批次勾選）將歌曲加入此歌單！'
                  : '請嘗試清除搜尋關鍵字或開始播放音樂以累積紀錄。'}
              </p>
            </div>
          ) : (
            <SortableTrackList
              tracks={displayedTracks}
              currentTrackId={player.currentTrackId}
              isPlaying={player.isPlaying}
              density={listDensity}
              allowCustomReorder={canCustomReorder}
              isInsidePlaylist={activeTab.kind === 'playlist'}
              isSelectionMode={isSelectionMode}
              selectedTrackIds={selectedTrackIds}
              onToggleSelectTrack={(id) => {
                setSelectedTrackIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                });
              }}
              onPlayTrack={(id) =>
                player.playTrackFromList(
                  id,
                  displayedTracks.map((t) => t.id)
                )
              }
              onTogglePlayPause={() => void player.togglePlayPause()}
              onReorder={(newIds) => void handleReorderPlaylistTracks(newIds)}
              onPlayNext={(t) => {
                player.insertPlayNext(t.id);
                showToast(`已插播為下一首：「${t.title}」`);
              }}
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

      <PlayerBar
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        duration={player.duration}
        repeatMode={player.repeatMode}
        isShuffle={player.isShuffle}
        volume={player.volume}
        isMuted={player.isMuted}
        playbackRate={player.playbackRate}
        eqEnabled={player.eqSettings.enabled}
        abLoop={player.abLoop}
        sleepTimerMode={player.sleepTimerMode}
        sleepRemainingSec={player.sleepRemainingSec}
        queueCount={player.effectiveQueueIds.length}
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
        onAddToPlaylist={(t) => setAddingTrackToPlaylist(t)}
        onEditTrack={(t) => setEditingTrack(t)}
        onOpenLyrics={() => setLyricsOpen(true)}
        onSaveLyrics={handleSaveLyrics}
        onImportLyricsPack={storageMode === 'local' ? (f) => void handleImportLyricsPack(f) : undefined}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onOpenQueue={() => setQueueOpen(true)}
        onSelectArtist={(artist) => switchTab({ kind: 'artists', selectedArtist: artist })}
      />

      <nav className="mobile-bottom-nav mobile-only" aria-label={t('音樂庫')}>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab.kind === 'all' ? 'is-active' : ''}`}
          onClick={() => switchTab({ kind: 'all' })}
        >
          <Music2 size={19} />
          <span>{t('歌曲')}</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab.kind === 'artists' ? 'is-active' : ''}`}
          onClick={() => switchTab({ kind: 'artists' })}
        >
          <User size={19} />
          <span>{t('創作者')}</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${
            activeTab.kind === 'languages' ||
            activeTab.kind === 'genres' ||
            activeTab.kind === 'seasons' ||
            activeTab.kind === 'insights'
              ? 'is-active'
              : ''
          }`}
          onClick={() => switchTab({ kind: 'languages' })}
        >
          <Tags size={19} />
          <span>{locale === 'en' ? 'Lang / Genre' : '語言／風格'}</span>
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
          <ListMusic size={19} />
          <span>{t('歌單')}</span>
        </button>
      </nav>
      </>
      )}

      {toastMsg && (
        <div className="toast-banner" role="status" aria-live="polite">
          <CheckCircle2 size={16} className="toast-icon" />
          <span>{toastMsg}</span>
        </div>
      )}

      <BulkImportModal
        isOpen={bulkImportModalOpen}
        supportsDirectoryPicker={hasNativeDirPicker}
        onClose={() => setBulkImportModalOpen(false)}
        onPickNativeDirectory={() => void handlePickNativeDirectory()}
        onPickNativeFiles={() => void handlePickNativeFiles()}
        webkitFolderInputId={WEBKIT_FOLDER_INPUT_ID}
        batchInputId={BATCH_INPUT_ID}
        audioInputId={AUDIO_INPUT_ID}
        zipInputId={ZIP_INPUT_ID}
      />

      <EqualizerModal
        isOpen={equalizerOpen}
        onClose={() => setEqualizerOpen(false)}
        isPlaying={player.isPlaying}
        hasCurrentTrack={Boolean(player.currentTrack)}
        eqSettings={player.eqSettings}
        playbackRate={player.playbackRate}
        abLoop={player.abLoop}
        sleepTimerMode={player.sleepTimerMode}
        sleepRemainingSec={player.sleepRemainingSec}
        onSetEqEnabled={player.setEqEnabled}
        onSelectEqPreset={player.selectEqPreset}
        onSetEqBandGain={player.setEqBandGain}
        onSetPlaybackRate={player.setPlaybackRate}
        onToggleAbLoopStep={player.toggleAbLoopStep}
        onClearAbLoop={player.clearAbLoop}
        onSetSleepTimerMinutes={player.setSleepTimerMinutes}
        onSetSleepTimerEndOfTrack={player.setSleepTimerEndOfTrack}
        onCancelSleepTimer={player.cancelSleepTimer}
        ensureAudioGraphAttached={player.ensureAudioGraphAttached}
      />

      <LyricsModal
        isOpen={lyricsOpen}
        onClose={() => setLyricsOpen(false)}
        track={player.currentTrack}
        currentTime={player.currentTime}
        onSeekTo={player.seekTo}
        onSaveLyrics={handleSaveLyrics}
        onImportLyricsPack={storageMode === 'local' ? (f) => void handleImportLyricsPack(f) : undefined}
      />

      <QueueModal
        isOpen={queueOpen}
        onClose={() => setQueueOpen(false)}
        queueIds={player.effectiveQueueIds}
        allTracks={tracks}
        currentTrackId={player.currentTrackId}
        isPlaying={player.isPlaying}
        onJumpToTrack={player.jumpToQueueTrack}
        onRemoveFromQueue={player.removeFromQueue}
        onReorderUpcoming={player.reorderUpcomingQueue}
        onClearUpcoming={player.clearUpcomingQueue}
      />

      <TrackEditModal
        track={editingTrack}
        onClose={() => setEditingTrack(null)}
        onSave={handleSaveTrackEdit}
        getFileLocation={getTrackFileLocation}
        onNotify={showToast}
      />

      <BatchSeasonModal
        trackCount={selectedTrackIds.size}
        isOpen={isBatchSeasonOpen}
        onClose={() => setIsBatchSeasonOpen(false)}
        onApply={handleBulkSeasonSelected}
      />
      <BatchTagModal
        isOpen={isBatchTagOpen}
        trackCount={selectedTrackIds.size}
        onClose={() => setIsBatchTagOpen(false)}
        onApply={handleBulkTagSelected}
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
        bulkTrackIds={bulkAddTrackIds}
        playlists={playlists}
        onClose={() => {
          setAddingTrackToPlaylist(null);
          setBulkAddTrackIds([]);
        }}
        onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
        onAddBulkTracksToPlaylist={handleAddBulkTracksToPlaylist}
        onQuickCreateAndAdd={handleQuickCreatePlaylistAndAdd}
      />

      <StorageSettingsModal
        isOpen={settingsOpen}
        trackCount={tracks.length}
        playlistCount={playlists.length}
        storageMode={storageMode}
        remoteServerUrl={remoteServerUrl}
        themeMode={themeMode}
        onChangeTheme={setThemeMode}
        dynamicAccentEnabled={dynamicAccentEnabled}
        onToggleDynamicAccent={() => setDynamicAccentEnabled((prev) => !prev)}
        onSwitchToLocalMode={handleSwitchToLocalMode}
        onConnectRemoteServer={handleConnectRemoteServer}
        onClose={() => setSettingsOpen(false)}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onForceRefreshApp={handleForceRefreshApp}
        onDeduplicateLibrary={handleDeduplicateLibrary}
        onClearAll={async () => {
          await repository.clearAllLocalData();
          await reloadData();
          showToast('已清空本機匯入曲庫與歌單');
        }}
      />
    </div>
  );
};

/** 「語言／風格」分類切換（手機底部只有一個入口，進來後可切換） */
const CategoryKindSwitch: React.FC<{
  value: 'languages' | 'genres' | 'seasons' | 'insights';
  onChange: (kind: 'languages' | 'genres' | 'seasons' | 'insights') => void;
}> = ({ value, onChange }) => {
  const { t } = useI18n();
  const SeasonIcon = SEASON_ICONS[getCurrentSeason()];
  return (
    <div className="category-kind-switch" role="tablist" aria-label="分類方式">
      <button
        type="button"
        role="tab"
        aria-selected={value === 'languages'}
        className={value === 'languages' ? 'is-active' : ''}
        onClick={() => onChange('languages')}
      >
        <Globe size={15} /> {t('依語言')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'genres'}
        className={value === 'genres' ? 'is-active' : ''}
        onClick={() => onChange('genres')}
      >
        <Tags size={15} /> {t('依風格')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'seasons'}
        className={value === 'seasons' ? 'is-active' : ''}
        onClick={() => onChange('seasons')}
      >
        <SeasonIcon size={15} /> {t('依季節')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'insights'}
        className={value === 'insights' ? 'is-active' : ''}
        onClick={() => onChange('insights')}
      >
        <BarChart3 size={15} /> {t('分析')}
      </button>
    </div>
  );
};
