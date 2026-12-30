import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PracticeRecorder } from '../recording';

class RecorderMock {
  static isTypeSupported = () => true;
  mimeType = 'audio/webm';
  state = 'inactive';
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    // The last audio chunk arrives asynchronously, before the stop event.
    queueMicrotask(() => { this.ondataavailable?.({ data: new Blob(['last audio chunk']) }); this.onstop?.(); });
  }
}

const setup = { name: 'Otto 1', voiceTrackId: 'voice', bpm: 120, transpose: 0, vocalOctaveShift: 0, startBeat: 2, audioOffsetSeconds: 0.1 };

describe('take recording lifecycle', () => {
  beforeEach(() => vi.stubGlobal('MediaRecorder', RecorderMock));
  afterEach(() => vi.unstubAllGlobals());

  it('reports the live take and outstanding encodes as one external snapshot', async () => {
    const recorder = new PracticeRecorder();
    const listener = vi.fn();
    const unsubscribe = recorder.subscribe(listener);
    const idle = recorder.getSnapshot();
    expect(recorder.getSnapshot()).toBe(idle);
    recorder.begin(setup, {} as MediaStream);
    expect(recorder.getSnapshot()).toEqual({ isRecording: true, pendingTakes: 0 });
    const first = recorder.finish(4, 'settings');
    recorder.begin(setup, {} as MediaStream);
    expect(recorder.getSnapshot()).toEqual({ isRecording: true, pendingTakes: 1 });
    await first;
    expect(recorder.getSnapshot()).toEqual({ isRecording: true, pendingTakes: 0 });
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
    await recorder.finish(4, 'stop');
    expect(recorder.getSnapshot()).toEqual(idle);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('counts pending takes against the project limit and reports a failed restart', async () => {
    const onError = vi.fn();
    const recorder = new PracticeRecorder(onError);
    expect(recorder.tryBegin(setup, {} as MediaStream, 99)).toBe(true);
    const pending = recorder.finish(4, 'settings');
    expect(recorder.tryBegin(setup, {} as MediaStream, 99)).toBe(false);
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('100 ottoa'), 'start');
    expect(recorder.isRecording()).toBe(false);
    await pending;
    vi.stubGlobal('MediaRecorder', undefined);
    expect(recorder.tryBegin(setup, {} as MediaStream, 0)).toBe(false);
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('mikrofonin'), 'start');
  });

  it('saves the shift per take while preserving the measured pitches', async () => {
    const recorder = new PracticeRecorder();
    recorder.begin({ ...setup, vocalSemitoneShift: 1 }, {} as MediaStream);
    recorder.addSample({ beat: 2.5, midi: 59, capturedAt: 1 });
    const first = recorder.finish(3, 'settings');
    recorder.begin({ ...setup, startBeat: 3, vocalSemitoneShift: -2 }, {} as MediaStream);
    recorder.addSample({ beat: 3.5, midi: 62, capturedAt: 2 });
    const second = recorder.finish(4, 'stop');
    expect(await first).toMatchObject({ vocalSemitoneShift: 1, samples: [{ midi: 59 }] });
    expect(await second).toMatchObject({ vocalSemitoneShift: -2, samples: [{ midi: 62 }] });
  });

  it('waits for the final audio chunk and clips samples to the recorded range', async () => {
    const recorder = new PracticeRecorder();
    recorder.begin(setup, {} as MediaStream);
    recorder.addSample({ beat: 2.5, midi: 60, capturedAt: 1 });
    recorder.addSample({ beat: 4.5, midi: 60, capturedAt: 2 });
    const take = await recorder.finish(4, 'stop');
    expect(take?.audioDataUrl).toBe(`data:audio/webm;base64,${btoa('last audio chunk')}`);
    expect(take?.samples).toHaveLength(1);
    expect(take?.audioOffsetSeconds).toBe(0.1);
    expect(recorder.isRecording()).toBe(false);
  });

  it('keeps successive loop iterations separate while the old audio finalizes', async () => {
    const recorder = new PracticeRecorder();
    recorder.begin(setup, {} as MediaStream);
    recorder.addSample({ beat: 3, midi: 60, capturedAt: 1 });
    const first = recorder.finish(4, 'loop');
    recorder.begin({ ...setup, name: 'Otto 2' }, {} as MediaStream);
    recorder.addSample({ beat: 3.5, midi: 62, capturedAt: 2 });
    const second = recorder.finish(4, 'loop');
    await recorder.flush();
    expect((await first)?.samples[0].midi).toBe(60);
    expect((await second)?.samples[0].midi).toBe(62);
    expect((await first)?.id).not.toBe((await second)?.id);
  });

  it('does not create an empty take or allow overlapping begin calls', async () => {
    const recorder = new PracticeRecorder();
    expect(await recorder.finish(3, 'stop')).toBeNull();
    recorder.begin(setup, {} as MediaStream);
    expect(() => recorder.begin(setup, {} as MediaStream)).toThrow();
    expect(await recorder.finish(2, 'stop')).toBeNull();
  });
});
