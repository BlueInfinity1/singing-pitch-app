import { useEffect, useState } from 'react';
import { normalizeRecording } from './takeAudio';

export interface TakeAudio {
  source?: string;
  loading: boolean;
  error?: string;
  gain?: number;
  silent?: boolean;
  extension: string;
}

interface Prepared extends TakeAudio { original: string }
// Serializing decodes prevents rapid take selection from allocating many full
// PCM buffers at once. Cancelled selections are skipped before decoding.
let pending: Promise<unknown> = Promise.resolve();

export function useTakeAudio(original: string | undefined, enabled: boolean): TakeAudio {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  useEffect(() => {
    if (!original || !enabled) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    const task = pending.catch(() => {}).then(async () => {
      try {
        const audio = await normalizeRecording(original, controller.signal);
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(audio.blob);
        setPrepared({ original, source: objectUrl, loading: false, gain: audio.gain, silent: audio.silent, extension: 'wav' });
      } catch {
        if (controller.signal.aborted) return;
        const extension = original.startsWith('data:audio/wav') ? 'wav' : original.startsWith('data:audio/ogg') ? 'ogg' : original.startsWith('data:audio/mp4') ? 'm4a' : 'webm';
        setPrepared({ original, source: original, loading: false, extension, error: 'Äänenvoimakkuutta ei voitu tasata. Käytössä on alkuperäinen ääni.' });
      }
    });
    pending = task;
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setPrepared(null);
    };
  }, [original, enabled]);
  if (!original || !enabled) return { loading: false, extension: 'wav' };
  return prepared?.original === original ? prepared : { loading: true, extension: 'wav' };
}
