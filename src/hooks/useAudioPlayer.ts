import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IMusicRepository } from '../repositories/IMusicRepository';
import { RepeatMode, Track } from '../types/music';
import { buildShuffledOrder } from '../utils/sorter';

interface UseAudioPlayerOptions {
  repository: IMusicRepository;
  allTracks: Track[];
  onTrackPlayed?: (trackId: string) => void;
  onDurationResolved?: (trackId: string, durationSec: number) => void;
  onTrackSourceMissing?: (track: Track | undefined) => void;
  onPlaybackError?: (track: Track | undefined) => void;
}

export function useAudioPlayer({
  repository,
  allTracks,
  onTrackPlayed,
  onDurationResolved,
  onTrackSourceMissing,
  onPlaybackError,
}: UseAudioPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const consecutiveErrorRef = useRef(0);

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
    const saved = Number(localStorage.getItem('musebox_volume'));
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.85;
  });
  const [isMuted, setIsMuted] = useState(false);

  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);
  const currentTrack = currentTrackId ? trackMap.get(currentTrackId) ?? null : null;

  const effectiveQueueIds = useMemo(() => {
    const raw = isShuffle ? shuffledQueueIds : baseQueueIds;
    return raw.filter((id) => trackMap.has(id));
  }, [isShuffle, shuffledQueueIds, baseQueueIds, trackMap]);

  // 將持久化 <audio> 掛載於 DOM，避免 Android 背景節電機制將游離的 Audio 物件休眠回收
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
    return () => {
      if (activeObjectUrlRef.current) {
        repository.releaseTrackAudioUrl(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      if (mountedEl && mountedEl.parentNode) {
        mountedEl.pause();
        mountedEl.removeAttribute('src');
        mountedEl.parentNode.removeChild(mountedEl);
        audioRef.current = null;
      }
    };
  }, [repository]);

  // 同步音量與靜音狀態
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = isMuted;
    localStorage.setItem('musebox_volume', String(volume));
  }, [volume, isMuted]);

  useEffect(() => {
    localStorage.setItem('musebox_repeat', repeatMode);
  }, [repeatMode]);

  useEffect(() => {
    localStorage.setItem('musebox_shuffle', String(isShuffle));
  }, [isShuffle]);

  const loadAndPlayTrack = useCallback(
    async (trackId: string, autoPlay = true) => {
      const audio = audioRef.current;
      if (!audio) return;

      const url = await repository.getTrackAudioUrl(trackId);
      if (!url) {
        setIsPlaying(false);
        onTrackSourceMissing?.(trackMap.get(trackId));
        return;
      }

      if (activeObjectUrlRef.current) {
        repository.releaseTrackAudioUrl(activeObjectUrlRef.current);
      }
      activeObjectUrlRef.current = url;

      setCurrentTrackId(trackId);
      setCurrentTime(0);
      const track = trackMap.get(trackId);
      if (track?.duration) {
        setDuration(track.duration);
      }

      audio.src = url;
      audio.load();

      if (autoPlay) {
        try {
          await audio.play();
          consecutiveErrorRef.current = 0;
          setIsPlaying(true);
          onTrackPlayed?.(trackId);
        } catch {
          setIsPlaying(false);
        }
      } else {
        setIsPlaying(false);
      }
    },
    [repository, trackMap, onTrackPlayed, onTrackSourceMissing]
  );

  /** 從目前列表點擊播放某首歌，同時將該列表設為播放佇列 */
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

  /** 當使用者在歌單中拖曳調整順序時，若目前正播放該歌單，即時同步播放佇列順序 */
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

    if (!currentTrackId) {
      if (allTracks.length > 0) {
        const allIds = allTracks.map((t) => t.id);
        const startId = isShuffle
          ? allIds[Math.floor(Math.random() * allIds.length)]
          : allIds[0];
        playTrackFromList(startId, allIds);
      }
      return;
    }

    if (audio.paused) {
      // 若底層音訊元素曾發生解碼錯誤或來源失效，按播放時重新載入目前這首歌（不跳下一首！）
      if (audio.error || !audio.src) {
        const resumePos = currentTime;
        await loadAndPlayTrack(currentTrackId, true);
        if (resumePos > 2 && audioRef.current && Number.isFinite(audioRef.current.duration)) {
          audioRef.current.currentTime = Math.min(resumePos, Math.max(0, audioRef.current.duration - 2));
        }
        return;
      }
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        // 播放失敗時嘗試重新載入目前曲目
        await loadAndPlayTrack(currentTrackId, true);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [allTracks, currentTime, currentTrackId, isShuffle, loadAndPlayTrack, playTrackFromList]);

  const seekTo = useCallback(
    (targetSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || !currentTrackId) return;
      const maxDur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
      const clamped = Math.max(0, Math.min(targetSeconds, maxDur || targetSeconds));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [currentTrackId, duration]
  );

  /** 快進 / 快退指定秒數（預設 ±10 秒） */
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

      if (isAutoEnded && repeatMode === 'one' && currentTrackId) {
        audio.currentTime = 0;
        void audio.play();
        onTrackPlayed?.(currentTrackId);
        return;
      }

      const queue =
        effectiveQueueIds.length > 0
          ? effectiveQueueIds
          : allTracks.map((t) => t.id);
      if (queue.length === 0) return;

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
    [allTracks, currentTrackId, effectiveQueueIds, loadAndPlayTrack, onTrackPlayed, repeatMode]
  );

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    // 播放超過 3 秒時按「上一首」，先回到本曲開頭；3 秒內再按則切回上一首
    if (audio.currentTime > 3) {
      seekTo(0);
      return;
    }

    const queue =
      effectiveQueueIds.length > 0
        ? effectiveQueueIds
        : allTracks.map((t) => t.id);
    if (queue.length === 0) return;

    const idx = currentTrackId ? queue.indexOf(currentTrackId) : -1;
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    void loadAndPlayTrack(queue[prevIdx], true);
  }, [allTracks, currentTrackId, effectiveQueueIds, loadAndPlayTrack, seekTo]);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => {
      const next = !prev;
      if (next) {
        const source = baseQueueIds.length > 0 ? baseQueueIds : allTracks.map((t) => t.id);
        setShuffledQueueIds(buildShuffledOrder(source, currentTrackId ?? undefined));
      }
      return next;
    });
  }, [allTracks, baseQueueIds, currentTrackId]);

  const setVolume = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  // 綁定 HTMLAudioElement 原生事件
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        if (currentTrackId && (!currentTrack?.duration || currentTrack.duration <= 0)) {
          onDurationResolved?.(currentTrackId, audio.duration);
        }
      }
    };
    const handlePlay = () => {
      consecutiveErrorRef.current = 0;
      setIsPlaying(true);
    };
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => playNext(true);
    const handleError = () => {
      if (!audio.src) return;
      consecutiveErrorRef.current += 1;
      onPlaybackError?.(currentTrack ?? undefined);
      // 遇到單一損毀音檔或解碼中斷時自動跳至下一首（連續失敗超過 5 首才停止避免無窮迴圈）
      if (consecutiveErrorRef.current <= 5) {
        window.setTimeout(() => playNext(true), 450);
      } else {
        setIsPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [currentTrack, currentTrackId, onDurationResolved, onPlaybackError, playNext]);

  // 綁定 Media Session API：支援 Android 鎖定畫面 / 通知列 / 藍牙耳機與 Windows 媒體鍵
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;

    if (currentTrack) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: currentTrack.coverDataUrl
          ? [{ src: currentTrack.coverDataUrl, sizes: '240x240', type: 'image/jpeg' }]
          : [{ src: `${import.meta.env.BASE_URL}icon.svg`, sizes: '512x512', type: 'image/svg+xml' }],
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
        // 部分平台不支援特定 action 時忽略
      }
    };

    safeSetHandler('play', () => {
      const audio = audioRef.current;
      if (audio && audio.src) {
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

  // 同步 Android 鎖屏進度條位置
  useEffect(() => {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) {
      return;
    }
    if (duration > 0 && Number.isFinite(duration)) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: 1,
          position: Math.min(currentTime, duration),
        });
      } catch {
        // ignore invalid position edge case
      }
    }
  }, [currentTime, duration]);

  // Windows 電腦端全域鍵盤快捷鍵（空白鍵播放/暫停、左右鍵 ±10 秒、M 靜音）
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

      if (e.code === 'Space') {
        e.preventDefault();
        void togglePlayPause();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekBy(10);
      } else if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        toggleMute();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seekBy, toggleMute, togglePlayPause]);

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
    playTrackFromList,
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
  };
}
