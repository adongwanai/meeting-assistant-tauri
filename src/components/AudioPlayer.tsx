import React, { useMemo, useRef, useState, useEffect } from 'react';
import { Play, Pause, AlertCircle } from 'lucide-react';
import { Button } from './ui/button';
import { convertFileSrc, invoke } from '@tauri-apps/api/tauri';
import { readBinaryFile } from '@tauri-apps/api/fs';

interface AudioPlayerProps {
  src?: string;
  filePath?: string;
  className?: string;
  autoLoad?: boolean;
}

export default function AudioPlayer({ src: initialSrc, filePath, className, autoLoad = false }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const [pendingPlay, setPendingPlay] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [useFileSrc, setUseFileSrc] = useState(false);
  const fileSrc = useMemo(() => {
    if (!filePath) return null;
    try {
      return convertFileSrc(filePath);
    } catch (error) {
      console.error('convertFileSrc failed:', error);
      return null;
    }
  }, [filePath]);

  const getAudioMimeType = (path?: string) => {
    if (!path) return 'audio/wav';
    const extension = path.split('.').pop()?.toLowerCase();
    switch (extension) {
      case 'mp3':
        return 'audio/mpeg';
      case 'm4a':
        return 'audio/mp4';
      case 'aac':
        return 'audio/aac';
      case 'flac':
        return 'audio/flac';
      case 'ogg':
        return 'audio/ogg';
      case 'wav':
      default:
        return 'audio/wav';
    }
  };

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setError(null);
    setDataUrl(null);
    setLoading(false);
    setHasLoaded(false);
    setPendingPlay(false);
    setUseFileSrc(false);
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, [filePath]);

  useEffect(() => {
    let active = true;

    const loadAudio = async () => {
      if (!filePath) return;
      if (useFileSrc && fileSrc) {
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }
        if (active) {
          setDataUrl(fileSrc);
          setHasLoaded(true);
          setLoading(false);
          setError(null);
        }
        return;
      }
      setLoading(true);
      setError(null);

      try {
        console.log('Loading audio file:', filePath);
        invoke('log_event', { message: `[audio] load start: ${filePath}` }).catch(() => undefined);

        const mimeType = getAudioMimeType(filePath);
        const maxChunkSize = 50 * 1024 * 1024;
        const fileSize = await invoke<number>('get_audio_file_size', { filePath });
        invoke('log_event', { message: `[audio] file size: ${fileSize} bytes` })
          .catch(() => undefined);

        if (fileSize > maxChunkSize) {
          const chunks: ArrayBuffer[] = [];
          let offset = 0;
          while (offset < fileSize) {
            const length = Math.min(maxChunkSize, fileSize - offset);
            const chunkBase64 = await invoke<string>('read_audio_file_chunk', {
              filePath,
              offset,
              length,
            });
            const chunkBinary = atob(chunkBase64);
            const chunkBytes = new Uint8Array(chunkBinary.length);
            for (let i = 0; i < chunkBinary.length; i += 1) {
              chunkBytes[i] = chunkBinary.charCodeAt(i);
            }
            chunks.push(chunkBytes.buffer);
            offset += length;
            invoke('log_event', { message: `[audio] chunk ${offset}/${fileSize}` })
              .catch(() => undefined);
          }
          const chunkBlobUrl = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
          }
          objectUrlRef.current = chunkBlobUrl;
          if (active) {
            setDataUrl(chunkBlobUrl);
            setHasLoaded(true);
            setLoading(false);
            invoke('log_event', { message: '[audio] blob ready (chunked)' })
              .catch(() => undefined);
          }
          return;
        }

        const fileBuffer = await readBinaryFile(filePath);
        invoke('log_event', { message: `[audio] readBinaryFile ok (${fileBuffer.length} bytes)` })
          .catch(() => undefined);

        const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(fileBuffer).buffer], { type: mimeType }));

        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
        }
        objectUrlRef.current = blobUrl;

        if (active) {
          setDataUrl(blobUrl);
          setHasLoaded(true);
          setLoading(false);
          invoke('log_event', { message: '[audio] blob ready' }).catch(() => undefined);
          console.log('Audio loaded successfully');
        }
      } catch (err) {
        console.error('Failed to load audio file:', err);
        const errorMessage = err instanceof Error ? err.message : String(err);
        invoke('log_event', { message: `[audio] load failed: ${errorMessage}` }).catch(() => undefined);

        if (fileSrc && !useFileSrc) {
          invoke('log_event', { message: `[audio] fallback to asset: ${fileSrc}` })
            .catch(() => undefined);
          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
          }
          if (active) {
            setUseFileSrc(true);
            setDataUrl(fileSrc);
            setHasLoaded(true);
            setLoading(false);
            setError(null);
            setPendingPlay(true);
          }
          return;
        }

        // Provide user-friendly error messages in Chinese
        let userMessage = '加载失败';
        if (errorMessage.includes('not found')) {
          userMessage = '文件不存在';
        } else if (errorMessage.includes('too large')) {
          userMessage = '文件过大';
        } else if (errorMessage.includes('Failed to read')) {
          userMessage = '读取失败';
        } else if (errorMessage.includes('Permission')) {
          userMessage = '没有权限';
        }

        if (active) {
          setError(userMessage);
          if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
          }
          setDataUrl(null);
          setHasLoaded(false);
          setLoading(false);
          setPendingPlay(false);
        }
      }
    };

    if (filePath && !hasLoaded && (autoLoad || pendingPlay)) {
      loadAudio();
    }

    return () => {
      active = false;
    };
  }, [filePath, autoLoad, pendingPlay, hasLoaded]);

  useEffect(() => {
    const resolvedSrc = dataUrl || initialSrc || null;
    if (!pendingPlay || !resolvedSrc) return;
    if (!audioRef.current) return;

    const playPromise = audioRef.current.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => setIsPlaying(true))
        .catch((err) => {
          console.error('Playback failed:', err);
          setIsPlaying(false);
        })
        .finally(() => setPendingPlay(false));
    } else {
      setPendingPlay(false);
    }
  }, [pendingPlay, dataUrl, initialSrc]);

  // Use dataUrl if available, otherwise fallback to initialSrc
  const currentSrc = dataUrl || initialSrc || null;

  // Reset/reload when src changes (for non-file path usage)
  useEffect(() => {
    if (!filePath && initialSrc) {
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      if (audioRef.current) audioRef.current.load();
    }
  }, [initialSrc, filePath]);

  const togglePlay = () => {
    if (loading) return;
    if (!currentSrc && filePath) {
      setPendingPlay(true);
      return;
    }

    if (audioRef.current && currentSrc) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        const playPromise = audioRef.current.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => setIsPlaying(true))
            .catch((error) => {
              console.error('Playback failed:', error);
              setIsPlaying(false);
            });
        }
      }
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      const dur = audioRef.current.duration;
      setDuration(dur);
      console.log('Audio duration:', dur);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const formatTime = (time: number) => {
    if (!isFinite(time)) return '0:00';
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    const secondsStr = seconds.toString().padStart(2, '0');
    return `${minutes}:${secondsStr}`;
  };

  return (
    <div className={`flex items-center gap-3 ${className || ''}`}>
      {loading && (
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-primary"></div>
          加载中...
        </div>
      )}

      {error && (
        <div className="flex items-center gap-1 text-destructive text-xs">
          <AlertCircle className="h-3 w-3" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && (
        <>
          {currentSrc && (
            <audio
              ref={audioRef}
              src={currentSrc}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onError={(e) => {
                const mediaError = e.currentTarget.error;
                console.error("Audio playback error:", mediaError, "Src:", currentSrc);
                invoke('log_event', { message: `[audio] playback error: ${mediaError?.code ?? 'unknown'}` })
                  .catch(() => undefined);
                setError('播放失败');
              }}
              onEnded={() => setIsPlaying(false)}
              preload="metadata"
            />
          )}

          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 rounded-full bg-primary/10 hover:bg-primary/20 text-primary flex-shrink-0"
            onClick={togglePlay}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </Button>

          <div className="flex-1 flex flex-col justify-center gap-1 min-w-0">
            <input
              type="range"
              min="0"
              max={duration || 100}
              value={currentTime}
              onChange={handleSeek}
              disabled={!duration}
              className="w-full h-1.5 bg-secondary rounded-lg cursor-pointer accent-primary disabled:opacity-50"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground w-full px-0.5">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>
        </>
      )}
      {error && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>点击播放重试</span>
          <Button size="sm" variant="ghost" onClick={() => { setError(null); setPendingPlay(true); }}>
            重试
          </Button>
        </div>
      )}
    </div>
  );
}
