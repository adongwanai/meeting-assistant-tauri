import { parseTranscript } from '../lib/transcript';

self.addEventListener('message', (event: MessageEvent) => {
  const { transcript, requestId } = event.data || {};
  try {
    const parsed = parseTranscript(typeof transcript === 'string' ? transcript : '');
    self.postMessage({ parsed, requestId });
  } catch (error) {
    self.postMessage({ parsed: { segments: [], text: transcript || '' }, requestId });
  }
});
