import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IMusicRepository } from '../repositories/IMusicRepository';
import { RepeatMode, Track } from '../types/music';
import {
  AudioEqualizerEngine,
  EQ_PRESETS,
  EqPresetId,
  EqSettings,
  loadSavedEqSettings,
  saveEqSettings,
} from '../utils/equalizer';
import { buildShuffledOrder } from '../utils/sorter';
import { extractCoverFromAudioBlob } from '../utils/audioParser';

export type SleepTimerMode = 'off' | 'countdown' | 'end_of_track';

export interface AbLoopState {
  a: number | null;
  b: number | null;
}

const COVER_HEAD_BYTES = 3 * 1024 * 1024;
const LAST_PLAYBACK_STORAGE_KEY = 'musebox_last_playback_v1';

interface SavedPlaybackSnapshot {
  trackId: string;
  currentTime: number;
  duration: number;
  queueIds: string[];
  savedAt: number;
}

function readSavedPlaybackSnapshot(): SavedPlaybackSnapshot | null {
  try {
    const raw = localStorage.getItem(LAST_PLAYBACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPlaybackSnapshot>;
    if (!parsed || typeof parsed.trackId !== 'string' || !parsed.trackId) return null;
    return {
      trackId: parsed.trackId,
      currentTime:
        typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime) && parsed.currentTime >= 0
          ? parsed.currentTime
          : 0,
      duration:
        typeof parsed.duration === 'number' && Number.isFinite(parsed.duration) && parsed.duration > 0
          ? parsed.duration
          : 0,
      queueIds: Array.isArray(parsed.queueIds)
        ? parsed.queueIds.filter((x): x is string => typeof x === 'string')
        : [],
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeSavedPlaybackSnapshot(snapshot: SavedPlaybackSnapshot): void {
  try {
    localStorage.setItem(
      LAST_PLAYBACK_STORAGE_KEY,
      JSON.stringify({
        ...snapshot,
        queueIds: snapshot.queueIds.slice(0, 3000),
      })
    );
  } catch {
    // 忽略儲存空間不足等非致命錯誤
  }
}

/** 讀出音檔內嵌封面；http(s) 音檔（Android App、音樂主機）先只讀檔頭，省流量 */
async function readCoverFromUrl(url: string): Promise<string | null> {
  if (url.startsWith('blob:')) {
    return extractCoverFromAudioBlob(await (await fetch(url)).blob());
  }
  const res = await fetch(url, { headers: { Range: `bytes=0-${COVER_HEAD_BYTES - 1}` } });
  if (!res.ok) return null;
  const head = await res.blob();
  const cover = await extractCoverFromAudioBlob(head);
  if (cover || head.size < COVER_HEAD_BYTES) return cover;
  // MP4／M4A 的檔案不完整就解析不了，這種格式才讀整個檔案
  const signature = await head.slice(4, 8).text();
  if (signature !== 'ftyp') return null;
  const full = await fetch(url);
  return full.ok ? extractCoverFromAudioBlob(await full.blob()) : null;
}

interface UseAudioPlayerOptions {
  repository: IMusicRepository;
  allTracks: Track[];
  /** v3：限定只能播放這些歌（依此順序）；null 表示不限制 */
  allowedTrackIds?: string[] | null;
  onTrackPlayed?: (trackId: string) => void;
  onDurationResolved?: (trackId: string, durationSec: number) => void;
  onCoverResolved?: (trackId: string, coverDataUrl: string) => void;
  onTrackSourceMissing?: (track: Track | undefined) => void;
  onPlaybackError?: (track: Track | undefined) => void;
  onSleepTimerTriggered?: () => void;
  onPlaybackRestored?: (
    track: Track,
    resumeTimeSec: number,
    status: 'auto_playing' | 'waiting_gesture' | 'needs_permission'
  ) => void;
}

export function useAudioPlayer({
  repository,
  allTracks,
  allowedTrackIds = null,
  onTrackPlayed,
  onDurationResolved,
  onCoverResolved,
  onTrackSourceMissing,
  onPlaybackError,
  onSleepTimerTriggered,
  onPlaybackRestored,
}: UseAudioPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const consecutiveErrorRef = useRef(0);
  // v2.21.4：記錄是否在背景被外部 App／系統暫停，下次播放強制 audio.load() 重建 Android AudioTrack 防「秒數在跑但無聲」
  const needsFreshAudioTrackRef = useRef(false);
  // v1.20：播到一半出錯時，同一首先原地重試（最多 2 次）再決定是否跳下一首
  const midPlayRecoveryRef = useRef<{ trackId: string | null; count: number }>({ trackId: null, count: 0 });
  const eqEngineRef = useRef<AudioEqualizerEngine | null>(null);
  const coverCheckedIdsRef = useRef<Set<string>>(new Set());
  const pendingSeekSecRef = useRef<number | null>(null);
  const lastSavedAtRef = useRef<number>(0);
  const restoredForRepoRef = useRef<IMusicRepository | null>(null);
  const waitingAutoplayGestureRef = useRef(false);

  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [baseQueueIds, setBaseQueueIds] = useState<string[]>([]);
  const [shuffledQueueIds, setShuffledQueueIds] = useState<string[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    const saved = localStorage.getItem('musebox_repeat');
    return saved === 'all' || saved === 'one' || saved === 'off' ? saved : 'all';
  });
  const [isShuffle, setIsShuffle] = useState<boolean>(() => {
    return localStorage.getItem('musebox_shuffle') === 'true';
  });
  const [volume, setVolumeState] = useState<number>(() => {
    // 沒存過時 Number(null) 會變成 0（靜音），要先當成沒有值
    const saved = parseFloat(localStorage.getItem('musebox_volume') ?? '');
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.85;
  });
  const [isMuted, setIsMuted] = useState(false);

  // 倍速播放 (0.5x ~ 2.0x)
  const [playbackRate, setPlaybackRateState] = useState<number>(() => {
    const saved = Number(localStorage.getItem('musebox_speed'));
    return Number.isFinite(saved) && saved >= 0.5 && saved <= 2.0 ? saved : 1.0;
  });

  // A-B 區間循環
  const [abLoop, setAbLoop] = useState<AbLoopState>({ a: null, b: null });

  // 睡眠定時器
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);

  // 10 段圖形等化器狀態
  const [eqSettings, setEqSettings] = useState<EqSettings>(() => loadSavedEqSettings());

  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);
  const currentTrack = currentTrackId ? trackMap.get(currentTrackId) ?? null : null;

  const effectiveQueueIds = useMemo(() => {
    const raw = isShuffle ? shuffledQueueIds : baseQueueIds;
    if (allowedTrackIds) {
      if (!isShuffle) return allowedTrackIds;
      const allowed = new Set(allowedTrackIds);
      const kept = raw.filter((id) => allowed.has(id));
      const keptSet = new Set(kept);
      return [...kept, ...allowedTrackIds.filter((id) => !keptSet.has(id))];
    }
    return raw.filter((id) => trackMap.has(id));
  }, [allowedTrackIds, isShuffle, shuffledQueueIds, baseQueueIds, trackMap]);

  /** 沒有指定佇列時可播放的歌 */
  const fallbackQueueIds = useMemo(
    () => allowedTrackIds ?? allTracks.map((t) => t.id),
    [allowedTrackIds, allTracks]
  );
  const isCurrentAllowed =
    !allowedTrackIds || (currentTrackId !== null && allowedTrackIds.includes(currentTrackId));

  // 掛載持久化 DOM <audio> 元素，提升 Windows 與 Android 背景播放穩定度
  useEffect(() => {
    let mountedEl = audioRef.current;
    if (!mountedEl) {
      const audio = document.createElement('audio');
      audio.preload = 'auto';
      audio.setAttribute('playsinline', '');
      audio.style.display = 'none';
      document.body.appendChild(audio);
      audioRef.current = audio;
      mountedEl = audio;
    }
    if (!eqEngineRef.current) {
      eqEngineRef.current = new AudioEqualizerEngine();
    }
    return () => {
      if (activeObjectUrlRef.current) {
        repository.releaseTrackAudioUrl(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      eqEngineRef.current?.dispose();
      eqEngineRef.current = null;
      if (mountedEl && mountedEl.parentNode) {
        mountedEl.pause();
        mountedEl.removeAttribute('src');
        mountedEl.parentNode.removeChild(mountedEl);
        audioRef.current = null;
      }
    };
  }, [repository]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = isMuted;
    localStorage.setItem('musebox_volume', String(volume));
  }, [volume, isMuted]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
    localStorage.setItem('musebox_speed', String(playbackRate));
  }, [playbackRate]);

  useEffect(() => {
    localStorage.setItem('musebox_repeat', repeatMode);
  }, [repeatMode]);

  useEffect(() => {
    localStorage.setItem('musebox_shuffle', String(isShuffle));
  }, [isShuffle]);

  // 同步等化器設定
  useEffect(() => {
    saveEqSettings(eqSettings);
    const audio = audioRef.current;
    const engine = eqEngineRef.current;
    if (!audio || !engine) return;
    if (eqSettings.enabled) {
      engine.ensureAttached(audio, eqSettings);
    } else {
      engine.applySettings(eqSettings);
    }
  }, [eqSettings]);

  const ensureAudioGraphAttached = useCallback(() => {
    const audio = audioRef.current;
    const engine = eqEngineRef.current;
    if (!audio || !engine) return null;
    engine.ensureAttached(audio, eqSettings);
    return engine.getAnalyser();
  }, [eqSettings]);

  // 睡眠定時器倒數計時（僅在 countdown 模式下啟動每秒計時）
  useEffect(() => {
    if (sleepTimerMode !== 'countdown') return;
    if (sleepRemainingSec <= 0) {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        audio.pause();
      }
      setIsPlaying(false);
      setSleepTimerMode('off');
      onSleepTimerTriggered?.();
      return;
    }
    const timer = window.setInterval(() => {
      setSleepRemainingSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepTimerMode, sleepRemainingSec, onSleepTimerTriggered]);

  const setSleepTimerMinutes = useCallback((minutes: number) => {
    if (minutes <= 0) {
      setSleepTimerMode('off');
      setSleepRemainingSec(0);
      return;
    }
    setSleepTimerMode('countdown');
    setSleepRemainingSec(Math.round(minutes * 60));
  }, []);

  const setSleepTimerEndOfTrack = useCallback(() => {
    setSleepTimerMode('end_of_track');
    setSleepRemainingSec(0);
  }, []);

  const cancelSleepTimer = useCallback(() => {
    setSleepTimerMode('off');
    setSleepRemainingSec(0);
  }, []);

  const loadAndPlayTrack = useCallback(
    async (
      trackId: string,
      autoPlay = true,
      options?: { startTime?: number; silentOnMissing?: boolean }
    ): Promise<'playing' | 'paused' | 'autoplay_blocked' | 'missing'> => {
      const audio = audioRef.current;
      if (!audio) return 'missing';

      const track = trackMap.get(trackId);
      const startTime =
        options?.startTime && Number.isFinite(options.startTime) && options.startTime > 0
          ? options.startTime
          : 0;

      const url = await repository.getTrackAudioUrl(trackId);
      if (!url) {
        setIsPlaying(false);
        if (options?.silentOnMissing) {
          // 重啟還原時若本機資料夾尚需使用者點擊授權，先靜默還原曲目與進度在播放列上
          setCurrentTrackId(trackId);
          setCurrentTime(startTime);
          if (track?.duration) {
            setDuration(track.duration);
          }
          pendingSeekSecRef.current = startTime > 0 ? startTime : null;
          return 'missing';
        }
        onTrackSourceMissing?.(track);
        return 'missing';
      }

      if (activeObjectUrlRef.current) {
        repository.releaseTrackAudioUrl(activeObjectUrlRef.current);
      }
      activeObjectUrlRef.current = url;
      waitingAutoplayGestureRef.current = false;
      midPlayRecoveryRef.current = { trackId, count: 0 };

      setCurrentTrackId(trackId);
      setCurrentTime(startTime);
      setAbLoop({ a: null, b: null });

      if (track?.duration) {
        setDuration(track.duration);
      }

      pendingSeekSecRef.current = startTime > 0 ? startTime : null;

      audio.src = url;
      audio.playbackRate = playbackRate;
      audio.load();

      if (eqSettings.enabled && eqEngineRef.current) {
        eqEngineRef.current.ensureAttached(audio, eqSettings);
      }

      let outcome: 'playing' | 'paused' | 'autoplay_blocked' = 'paused';

      if (autoPlay) {
        try {
          eqEngineRef.current?.resumeIfNeeded();
          await audio.play();
          consecutiveErrorRef.current = 0;
          setIsPlaying(true);
          onTrackPlayed?.(trackId);
          outcome = 'playing';
        } catch (err) {
          setIsPlaying(false);
          const name = (err as { name?: string })?.name;
          outcome = name === 'NotAllowedError' ? 'autoplay_blocked' : 'paused';
        }
      } else {
        setIsPlaying(false);
      }

      // v1.14：本機曲目若尚無內嵌封面，於播放啟動後背景零延遲補抓並持久化
      if (
        !track?.coverDataUrl &&
        !coverCheckedIdsRef.current.has(trackId)
      ) {
        coverCheckedIdsRef.current.add(trackId);
        void readCoverFromUrl(url)
          .then((coverDataUrl) => {
            if (coverDataUrl) {
              onCoverResolved?.(trackId, coverDataUrl);
            }
          })
          .catch(() => {
            // 背景封面擷取失敗不影響播放
          });
      }

      return outcome;
    },
    [
      repository,
      trackMap,
      playbackRate,
      eqSettings,
      onTrackPlayed,
      onCoverResolved,
      onTrackSourceMissing,
    ]
  );

  const playTrackFromList = useCallback(
    (trackId: string, contextTrackIds: string[]) => {
      const queue = contextTrackIds.length > 0 ? contextTrackIds : [trackId];
      setBaseQueueIds(queue);
      if (isShuffle) {
        setShuffledQueueIds(buildShuffledOrder(queue, trackId));
      }
      void loadAndPlayTrack(trackId, true);
    },
    [isShuffle, loadAndPlayTrack]
  );

  /** 插播為下一首（Play Next） */
  const insertPlayNext = useCallback(
    (trackId: string) => {
      const insertAfterCurrent = (prev: string[]) => {
        const cleaned = prev.filter((id) => id !== trackId);
        if (!currentTrackId) return [trackId, ...cleaned];
        const idx = cleaned.indexOf(currentTrackId);
        if (idx < 0) return [trackId, ...cleaned];
        const next = [...cleaned];
        next.splice(idx + 1, 0, trackId);
        return next;
      };
      setBaseQueueIds(insertAfterCurrent);
      if (isShuffle) {
        setShuffledQueueIds(insertAfterCurrent);
      }
    },
    [currentTrackId, isShuffle]
  );

  /** 加入待播佇列尾端（支援單首與多選批次加入） */
  const enqueueTracks = useCallback(
    (trackIds: string[]) => {
      if (trackIds.length === 0) return;
      const appendUnique = (prev: string[]) => {
        const existing = new Set(prev);
        const toAdd = trackIds.filter((id) => !existing.has(id));
        return [...prev, ...toAdd];
      };
      setBaseQueueIds(appendUnique);
      if (isShuffle) {
        setShuffledQueueIds(appendUnique);
      }
    },
    [isShuffle]
  );

  const removeFromQueue = useCallback((trackId: string) => {
    setBaseQueueIds((prev) => prev.filter((id) => id !== trackId));
    setShuffledQueueIds((prev) => prev.filter((id) => id !== trackId));
  }, []);

  const reorderUpcomingQueue = useCallback(
    (fromTrackId: string, toTrackId: string) => {
      if (fromTrackId === toTrackId) return;
      const moveInList = (list: string[]) => {
        const curIdx = currentTrackId ? list.indexOf(currentTrackId) : -1;
        const startOffset = curIdx >= 0 ? curIdx + 1 : 0;
        const head = list.slice(0, startOffset);
        const upcoming = list.slice(startOffset);
        const oldIdx = upcoming.indexOf(fromTrackId);
        const newIdx = upcoming.indexOf(toTrackId);
        if (oldIdx < 0 || newIdx < 0) return list;
        const nextUpcoming = [...upcoming];
        const [moved] = nextUpcoming.splice(oldIdx, 1);
        nextUpcoming.splice(newIdx, 0, moved);
        return [...head, ...nextUpcoming];
      };
      if (isShuffle) {
        setShuffledQueueIds(moveInList);
      } else {
        setBaseQueueIds(moveInList);
      }
    },
    [currentTrackId, isShuffle]
  );

  const clearUpcomingQueue = useCallback(() => {
    if (!currentTrackId) {
      setBaseQueueIds([]);
      setShuffledQueueIds([]);
      return;
    }
    setBaseQueueIds([currentTrackId]);
    setShuffledQueueIds([currentTrackId]);
  }, [currentTrackId]);

  const jumpToQueueTrack = useCallback(
    (trackId: string) => {
      void loadAndPlayTrack(trackId, true);
    },
    [loadAndPlayTrack]
  );

  const syncQueueOrder = useCallback(
    (orderedTrackIds: string[]) => {
      setBaseQueueIds(orderedTrackIds);
      if (isShuffle) {
        setShuffledQueueIds((prev) => {
          const validSet = new Set(orderedTrackIds);
          const kept = prev.filter((id) => validSet.has(id));
          const missing = orderedTrackIds.filter((id) => !kept.includes(id));
          return [...kept, ...missing];
        });
      }
    },
    [isShuffle]
  );

  const togglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentTrackId || (!isPlaying && !isCurrentAllowed)) {
      if (fallbackQueueIds.length > 0) {
        const startId = isShuffle
          ? fallbackQueueIds[Math.floor(Math.random() * fallbackQueueIds.length)]
          : fallbackQueueIds[0];
        playTrackFromList(startId, fallbackQueueIds);
      }
      return;
    }

    if (audio.paused || !isPlaying) {
      waitingAutoplayGestureRef.current = false;
      eqEngineRef.current?.resumeIfNeeded();
      const resumePos =
        pendingSeekSecRef.current ??
        (Number.isFinite(audio.currentTime) && audio.currentTime > 0 ? audio.currentTime : currentTime);

      // v2.21.4：若音訊出錯、無來源、readyState < 2、或在背景被打斷過（防 WebView 殭屍靜音 AudioTrack），強制重載重建音訊輸出
      if (audio.error || !audio.src || audio.readyState < 2 || needsFreshAudioTrackRef.current) {
        needsFreshAudioTrackRef.current = false;
        await loadAndPlayTrack(currentTrackId, true, { startTime: resumePos });
        return;
      }
      try {
        if (pendingSeekSecRef.current !== null && Number.isFinite(audio.duration) && audio.duration > 0) {
          const target =
            pendingSeekSecRef.current >= audio.duration - 3
              ? 0
              : Math.min(pendingSeekSecRef.current, Math.max(0, audio.duration - 2));
          audio.currentTime = target;
          setCurrentTime(target);
          pendingSeekSecRef.current = null;
        }
        // v2.21.2：防止 Android WebView MediaCodec 死鎖導致 audio.play() 永遠 pending（1.8 秒超時即強制重載自癒）
        await Promise.race([
          audio.play(),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error('play_timeout')), 1800)
          ),
        ]);
        setIsPlaying(true);
      } catch {
        await loadAndPlayTrack(currentTrackId, true, { startTime: resumePos });
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTime, currentTrackId, fallbackQueueIds, isCurrentAllowed, isPlaying, isShuffle, loadAndPlayTrack, playTrackFromList]);

  const seekTo = useCallback(
    (targetSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || !currentTrackId) return;
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
      const clamped = Math.max(0, Math.min(targetSeconds, maxDur || targetSeconds));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [currentTrackId, duration]
  );

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || !currentTrackId) return;
      const base = Number.isFinite(audio.currentTime) ? audio.currentTime : currentTime;
      seekTo(base + deltaSeconds);
    },
    [currentTrackId, currentTime, seekTo]
  );

  const playNext = useCallback(
    (isAutoEnded = false) => {
      const audio = audioRef.current;
      if (!audio) return;

      // 睡眠定時「播完這首自動停止」模式
      if (isAutoEnded && sleepTimerMode === 'end_of_track') {
        setIsPlaying(false);
        setSleepTimerMode('off');
        audio.currentTime = 0;
        setCurrentTime(0);
        onSleepTimerTriggered?.();
        return;
      }

      if (isAutoEnded && repeatMode === 'one' && currentTrackId && isCurrentAllowed) {
        audio.currentTime = 0;
        void audio.play();
        onTrackPlayed?.(currentTrackId);
        return;
      }

      const queue =
        effectiveQueueIds.length > 0 ? effectiveQueueIds : fallbackQueueIds;
      if (queue.length === 0) {
        if (isAutoEnded) setIsPlaying(false);
        return;
      }

      const idx = currentTrackId ? queue.indexOf(currentTrackId) : -1;
      const isLast = idx === queue.length - 1;

      if (isLast && isAutoEnded && repeatMode === 'off') {
        setIsPlaying(false);
        audio.currentTime = 0;
        setCurrentTime(0);
        return;
      }

      const nextIdx = idx >= 0 ? (idx + 1) % queue.length : 0;
      void loadAndPlayTrack(queue[nextIdx], true);
    },
    [
      currentTrackId,
      effectiveQueueIds,
      fallbackQueueIds,
      isCurrentAllowed,
      loadAndPlayTrack,
      onSleepTimerTriggered,
      onTrackPlayed,
      repeatMode,
      sleepTimerMode,
    ]
  );

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (audio.currentTime > 3) {
      seekTo(0);
      return;
    }

    const queue =
      effectiveQueueIds.length > 0 ? effectiveQueueIds : fallbackQueueIds;
    if (queue.length === 0) return;

    const idx = currentTrackId ? queue.indexOf(currentTrackId) : -1;
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    void loadAndPlayTrack(queue[prevIdx], true);
  }, [currentTrackId, effectiveQueueIds, fallbackQueueIds, loadAndPlayTrack, seekTo]);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => {
      const next = !prev;
      if (next) {
        const source =
          !allowedTrackIds && baseQueueIds.length > 0 ? baseQueueIds : fallbackQueueIds;
        setShuffledQueueIds(buildShuffledOrder(source, currentTrackId ?? undefined));
      }
      return next;
    });
  }, [allowedTrackIds, baseQueueIds, currentTrackId, fallbackQueueIds]);

  const setVolume = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.max(0.5, Math.min(2.0, rate));
    setPlaybackRateState(clamped);
  }, []);

  // A-B 循環控制
  const toggleAbLoopStep = useCallback(() => {
    if (!currentTrackId) return;
    setAbLoop((prev) => {
      if (prev.a === null) {
        return { a: currentTime, b: null };
      }
      if (prev.b === null) {
        if (currentTime > prev.a + 0.8) {
          return { a: prev.a, b: currentTime };
        }
        return { a: currentTime, b: null };
      }
      return { a: null, b: null };
    });
  }, [currentTime, currentTrackId]);

  const clearAbLoop = useCallback(() => {
    setAbLoop({ a: null, b: null });
  }, []);

  // 等化器控制
  const setEqEnabled = useCallback((enabled: boolean) => {
    setEqSettings((prev) => ({ ...prev, enabled }));
  }, []);

  const selectEqPreset = useCallback((presetId: Exclude<EqPresetId, 'custom'>) => {
    const found = EQ_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setEqSettings({
      enabled: true,
      preset: presetId,
      gains: [...found.gains],
    });
  }, []);

  const setEqBandGain = useCallback((bandIndex: number, gainDb: number) => {
    setEqSettings((prev) => {
      const nextGains = [...prev.gains];
      nextGains[bandIndex] = Math.max(-12, Math.min(12, gainDb));
      return {
        enabled: true,
        preset: 'custom',
        gains: nextGains,
      };
    });
  }, []);

  // 綁定 HTMLAudioElement 原生事件（含 A-B 區間循環與解碼錯誤自動跳曲）
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    let stallTimer: number | null = null;
    const clearStallTimer = () => {
      if (stallTimer !== null) {
        window.clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const handleTimeUpdate = () => {
      clearStallTimer();
      const t = audio.currentTime || 0;
      if (abLoop.a !== null && abLoop.b !== null && abLoop.b > abLoop.a + 0.5 && t >= abLoop.b) {
        audio.currentTime = abLoop.a;
        setCurrentTime(abLoop.a);
        return;
      }
      setCurrentTime(t);
    };
    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        if (currentTrackId && (!currentTrack?.duration || currentTrack.duration <= 0)) {
          onDurationResolved?.(currentTrackId, audio.duration);
        }
        if (pendingSeekSecRef.current !== null) {
          const target =
            pendingSeekSecRef.current >= audio.duration - 3
              ? 0
              : Math.min(pendingSeekSecRef.current, Math.max(0, audio.duration - 2));
          audio.currentTime = target;
          setCurrentTime(target);
          pendingSeekSecRef.current = null;
        }
      }
    };
    const handlePlay = () => {
      clearStallTimer();
      consecutiveErrorRef.current = 0;
      eqEngineRef.current?.resumeIfNeeded();
      setIsPlaying(true);
    };
    const handlePause = () => {
      clearStallTimer();
      if (document.visibilityState === 'hidden') {
        needsFreshAudioTrackRef.current = true;
      }
      setIsPlaying(false);
    };
    const handleEnded = () => {
      clearStallTimer();
      playNext(true);
    };
    // v2.21.2：播到一半若因串流／WebView 管線卡死停在 waiting/stalled 超過 4.5 秒，自動原地重連續播
    const handleStallOrWaiting = () => {
      if (audio.paused || !audio.src || !currentTrackId) return;
      if (stallTimer !== null) return;
      const stalledPos = audio.currentTime;
      stallTimer = window.setTimeout(() => {
        stallTimer = null;
        if (audio.paused || !audio.src || !currentTrackId) return;
        const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (dur > 0 && stalledPos >= dur - 2) return;
        if (Math.abs(audio.currentTime - stalledPos) > 0.25) return;
        const recovery = midPlayRecoveryRef.current;
        if (recovery.trackId === currentTrackId && recovery.count < 2) {
          recovery.count += 1;
          console.warn('[Echo] stalled recovery at', stalledPos.toFixed(1));
          const src = audio.src;
          pendingSeekSecRef.current = stalledPos;
          audio.src = src;
          audio.load();
          eqEngineRef.current?.resumeIfNeeded();
          void audio.play().catch(() => setIsPlaying(false));
        }
      }, 4500);
    };
    const handleError = () => {
      if (!audio.src) return;
      const code = audio.error?.code;
      const pos = audio.currentTime;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      console.warn('[Echo] audio error', code, audio.error?.message, 'at', pos.toFixed(1), '/', dur.toFixed(1));
      // 播到一半（非一開始就打不開）的讀取或解碼錯誤：重新載入同一個來源並從出錯位置接著播
      const recovery = midPlayRecoveryRef.current;
      if (
        currentTrackId &&
        recovery.trackId === currentTrackId &&
        recovery.count < 2 &&
        pos > 1 &&
        (dur <= 0 || pos < dur - 5) &&
        code !== 4 /* MEDIA_ERR_SRC_NOT_SUPPORTED */
      ) {
        recovery.count += 1;
        const src = audio.src;
        // 解碼錯誤多半是某一小段資料壞掉，往後跳 1 秒越過它；讀取中斷則從原位置續播
        pendingSeekSecRef.current = pos + (code === 3 ? 1 : 0);
        audio.src = src;
        audio.load();
        void audio.play().catch(() => undefined);
        return;
      }
      if (dur > 0 && pos >= dur - 3) {
        // 只差最後幾秒就結束：當作播完，直接下一首，不顯示損毀提示
        playNext(true);
        return;
      }
      consecutiveErrorRef.current += 1;
      onPlaybackError?.(currentTrack ?? undefined);
      if (consecutiveErrorRef.current <= 5) {
        window.setTimeout(() => playNext(true), 450);
      } else {
        setIsPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('playing', clearStallTimer);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('stalled', handleStallOrWaiting);
    audio.addEventListener('waiting', handleStallOrWaiting);
    audio.addEventListener('error', handleError);

    return () => {
      clearStallTimer();
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('playing', clearStallTimer);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('stalled', handleStallOrWaiting);
      audio.removeEventListener('waiting', handleStallOrWaiting);
      audio.removeEventListener('error', handleError);
    };
  }, [abLoop.a, abLoop.b, currentTrack, currentTrackId, onDurationResolved, onPlaybackError, playNext]);

  // v1.15：自動保存當前播放曲目、精準進度秒數與佇列（每 2 秒節流＋離開/暫停即時保存）
  const persistCurrentSnapshot = useCallback(() => {
    if (!currentTrackId) return;
    const audio = audioRef.current;
    const liveTime =
      audio && Number.isFinite(audio.currentTime) && audio.currentTime > 0
        ? audio.currentTime
        : currentTime;
    const liveDur =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : duration;
    writeSavedPlaybackSnapshot({
      trackId: currentTrackId,
      currentTime: liveTime,
      duration: liveDur,
      queueIds: baseQueueIds.length > 0 ? baseQueueIds : allTracks.map((t) => t.id),
      savedAt: Date.now(),
    });
    lastSavedAtRef.current = Date.now();
  }, [allTracks, baseQueueIds, currentTime, currentTrackId, duration]);

  useEffect(() => {
    if (!currentTrackId) return;
    const now = Date.now();
    if (now - lastSavedAtRef.current >= 2000 || !isPlaying) {
      persistCurrentSnapshot();
    }
  }, [currentTrackId, currentTime, isPlaying, persistCurrentSnapshot]);

  useEffect(() => {
    const handleBeforeLeave = () => persistCurrentSnapshot();
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentSnapshot();
        if (audioRef.current?.paused) {
          needsFreshAudioTrackRef.current = true;
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeLeave);
    window.addEventListener('pagehide', handleBeforeLeave);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeLeave);
      window.removeEventListener('pagehide', handleBeforeLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [persistCurrentSnapshot]);

  // v1.15：重啟或重新打開播放器時，自動從上次播放的歌曲與進度繼續播放
  useEffect(() => {
    if (allTracks.length === 0) return;
    if (restoredForRepoRef.current === repository) return;
    restoredForRepoRef.current = repository;

    if (currentTrackId) return;

    const saved = readSavedPlaybackSnapshot();
    if (!saved) return;

    const savedTrack = trackMap.get(saved.trackId);
    if (!savedTrack) return;
    if (allowedTrackIds && !allowedTrackIds.includes(saved.trackId)) return;

    const validQueue = saved.queueIds.filter((id) => trackMap.has(id));
    const queue = validQueue.length > 0 ? validQueue : allTracks.map((t) => t.id);
    setBaseQueueIds(queue);
    if (isShuffle) {
      setShuffledQueueIds(buildShuffledOrder(queue, saved.trackId));
    }

    const resumeTime =
      saved.duration > 0 && saved.currentTime >= saved.duration - 3 ? 0 : saved.currentTime;

    let disposed = false;
    let cleanupGesture: (() => void) | null = null;

    void loadAndPlayTrack(saved.trackId, true, {
      startTime: resumeTime,
      silentOnMissing: true,
    }).then((outcome) => {
      if (disposed) return;
      if (outcome === 'playing') {
        onPlaybackRestored?.(savedTrack, resumeTime, 'auto_playing');
      } else if (outcome === 'autoplay_blocked') {
        waitingAutoplayGestureRef.current = true;
        onPlaybackRestored?.(savedTrack, resumeTime, 'waiting_gesture');

        const resumeOnFirstGesture = () => {
          if (!waitingAutoplayGestureRef.current) {
            cleanupGesture?.();
            return;
          }
          waitingAutoplayGestureRef.current = false;
          cleanupGesture?.();
          const audio = audioRef.current;
          if (audio && audio.paused && audio.src) {
            eqEngineRef.current?.resumeIfNeeded();
            void audio
              .play()
              .then(() => setIsPlaying(true))
              .catch(() => {
                // 若仍失敗交由使用者手動按播放鍵
              });
          }
        };

        window.addEventListener('pointerdown', resumeOnFirstGesture, { once: true, capture: true });
        window.addEventListener('keydown', resumeOnFirstGesture, { once: true, capture: true });
        cleanupGesture = () => {
          window.removeEventListener('pointerdown', resumeOnFirstGesture, { capture: true });
          window.removeEventListener('keydown', resumeOnFirstGesture, { capture: true });
        };
      } else if (outcome === 'missing') {
        onPlaybackRestored?.(savedTrack, resumeTime, 'needs_permission');
      }
    });

    return () => {
      disposed = true;
      cleanupGesture?.();
    };
  }, [
    allTracks,
    currentTrackId,
    isShuffle,
    loadAndPlayTrack,
    onPlaybackRestored,
    repository,
    trackMap,
  ]);

  // 綁定 Media Session API
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;

    if (currentTrack) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        // Android 鎖定畫面／通知列不支援 SVG，預設封面改用 PNG；內嵌封面依 data URL 取得真實 MIME
        artwork: currentTrack.coverDataUrl
          ? [
              {
                src: currentTrack.coverDataUrl,
                sizes: '240x240',
                type: /^data:([^;,]+)/.exec(currentTrack.coverDataUrl)?.[1] || 'image/jpeg',
              },
            ]
          : [
              { src: `${import.meta.env.BASE_URL}icon-192.png`, sizes: '192x192', type: 'image/png' },
              { src: `${import.meta.env.BASE_URL}icon-512.png`, sizes: '512x512', type: 'image/png' },
            ],
      });
    }

    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // ignore unsupported
      }
    };

    safeSetHandler('play', () => {
      const audio = audioRef.current;
      if (audio && audio.src) {
        eqEngineRef.current?.resumeIfNeeded();
        void audio.play().catch(() => {});
      } else {
        void togglePlayPause();
      }
    });
    safeSetHandler('pause', () => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        audio.pause();
      }
    });
    safeSetHandler('previoustrack', () => playPrev());
    safeSetHandler('nexttrack', () => playNext(false));
    safeSetHandler('seekbackward', (details) => seekBy(-(details.seekOffset || 10)));
    safeSetHandler('seekforward', (details) => seekBy(details.seekOffset || 10));
    safeSetHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seekTo(details.seekTime);
      }
    });

    return () => {
      safeSetHandler('play', null);
      safeSetHandler('pause', null);
      safeSetHandler('previoustrack', null);
      safeSetHandler('nexttrack', null);
      safeSetHandler('seekbackward', null);
      safeSetHandler('seekforward', null);
      safeSetHandler('seekto', null);
    };
  }, [playNext, playPrev, seekBy, seekTo, togglePlayPause]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) {
      return;
    }
    if (duration > 0 && Number.isFinite(duration)) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate,
          position: Math.min(currentTime, duration),
        });
      } catch {
        // ignore
      }
    }
  }, [currentTime, duration, playbackRate]);

  // Windows 電腦全域鍵盤快捷鍵：左右鍵短按切換上下首、長按連續快退／快進
  const shortcutsRef = useRef({
    seekBy,
    playNext,
    playPrev,
    toggleMute,
    togglePlayPause,
  });
  shortcutsRef.current = {
    seekBy,
    playNext,
    playPrev,
    toggleMute,
    togglePlayPause,
  };

  useEffect(() => {
    const LONG_PRESS_MS = 280;
    const SEEK_INTERVAL_MS = 120;
    const SEEK_STEP_SEC = 2;

    let activeArrowCode: 'ArrowLeft' | 'ArrowRight' | null = null;
    let didLongPressSeek = false;
    let holdTimer: number | null = null;
    let seekInterval: number | null = null;

    const clearArrowTimers = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (seekInterval !== null) {
        window.clearInterval(seekInterval);
        seekInterval = null;
      }
    };

    const resetArrowState = () => {
      clearArrowTimers();
      activeArrowCode = null;
      didLongPressSeek = false;
    };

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

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          void shortcutsRef.current.togglePlayPause();
        }
      } else if (
        (e.code === 'ArrowLeft' || e.code === 'ArrowRight') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        const code = e.code;
        if (e.repeat && activeArrowCode === code) {
          return;
        }
        resetArrowState();
        activeArrowCode = code;
        didLongPressSeek = false;
        const dir = code === 'ArrowRight' ? 1 : -1;

        holdTimer = window.setTimeout(() => {
          holdTimer = null;
          didLongPressSeek = true;
          shortcutsRef.current.seekBy(dir * SEEK_STEP_SEC);
          seekInterval = window.setInterval(() => {
            shortcutsRef.current.seekBy(dir * SEEK_STEP_SEC);
          }, SEEK_INTERVAL_MS);
        }, LONG_PRESS_MS);
      } else if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (!e.repeat) {
          shortcutsRef.current.toggleMute();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== activeArrowCode) return;
      const releasedCode = activeArrowCode;
      const wasLongPress = didLongPressSeek;
      resetArrowState();
      if (!wasLongPress) {
        if (releasedCode === 'ArrowLeft') {
          shortcutsRef.current.playPrev();
        } else {
          shortcutsRef.current.playNext(false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', resetArrowState);
    return () => {
      resetArrowState();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetArrowState);
    };
  }, []);

  return {
    currentTrack,
    currentTrackId,
    effectiveQueueIds,
    isPlaying,
    currentTime,
    duration,
    repeatMode,
    isShuffle,
    volume,
    isMuted,
    playbackRate,
    abLoop,
    sleepTimerMode,
    sleepRemainingSec,
    eqSettings,
    playTrackFromList,
    insertPlayNext,
    enqueueTracks,
    removeFromQueue,
    reorderUpcomingQueue,
    clearUpcomingQueue,
    jumpToQueueTrack,
    syncQueueOrder,
    togglePlayPause,
    seekTo,
    seekBy,
    playNext,
    playPrev,
    cycleRepeatMode,
    toggleShuffle,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleAbLoopStep,
    clearAbLoop,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
    setEqEnabled,
    selectEqPreset,
    setEqBandGain,
    ensureAudioGraphAttached,
  };
}
