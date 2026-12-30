import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MidiPlayback } from '../playback';
import { createDemoSong } from '../midi';
import type { SongData } from '../types';

const audio = vi.hoisted(() => {
  const events: { callback: (time: number) => void; tick: number }[] = [];
  const listeners = new Map<string, Set<(time: number) => void>>();
  const emit = (name: string, time: number) => listeners.get(name)?.forEach((callback) => callback(time));
  let tick = 0;
  const transport = {
    PPQ: 192, bpm: { value: 120 }, state: 'stopped', loop: false, loopStart: '', loopEnd: '',
    get ticks() { return tick; },
    set ticks(value: number) {
      if (value === tick) return;
      if (this.state === 'started') emit('stop', 0);
      tick = value;
      if (this.state === 'started') emit('start', 0);
    },
    getTicksAtTime: () => tick,
    schedule: (callback: (time: number) => void, position: string) => events.push({ callback, tick: Number(position.slice(0, -1)) }),
    scheduleRepeat: vi.fn(),
    cancel: () => { events.length = 0; },
    on: (name: string, callback: (time: number) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(callback);
    },
    off: (name: string, callback: (time: number) => void) => listeners.get(name)?.delete(callback),
    start: vi.fn(() => { transport.state = 'started'; emit('start', 0); }),
    stop: vi.fn(() => { transport.state = 'stopped'; emit('stop', 0); }),
    pause: vi.fn(() => { transport.state = 'paused'; emit('pause', 0); }),
  };
  const synths: { triggerAttack: ReturnType<typeof vi.fn>; triggerRelease: ReturnType<typeof vi.fn>; releaseAll: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[] = [];
  return { transport, synths, events, listeners, emit, time: 0 };
});

vi.mock('tone', () => ({
  getTransport: () => audio.transport,
  start: async () => {},
  now: () => audio.time + 0.1,
  immediate: () => audio.time,
  Frequency: (midi: number) => ({ toFrequency: () => midi }),
  Synth: class {},
  PolySynth: class {
    triggerAttackRelease = vi.fn();
    triggerAttack = vi.fn();
    triggerRelease = vi.fn();
    releaseAll = vi.fn();
    dispose = vi.fn();
    constructor() { audio.synths.push(this); }
    toDestination() { return this; }
  },
}));

const tickAt = (beat: number, time: number) => {
  audio.events.filter((event) => event.tick === beat * audio.transport.PPQ).forEach((event) => event.callback(time));
};

function sustainedSong(): SongData {
  const song = createDemoSong();
  song.tracks = [{ ...song.tracks[0], notes: [{ ...song.tracks[0].notes[0], startBeat: 0, durationBeats: 8 }] }];
  return song;
}

describe('MIDI transport timing', () => {
  let playback: MidiPlayback;
  beforeEach(() => {
    audio.listeners.clear();
    audio.synths.length = 0;
    audio.events.length = 0;
    audio.transport.state = 'stopped';
    audio.transport.loop = false;
    audio.time = 0;
    audio.transport.ticks = 0;
    audio.transport.getTicksAtTime = () => audio.transport.ticks;
    vi.clearAllMocks();
    playback = new MidiPlayback();
    playback.configure(sustainedSong());
  });
  afterEach(() => vi.useRealTimers());

  it('changes BPM while a held note is playing without restarting or releasing it early', async () => {
    playback.setBpm(120);
    await playback.play(0);
    tickAt(0, 0);
    audio.transport.getTicksAtTime = () => 2 * audio.transport.PPQ;
    const synth = audio.synths[0];
    synth.releaseAll.mockClear();
    playback.setBpm(60);
    expect(audio.transport.bpm.value).toBe(60);
    expect(audio.transport.state).toBe('started');
    expect(audio.transport.start).toHaveBeenCalledTimes(1);
    expect(synth.releaseAll).not.toHaveBeenCalled();
    expect(synth.triggerRelease).not.toHaveBeenCalled();
    // Two beats at 120 BPM + six at 60 BPM: note-off occurs at second seven.
    tickAt(8, 7);
    expect(synth.triggerRelease).toHaveBeenCalledTimes(1);
    expect(synth.triggerRelease).toHaveBeenCalledWith(60, 7);
  });

  it('resumes a sustained note when starting or seeking into its middle', async () => {
    await playback.play(3);
    expect(audio.synths[0].triggerAttack).toHaveBeenCalledTimes(1);
    playback.seek(5);
    expect(audio.synths[0].triggerAttack).toHaveBeenCalledTimes(2);
    tickAt(8, 2);
    expect(audio.synths[0].triggerRelease).toHaveBeenCalledWith(60, 2);
  });

  it('cuts and retriggers notes spanning a loop boundary instead of accumulating voices', async () => {
    playback.setLoop(true, 2, 4);
    await playback.play(2);
    const synth = audio.synths[0];
    synth.releaseAll.mockClear();
    audio.emit('loopStart', 4);
    expect(synth.releaseAll).toHaveBeenCalledTimes(1);
    expect(synth.releaseAll).toHaveBeenCalledWith(4);
    expect(synth.triggerAttack).toHaveBeenCalledTimes(2);
    expect(synth.triggerAttack.mock.calls[1][1]).toBe(4);
  });

  it('keeps playback running inside a resized loop and relocates when outside', async () => {
    await playback.play(3);
    playback.setLoop(true, 2, 6);
    expect(playback.getBeat()).toBe(3);
    playback.setLoop(true, 7, 9);
    expect(playback.getBeat()).toBe(7);
    expect(audio.transport.state).toBe('started');
  });

  it('releases overlapping copies of one pitch only after the last note ends', async () => {
    const song = sustainedSong();
    song.tracks[0].notes.push({ ...song.tracks[0].notes[0], id: 'overlap', startBeat: 1, durationBeats: 9 });
    playback.configure(song);
    await playback.play(0);
    tickAt(0, 0);
    tickAt(1, 1);
    const synth = audio.synths.at(-1)!;
    expect(synth.triggerAttack).toHaveBeenCalledTimes(1);
    tickAt(8, 8);
    expect(synth.triggerRelease).not.toHaveBeenCalled();
    tickAt(10, 10);
    expect(synth.triggerRelease).toHaveBeenCalledTimes(1);
    expect(synth.triggerRelease).toHaveBeenCalledWith(60, 10);
  });

  it('does not duplicate listeners after reloading a song and removes them on dispose', () => {
    playback.configure(sustainedSong());
    expect(audio.listeners.get('loopStart')?.size).toBe(1);
    playback.dispose();
    expect([...audio.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
    expect(audio.events).toHaveLength(0);
  });

  it('counts in without starting the score, then starts once', async () => {
    vi.useFakeTimers();
    playback.setBpm(120);
    const count = vi.fn();
    const result = playback.play(3, 4, count);
    await vi.advanceTimersByTimeAsync(1999);
    expect(audio.transport.state).toBe('stopped');
    expect(count.mock.calls.map(([remaining]) => remaining)).toEqual([4, 3, 2, 1]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(true);
    expect(audio.transport.start).toHaveBeenCalledTimes(1);
    expect(playback.getBeat()).toBe(3);
  });

  it('cancels the count-in and prevents a delayed start after pause', async () => {
    vi.useFakeTimers();
    playback.setBpm(120);
    const result = playback.play(0, 4);
    await vi.advanceTimersByTimeAsync(500);
    playback.pause();
    await vi.runAllTimersAsync();
    expect(await result).toBe(false);
    expect(audio.transport.start).not.toHaveBeenCalled();
  });

  it('starts at the updated loop when its range changes during count-in', async () => {
    vi.useFakeTimers();
    playback.setBpm(120);
    playback.setLoop(true, 0, 4);
    const result = playback.play(0, 4);
    await vi.advanceTimersByTimeAsync(500);
    playback.setLoop(true, 6, 8);
    await vi.runAllTimersAsync();
    expect(await result).toBe(true);
    expect(playback.getBeat()).toBe(6);
  });

  it('uses audible audio time for samples, excluding pre-roll and the previous loop', async () => {
    await playback.play(0);
    expect(playback.getCaptureBeat()).toBeNull();
    audio.time = 1.3;
    audio.transport.getTicksAtTime = (time = audio.time) => time * audio.transport.PPQ * 2;
    expect(playback.getBeat()).toBeCloseTo(2.6);
    expect(playback.getCaptureBeat(100)).toBeCloseTo(2.4);
    audio.emit('loopStart', 1.25);
    expect(playback.getCaptureBeat(100)).toBeNull();
    audio.time = 1.5;
    expect(playback.getCaptureBeat(100)).toBeCloseTo(2.8);
  });

  it('pauses exactly at the loop boundary without sounding the next iteration', async () => {
    playback.setLoop(true, 2, 4);
    playback.setBreakAtLoop(true);
    await playback.play(2);
    const synth = audio.synths[0];
    synth.triggerAttack.mockClear();
    audio.emit('loopStart', 4);
    tickAt(0, 4);
    expect(audio.transport.pause).toHaveBeenCalledWith(4);
    expect(synth.triggerAttack).not.toHaveBeenCalled();
    expect(playback.consumeLoopBoundary()).toBe(false);
    audio.time = 4;
    expect(playback.getBeat()).toBe(4);
    expect(playback.consumeLoopBoundary()).toBe(true);
    expect(playback.consumeLoopBoundary()).toBe(false);
  });

  it('cancels a rest without a delayed restart and allows a new play', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const rest = vi.fn();
    const result = playback.play(2, 0, undefined, 2, rest);
    await vi.advanceTimersByTimeAsync(800);
    expect(audio.transport.start).not.toHaveBeenCalled();
    expect(rest).toHaveBeenCalledWith(2);
    playback.pause();
    await vi.runAllTimersAsync();
    expect(await result).toBe(false);
    expect(audio.transport.start).not.toHaveBeenCalled();
    expect(await playback.play(2)).toBe(true);
  });

  it('reports the new start position while the audio start is still pending', async () => {
    playback.seek(8);
    await playback.play(2);
    audio.transport.state = 'paused';
    expect(playback.getBeat()).toBe(2);
    expect(playback.getCaptureBeat()).toBeNull();
  });
});
