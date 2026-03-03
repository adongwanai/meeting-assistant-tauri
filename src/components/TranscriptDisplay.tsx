import { useMemo } from 'react';
import SpeakerBadge from './SpeakerBadge';
import { cn } from '../lib/utils';
import {
  buildSpeakerProfiles,
  getSegmentSpeaker,
  getSegmentText,
  getSegmentTime,
  getSegmentColor,
  type SpeakerProfile,
  type TranscriptSegment,
} from '../lib/transcript';
import { useParsedTranscript } from '../hooks/useParsedTranscript';

interface TranscriptDisplayProps {
  transcript?: string | null;
  className?: string;
  onSpeakerClick?: (speakerId: string) => void;
  editable?: boolean;
  speakerProfiles?: SpeakerProfile[];
}

const formatTime = (seconds: number) => {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const base = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  return hrs > 0 ? `${hrs.toString().padStart(2, '0')}:${base}` : base;
};

const buildSpeakerName = (segment: TranscriptSegment, index: number) => {
  const explicit = segment.speakerName || segment.speaker_name;
  if (explicit) return explicit;
  const speaker = getSegmentSpeaker(segment);
  if (!speaker) return `说话人 ${index + 1}`;
  const match = speaker.match(/(\d+)/);
  if (match) {
    return `说话人 ${Number(match[1]) + 1}`;
  }
  return speaker;
};

export default function TranscriptDisplay({
  transcript,
  className,
  onSpeakerClick,
  editable = false,
  speakerProfiles,
}: TranscriptDisplayProps) {
  const { segments, text, loading } = useParsedTranscript(transcript);

  const resolvedProfiles = useMemo(() => {
    if (speakerProfiles?.length) return speakerProfiles;
    if (!segments.length) return [] as SpeakerProfile[];
    return buildSpeakerProfiles(segments);
  }, [segments, speakerProfiles]);

  const profileMap = useMemo(() => {
    if (!resolvedProfiles.length) return new Map<string, SpeakerProfile>();
    return new Map(resolvedProfiles.map((profile) => [profile.id, profile]));
  }, [resolvedProfiles]);

  const normalizedSegments = useMemo(() => {
    if (!segments.length) return [] as TranscriptSegment[];
    return segments.filter((segment) => getSegmentText(segment).trim().length > 0);
  }, [segments]);

  if (!normalizedSegments.length) {
    if (loading && !text) {
      return (
        <p className={cn('whitespace-pre-wrap leading-relaxed text-foreground', className)}>
          正在解析转录内容...
        </p>
      );
    }
    if (!text) {
      return (
        <p className={cn('whitespace-pre-wrap leading-relaxed text-foreground', className)}>
          暂无转录文本
        </p>
      );
    }
    return (
      <div className={cn('space-y-4', className)}>
        <div className="rounded-lg border bg-secondary/10 p-4">
          <div className="flex items-center justify-between gap-4 mb-2">
            <SpeakerBadge name="发言人" />
          </div>
          <div className="text-foreground whitespace-pre-wrap leading-relaxed">
            {text}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', className)}>
      {normalizedSegments.map((segment, index) => {
        const content = getSegmentText(segment);
        const speakerId = getSegmentSpeaker(segment) || 'speaker_0';
        const profile = profileMap.get(speakerId);
        const speakerName = profile?.name || buildSpeakerName(segment, index);
        const speakerColor = profile?.color || getSegmentColor(segment);
        const start = getSegmentTime(segment, 'start');
        const end = getSegmentTime(segment, 'end');
        const timeLabel = start !== null
          ? end !== null
            ? `${formatTime(start)} - ${formatTime(end)}`
            : formatTime(start)
          : '';

        return (
          <div key={`${speakerId}-${index}`} className="rounded-lg border bg-secondary/10 p-4">
            <div className="flex items-center justify-between gap-4 mb-2">
              <button
                type="button"
                onClick={() => onSpeakerClick?.(speakerId)}
                className="text-left"
              >
                <SpeakerBadge name={speakerName} color={speakerColor} />
              </button>
              {timeLabel && (
                <span className="text-xs text-muted-foreground font-mono">{timeLabel}</span>
              )}
            </div>
            <div
              className="text-foreground whitespace-pre-wrap leading-relaxed"
              contentEditable={editable}
              suppressContentEditableWarning
            >
              {content}
            </div>
          </div>
        );
      })}
    </div>
  );
}
