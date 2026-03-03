import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRecordingsStore } from '../store';
import type { Recording } from '../types';
import { EmptyState, Toast, SearchBox } from '../components';
import AudioPlayer from '../components/AudioPlayer';
import { Button } from '../components/ui/button';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import ProgressBar from '../components/ProgressBar';
import { Mic, Upload, Plus, Play, Trash2, FileText, Clock, CheckCircle2, Timer, Pencil, X, Check } from 'lucide-react';
import { appDataDir, join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/api/dialog';
import { platform } from '@tauri-apps/api/os';
import { convertFileSrc, invoke } from '@tauri-apps/api/tauri';
import { BaseDirectory, copyFile, createDir, writeBinaryFile } from '@tauri-apps/api/fs';

export default function RecordingsPage() {
  const detectLinuxRuntime = () => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent?.toLowerCase() || '';
    const platformHint = (navigator.platform || '').toLowerCase();
    return ua.includes('linux') || platformHint.includes('linux');
  };

  const navigate = useNavigate();
  const { recordings, loading, fetchRecordings, saveRecording, deleteRecording } = useRecordingsStore();
  const [filter, setFilter] = useState('all');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [recordingToDelete, setRecordingToDelete] = useState<Recording | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadSuccessMessage, setUploadSuccessMessage] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadProgressTimerRef = useRef<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLinux, setIsLinux] = useState(detectLinuxRuntime);
  const isLinuxRuntime = isLinux || detectLinuxRuntime();

  const logUploadStep = async (message: string) => {
    try {
      await invoke('log_event', { message: `[upload] ${message}` });
    } catch (error) {
      console.warn('log_event failed:', error);
    }
  };

  useEffect(() => {
    fetchRecordings();
  }, [fetchRecordings]);

  useEffect(() => {
    platform()
      .then((current) => setIsLinux(current === 'linux'))
      .catch(() => setIsLinux(false));
  }, []);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredRecordings = recordings.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'pending') return r.transcription_status !== 'completed';
    if (filter === 'completed') return r.transcription_status === 'completed';
    return true;
  }).filter((r) => {
    if (!normalizedQuery) return true;
    return r.title.toLowerCase().includes(normalizedQuery);
  });

  const handleDelete = async () => {
    if (!recordingToDelete?.id) {
      alert('无效的录音ID');
      setRecordingToDelete(null);
      return;
    }

    setDeletingId(recordingToDelete.id);
    try {
      await deleteRecording(recordingToDelete.id);
    } catch (error) {
      const errorMsg = '删除失败：' + (error instanceof Error ? error.message : String(error));
      alert(errorMsg);
    } finally {
      setDeletingId(null);
      setRecordingToDelete(null);
    }
  };

  const getBaseTitle = (fileName: string) => {
    const withoutExtension = fileName.replace(/\.[^/.]+$/, '');
    return withoutExtension.trim() || '上传录音';
  };

  const getFileExtension = (fileName: string) => {
    const parts = fileName.split('.');
    if (parts.length <= 1) return '';
    return parts[parts.length - 1].toLowerCase();
  };

  const allowedExtensions = new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg']);

  const isSupportedAudioFile = (fileName: string) => {
    const extension = getFileExtension(fileName);
    return extension ? allowedExtensions.has(extension) : false;
  };

  const getAudioDurationFromBlob = (blob: Blob) => new Promise<number>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      URL.revokeObjectURL(objectUrl);
      resolve(duration);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('无法读取音频时长'));
    };
    audio.src = objectUrl;
  });

  const getAudioDurationFromPath = (filePath: string) => new Promise<number>((resolve, reject) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      resolve(duration);
    };
    audio.onerror = () => reject(new Error('无法读取音频时长'));
    audio.src = convertFileSrc(filePath);
  });

  const getAudioDurationWithFallback = async (blob: Blob) => {
    try {
      return await getAudioDurationFromBlob(blob);
    } catch (error) {
      return 0;
    }
  };

  const getAudioDurationFromPathWithFallback = async (filePath: string) => {
    try {
      return await getAudioDurationFromPath(filePath);
    } catch (error) {
      try {
        const duration = await invoke<number>('get_audio_duration', { filePath });
        return Number.isFinite(duration) ? duration : 0;
      } catch (backendError) {
        return 0;
      }
    }
  };

  const getFileNameFromPath = (filePath: string) => {
    const parts = filePath.split(/[/\\]/);
    return parts[parts.length - 1] || '录音文件';
  };

  const normalizeSelectedPath = (filePath: string) => {
    if (filePath.startsWith('file://')) {
      return decodeURIComponent(filePath.replace('file://', ''));
    }
    return filePath;
  };

  const startUploadProgress = () => {
    setUploadProgress(5);
    if (uploadProgressTimerRef.current) {
      window.clearInterval(uploadProgressTimerRef.current);
    }
    uploadProgressTimerRef.current = window.setInterval(() => {
      setUploadProgress((prev) => {
        if (prev === null) return prev;
        return Math.min(90, prev + 5);
      });
    }, 400);
  };

  const finishUploadProgress = () => {
    if (uploadProgressTimerRef.current) {
      window.clearInterval(uploadProgressTimerRef.current);
      uploadProgressTimerRef.current = null;
    }
    setUploadProgress(100);
    window.setTimeout(() => setUploadProgress(null), 600);
  };

  const resetUploadProgress = () => {
    if (uploadProgressTimerRef.current) {
      window.clearInterval(uploadProgressTimerRef.current);
      uploadProgressTimerRef.current = null;
    }
    setUploadProgress(null);
  };

  const saveImportedRecording = async (sourceFileName: string, fileBuffer: Uint8Array, duration: number) => {
    const appDir = await appDataDir();
    const recordingsDir = 'recordings';
    await createDir(recordingsDir, { dir: BaseDirectory.AppData, recursive: true });

    const extension = getFileExtension(sourceFileName);
    const safeTitle = getBaseTitle(sourceFileName).replace(/[\\/:*?"<>|]/g, '_');
    const timestamp = Date.now();
    const fileName = `${safeTitle}-${timestamp}${extension ? `.${extension}` : ''}`;
    const relativePath = `${recordingsDir}/${fileName}`;

    await writeBinaryFile(relativePath, fileBuffer, { dir: BaseDirectory.AppData });
    const audioPath = await join(appDir, relativePath);

    await saveRecording({
      title: getBaseTitle(sourceFileName),
      audio_path: audioPath,
      duration,
      transcription_status: 'pending',
      created_at: new Date().toISOString(),
    });
    setUploadSuccessMessage(`上传成功：${fileName}`);
  };

  const handleImportFromPath = async (filePath: string) => {
    setIsUploading(true);
    startUploadProgress();
    try {
      const normalizedPath = normalizeSelectedPath(filePath);
      await logUploadStep(`selected path: ${normalizedPath}`);
      const fileName = getFileNameFromPath(normalizedPath);
      if (!isSupportedAudioFile(fileName)) {
        alert('不支持的音频格式，请选择 mp3/wav/m4a/aac/flac/ogg 文件。');
        resetUploadProgress();
        await logUploadStep(`unsupported file: ${fileName}`);
        return;
      }
      const appDir = await appDataDir();
      const recordingsDir = 'recordings';
      await createDir(recordingsDir, { dir: BaseDirectory.AppData, recursive: true });

      const extension = getFileExtension(fileName);
      const safeTitle = getBaseTitle(fileName).replace(/[\\/:*?"<>|]/g, '_');
      const timestamp = Date.now();
      const targetName = `${safeTitle}-${timestamp}${extension ? `.${extension}` : ''}`;
      const relativePath = `${recordingsDir}/${targetName}`;
      const audioPath = await join(appDir, relativePath);

      await copyFile(normalizedPath, audioPath);
      await logUploadStep(`copied to: ${audioPath}`);
      const duration = await getAudioDurationFromPathWithFallback(audioPath);
      await logUploadStep(`duration: ${duration}s`);
      await saveRecording({
        title: getBaseTitle(fileName),
        audio_path: audioPath,
        duration,
        transcription_status: 'pending',
        created_at: new Date().toISOString(),
      });
      setUploadSuccessMessage(`上传成功：${targetName}`);
      finishUploadProgress();
      await logUploadStep(`saved recording: ${targetName}`);
    } catch (error) {
      const errorMsg = '上传失败：' + (error instanceof Error ? error.message : String(error));
      alert(errorMsg);
      await logUploadStep(`error: ${errorMsg}`);
      resetUploadProgress();
    } finally {
      setIsUploading(false);
    }
  };

  const handleUploadClick = async () => {
    try {
      await logUploadStep(`open dialog (linux=${isLinuxRuntime})`);
      const options: Parameters<typeof open>[0] = { multiple: false };
      const selected = await open(options);
      if (typeof selected === 'string') {
        await logUploadStep(`dialog selected: ${selected}`);
        await handleImportFromPath(selected);
        return;
      }
      if (Array.isArray(selected) && selected.length > 0) {
        await logUploadStep(`dialog selected[0]: ${selected[0]}`);
        await handleImportFromPath(selected[0]);
        return;
      }
      await logUploadStep('dialog canceled or empty selection');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await logUploadStep(`dialog error: ${message}`);
      alert(`打开文件选择失败：${message}`);
    }
  };

  const handleUploadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!isSupportedAudioFile(file.name)) {
      alert('不支持的音频格式，请选择 mp3/wav/m4a/aac/flac/ogg 文件。');
      event.target.value = '';
      return;
    }

    setIsUploading(true);
    startUploadProgress();
    try {
      await logUploadStep(`input selected: ${file.name}`);
      const fileBuffer = new Uint8Array(await file.arrayBuffer());
      const duration = await getAudioDurationWithFallback(file);
      await saveImportedRecording(file.name, fileBuffer, duration);
      await logUploadStep(`saved via input: ${file.name}, duration=${duration}s`);
      finishUploadProgress();
    } catch (error) {
      const errorMsg = '上传失败：' + (error instanceof Error ? error.message : String(error));
      alert(errorMsg);
      await logUploadStep(`input error: ${errorMsg}`);
      resetUploadProgress();
    } finally {
      setIsUploading(false);
      event.target.value = '';
    }
  };

  const startEditing = (recording: any) => {
    setEditingId(recording.id);
    setEditTitle(recording.title);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditTitle('');
  };

  const saveTitle = async (recording: any) => {
    if (editTitle.trim()) {
      await saveRecording({ ...recording, title: editTitle });
      setEditingId(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">录音列表</h2>
          <p className="text-muted-foreground mt-1">管理您的所有会议录音文件</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="gap-2" onClick={handleUploadClick} disabled={isUploading}>
            {isUploading ? (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary"></div>
            ) : (
              <Upload className="h-4 w-4" />
            )}
            {isUploading ? '上传中...' : '上传录音'}
          </Button>
          <Button onClick={() => navigate('/recording')} className="gap-2">
            <Plus className="h-4 w-4" />
            新建录音
          </Button>
        </div>
      </div>
      <input
        ref={uploadInputRef}
        type="file"
        accept={isLinuxRuntime ? undefined : 'audio/*'}
        className="sr-only"
        onChange={handleUploadFile}
      />

      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] items-center gap-4 border-b pb-4">
        <SearchBox
          placeholder="搜索录音标题..."
          onSearch={setSearchQuery}
          value={searchQuery}
          onChange={setSearchQuery}
          className="max-w-md"
        />
        <div className="flex items-center gap-2">
          <FilterButton active={filter === 'all'} onClick={() => setFilter('all')}>
            全部
          </FilterButton>
          <FilterButton active={filter === 'pending'} onClick={() => setFilter('pending')}>
            待转录
          </FilterButton>
          <FilterButton active={filter === 'completed'} onClick={() => setFilter('completed')}>
            已转录
          </FilterButton>
        </div>
      </div>

      {uploadProgress !== null && (
        <div className="mt-4">
          <ProgressBar progress={uploadProgress} label="正在导入录音" />
        </div>
      )}

      {loading ? (
        <div className="text-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-4">加载中...</p>
        </div>
      ) : recordings.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="pt-6">
            <EmptyState
              icon={Mic}
              title="还没有录音"
              description="点击「新建录音」或「上传录音」开始"
              action={{
                label: "新建录音",
                onClick: () => navigate('/recording'),
              }}
            />
          </CardContent>
        </Card>
      ) : filteredRecordings.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="pt-6">
            <EmptyState
              icon={Mic}
              title="暂无匹配录音"
              description="请调整搜索关键词或筛选条件"
              action={{
                label: "清空搜索",
                onClick: () => setSearchQuery(''),
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredRecordings.map((recording) => (
            <Card key={recording.id} className="group hover:shadow-lg transition-all duration-300 border-muted-foreground/20">
              <CardHeader className="pb-3">
                <div className="flex justify-between items-start gap-4">
                  {editingId === recording.id ? (
                    <div className="flex items-center gap-2 w-full">
                      <Input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="h-8"
                        autoFocus
                      />
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-green-600" onClick={() => saveTitle(recording)}>
                        <Check className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={cancelEditing}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between w-full gap-2">
                      <CardTitle className="text-lg font-semibold line-clamp-1 leading-snug" title={recording.title}>
                        {recording.title}
                      </CardTitle>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                        onClick={() => startEditing(recording)}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center mt-2">
                  <div className="flex items-center text-sm text-muted-foreground gap-4">
                    <div className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {Math.floor(recording.duration / 60)}:{Math.floor(recording.duration % 60).toString().padStart(2, '0')}
                    </div>
                    <div className="text-xs opacity-70">
                      {new Date(recording.created_at).toLocaleDateString()}
                    </div>
                  </div>

                  {recording.transcription_status === 'completed' ? (
                    <Badge variant="secondary" className="bg-green-100 text-green-700 hover:bg-green-100/80 gap-1 flex-shrink-0">
                      <CheckCircle2 className="h-3 w-3" /> 已转录
                    </Badge>
                  ) : recording.transcription_status === 'partial' ? (
                    <Badge variant="secondary" className="bg-blue-100 text-blue-700 hover:bg-blue-100/80 gap-1 flex-shrink-0">
                      <Timer className="h-3 w-3" /> 转录中
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="bg-yellow-100 text-yellow-700 hover:bg-yellow-100/80 gap-1 flex-shrink-0">
                      <Timer className="h-3 w-3" /> 待转录
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="pb-3">
                <div className="bg-secondary/30 rounded-md p-2">
                  <AudioPlayer filePath={recording.audio_path} autoLoad={false} />
                </div>
              </CardContent>
              <CardFooter className="flex justify-between pt-0 gap-2">
                <Button
                  variant={recording.transcription_status === 'completed' ? "default" : "secondary"}
                  size="sm"
                  className="flex-1 gap-2"
                  onClick={() => navigate('/transcribe/' + recording.id)}
                >
                  {recording.transcription_status === 'completed' ? (
                    <>
                      <FileText className="h-4 w-4" /> 查看详情
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" /> 开始转录
                    </>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRecordingToDelete(recording);
                  }}
                  disabled={deletingId === recording.id}
                  className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  {deletingId === recording.id ? (
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-destructive"></div>
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
      <Dialog
        open={recordingToDelete !== null}
        onOpenChange={(open) => {
          if (!open && deletingId === null) {
            setRecordingToDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除录音</DialogTitle>
            <DialogDescription>
              确定要删除录音“{recordingToDelete?.title}”吗？此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRecordingToDelete(null)}
              disabled={deletingId !== null}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deletingId !== null}
            >
              {deletingId !== null ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {uploadSuccessMessage && (
        <Toast
          message={uploadSuccessMessage}
          type="success"
          onClose={() => setUploadSuccessMessage(null)}
        />
      )}
    </div>
  );
}

function FilterButton({ active, onClick, children }: { active: boolean, onClick: () => void, children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${active
        ? 'bg-primary text-primary-foreground'
        : 'text-muted-foreground hover:bg-secondary hover:text-secondary-foreground'
        }`}
    >
      {children}
    </button>
  )
}
