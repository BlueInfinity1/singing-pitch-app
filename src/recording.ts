import type { PracticeTake, VocalPitchSample } from './types';

export type TakeSetup = Pick<PracticeTake, 'name' | 'voiceTrackId' | 'bpm' | 'transpose' | 'vocalOctaveShift' | 'vocalSemitoneShift' | 'startBeat' | 'audioOffsetSeconds' | 'regionId'>;

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return `data:${blob.type || 'audio/webm'};base64,${btoa(binary)}`;
}

interface ActiveRecording {
  take: PracticeTake;
  recorder: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  audioFailed: boolean;
}

export class PracticeRecorder {
  private active: ActiveRecording | null = null;
  private pending = new Set<Promise<PracticeTake | null>>();
  private status = { isRecording: false, pendingTakes: 0 };
  private listeners = new Set<() => void>();

  constructor(private readonly onError: (message: string, reason: 'start' | 'capture') => void = () => {}) {}

  // A new take can already be recording while the previous one encodes.
  // Expose both facts in one snapshot, with a stable identity between changes.
  getSnapshot = () => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private notify() {
    this.status = { isRecording: this.isRecording(), pendingTakes: this.pending.size };
    this.listeners.forEach(listener => listener());
  }

  isRecording(): boolean { return this.active !== null; }

  tryBegin(setup: TakeSetup, stream: MediaStream, completedTakes: number): boolean {
    if (completedTakes + this.pending.size >= 100) {
      this.onError('Projektissa on 100 ottoa. Tallenna projekti ja aloita uusi harjoitus.', 'start');
      return false;
    }
    try {
      this.begin(setup, stream);
      return true;
    } catch {
      this.onError('Äänen tallennusta ei voitu aloittaa. Tarkista mikrofonin käyttöoikeus.', 'start');
      return false;
    }
  }

  begin(setup: TakeSetup, stream: MediaStream): void {
    if (this.active) throw new Error('Edellinen otto on vielä käynnissä.');
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const active: ActiveRecording = {
      take: { ...setup, id: crypto.randomUUID(), createdAt: new Date().toISOString(), endBeat: setup.startBeat, durationSeconds: 0, samples: [], endReason: 'stop' },
      recorder, chunks: [], startedAt: performance.now(), audioFailed: false,
    };
    recorder.ondataavailable = (event) => { if (event.data.size > 0) active.chunks.push(event.data); };
    recorder.onerror = () => {
      active.audioFailed = true;
      this.onError('Äänen tallennus keskeytyi. Otoksen sävelviiva säilytetään.', 'capture');
    };
    recorder.start(1000);
    this.active = active;
    this.notify();
  }

  addSample(sample: VocalPitchSample): void {
    if (this.active && sample.beat >= this.active.take.startBeat) this.active.take.samples.push({ ...sample });
  }

  finish(endBeat: number, reason: PracticeTake['endReason']): Promise<PracticeTake | null> {
    const active = this.active;
    if (!active) return Promise.resolve(null);
    this.active = null;
    active.take.endBeat = Math.max(active.take.startBeat, endBeat);
    active.take.durationSeconds = Math.max(0, (performance.now() - active.startedAt) / 1000);
    active.take.endReason = reason;
    active.take.samples = active.take.samples.filter((sample) => sample.beat <= active.take.endBeat);
    const promise = new Promise<PracticeTake | null>((resolve) => {
      const complete = async () => {
        try {
          if (active.chunks.length && !active.audioFailed) {
            const blob = new Blob(active.chunks, { type: active.recorder.mimeType });
            active.take.audioDataUrl = await blobToDataUrl(blob);
          }
        } catch {
          this.onError('Ääntä ei voitu viimeistellä. Otoksen sävelviiva säilytettiin.', 'capture');
        }
        resolve(active.take.endBeat > active.take.startBeat ? active.take : null);
      };
      active.recorder.onstop = () => { void complete(); };
      if (active.recorder.state === 'inactive') void complete();
      else active.recorder.stop();
    });
    this.pending.add(promise);
    this.notify();
    void promise.finally(() => {
      this.pending.delete(promise);
      this.notify();
    });
    return promise;
  }

  async flush(): Promise<void> { await Promise.all(this.pending); }
}
