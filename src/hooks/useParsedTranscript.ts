import { useEffect, useRef, useState } from 'react';
import { parseTranscript, type ParsedTranscript } from '../lib/transcript';

const emptyParsed: ParsedTranscript = { segments: [], text: '' };

interface ParsedTranscriptOptions {
  asyncThreshold?: number;
}

export const useParsedTranscript = (
  transcript?: string | null,
  options: ParsedTranscriptOptions = {}
) => {
  const asyncThreshold = options.asyncThreshold ?? 8000;
  const [parsed, setParsed] = useState<ParsedTranscript>(emptyParsed);
  const [loading, setLoading] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const source = transcript ?? '';
    if (!source) {
      setParsed(emptyParsed);
      setLoading(false);
      return;
    }

    if (source.length < asyncThreshold) {
      try {
        setParsed(parseTranscript(source));
      } catch (error) {
        setParsed({ segments: [], text: source });
      }
      setLoading(false);
      return;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setLoading(true);

    if (!workerRef.current) {
      workerRef.current = new Worker(
        new URL('../workers/transcriptWorker.ts', import.meta.url),
        { type: 'module' }
      );
    }

    const worker = workerRef.current;
    const handleMessage = (event: MessageEvent) => {
      const { parsed: nextParsed, requestId: responseId } = event.data || {};
      if (responseId !== requestIdRef.current) return;
      setParsed(nextParsed ?? emptyParsed);
      setLoading(false);
    };
    const handleError = () => {
      if (requestId !== requestIdRef.current) return;
      setParsed({ segments: [], text: source });
      setLoading(false);
    };

    worker.addEventListener('message', handleMessage, { once: true });
    worker.addEventListener('error', handleError, { once: true });
    worker.postMessage({ transcript: source, requestId });

    return () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
    };
  }, [transcript, asyncThreshold]);

  return { ...parsed, loading };
};
