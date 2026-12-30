import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LyricAudition } from '../lyricAudition';
import type { MidiTrackData } from '../types';

const track: MidiTrackData = { id: 'preview', name: 'Vuorolaulu', instrument: 'MIDI', color: '#80a7ff', channel: 0, isMuted: true, notes: [
  { id: 'held', name: 'A4', midi: 69, startBeat: 0, durationBeats: 4, velocity: .8 },
  { id: 'next', name: 'B4', midi: 71, startBeat: 5, durationBeats: 1, velocity: .8 },
  { id: 'late', name: 'C5', midi: 72, startBeat: 20, durationBeats: 2, velocity: .8 },
] };

function audio() {
  const parameter = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const gains: ReturnType<typeof gain>[] = [], oscillators: ReturnType<typeof oscillator>[] = [];
  const gain = () => ({ gain: parameter(), connect: vi.fn(), disconnect: vi.fn() });
  const oscillator = () => ({ frequency: parameter(), type: 'triangle', connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null as null | (() => void) });
  const context = { currentTime: 0, state: 'running', destination: {},
    createGain: () => { const node = gain(); gains.push(node); return node; },
    createOscillator: () => { const node = oscillator(); oscillators.push(node); return node; },
    createDynamicsCompressor: () => ({ threshold: parameter(), ratio: parameter(), connect: vi.fn() }),
    resume: vi.fn(async () => {}), close: vi.fn(async () => {}),
  };
  const player = new LyricAudition(() => context as unknown as AudioContext);
  return { player, context, gains, oscillators,
    advance: (seconds: number) => { context.currentTime += seconds; vi.advanceTimersByTime(seconds * 1000); } };
}

describe('lyrics preview audio and scrubbing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resumes a sustained note at the seek point and pauses/resumes against the audio clock', async () => {
    const { player, oscillators, advance } = audio();
    player.setBpm(120); await player.play(track, 2);
    expect(oscillators[0].frequency.value).toBe(440);
    expect(oscillators[0].start).toHaveBeenCalledWith(.025);
    expect(oscillators[0].stop.mock.calls[0][0]).toBeCloseTo(1.03);
    advance(.525); player.pause();
    expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 3 });
    advance(2); expect(player.getSnapshot().beat).toBe(3);
    await player.play(); expect(oscillators.at(-1)!.frequency.value).toBe(440);
    advance(.275); expect(player.getSnapshot().beat).toBeCloseTo(3.5);
    player.dispose(); expect(vi.getTimerCount()).toBe(0);
  });
  it('continues beyond the old sixteen-beat preview limit and ends cleanly', async () => {
    const { player, advance, oscillators } = audio();
    await player.play(track, 0);
    advance(9.9); expect(player.getSnapshot().playing).toBe(true);
    expect(oscillators.at(-1)!.frequency.value).toBeCloseTo(523.251, 2);
    advance(1.2); expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 22 });
    expect(vi.getTimerCount()).toBe(0);
    await player.play(); expect(player.getSnapshot().beat).toBe(0);
    player.dispose();
  });
  it('seeks while playing, cancels old scheduled sound and preserves the new position', async () => {
    const { player, oscillators, advance } = audio();
    await player.play(track, 0); advance(.5);
    await player.seek(20.5);
    expect(oscillators[0].stop).toHaveBeenLastCalledWith(.518);
    expect(player.getSnapshot()).toMatchObject({ playing: true, beat: 20.5 });
    expect(oscillators.at(-1)!.frequency.value).toBeCloseTo(523.251, 2);
    player.stop(); expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 0 });
    player.dispose();
  });
  it('scrubs forward and backward with short audio grains while remaining paused', async () => {
    const { player, oscillators, advance } = audio();
    const original = JSON.stringify(track);
    player.load(track, 0); player.beginScrub(); await player.scrubTo(20.5);
    expect(oscillators.at(-1)!.frequency.value).toBeCloseTo(523.251, 2);
    expect(oscillators.at(-1)!.stop.mock.calls[0][0] - oscillators.at(-1)!.start.mock.calls[0][0]).toBeCloseTo(.145);
    advance(.1); await player.scrubTo(2);
    expect(oscillators.at(-1)!.frequency.value).toBe(440);
    await player.endScrub();
    expect(player.getSnapshot()).toMatchObject({ playing: false, scrubbing: false, beat: 2 });
    expect(JSON.stringify(track)).toBe(original);
    player.dispose();
  });
  it('resumes after a playing scrub and restores the original position on cancellation', async () => {
    const { player, advance } = audio();
    await player.play(track, 0); advance(.525);
    player.beginScrub(); await player.scrubTo(5); await player.endScrub();
    expect(player.getSnapshot()).toMatchObject({ playing: true, scrubbing: false, beat: 5 });
    advance(.275); player.beginScrub(); await player.scrubTo(21); await player.endScrub(true);
    expect(player.getSnapshot()).toMatchObject({ playing: true, scrubbing: false, beat: 5.5 });
    player.dispose();
  });
  it('cancels a slow audio start when paused or disposed instead of starting late', async () => {
    const { player, context, oscillators } = audio();
    let ready!: () => void;
    context.state = 'suspended'; context.resume.mockImplementation(() => new Promise<void>(resolve => { ready = resolve; }));
    const pending = player.play(track, 0);
    expect(player.getSnapshot().preparing).toBe(true);
    player.dispose(); ready(); await pending;
    expect(oscillators).toHaveLength(0);
    expect(player.getSnapshot()).toMatchObject({ playing: false, preparing: false });
    expect(context.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('stops at the end when seeking or scrubbing there during playback', async () => {
    const { player } = audio();
    await player.play(track, 0); await player.seek(22);
    expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 22 });
    expect(vi.getTimerCount()).toBe(0);
    await player.play(); player.beginScrub(); await player.scrubTo(22); await player.endScrub();
    expect(player.getSnapshot()).toMatchObject({ playing: false, scrubbing: false, beat: 22 });
    expect(vi.getTimerCount()).toBe(0);
    await player.play(); expect(player.getSnapshot()).toMatchObject({ playing: true, beat: 0 });
    player.dispose();
  });
  it('preserves musical position on tempo changes and applies only its own volume', async () => {
    const { player, advance, gains, context } = audio();
    await player.play(track, 0); advance(.525);
    player.setBpm(60); expect(player.getSnapshot().beat).toBe(1);
    advance(.525); expect(player.getSnapshot().beat).toBeCloseTo(1.5);
    player.setVolume(0); expect(gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(0, context.currentTime, .01);
    player.setVolume(200); expect(player.getSnapshot().volume).toBe(100);
    player.dispose();
  });
  it('keeps gaps silent, clamps seeks and tolerates an empty source', async () => {
    const { player, oscillators } = audio();
    player.load(track); await player.seek(10, true); expect(oscillators).toHaveLength(0);
    await player.seek(-5); expect(player.getSnapshot().beat).toBe(0);
    await player.seek(999); expect(player.getSnapshot().beat).toBe(22);
    player.load({ ...track, notes: [] }); await player.play();
    expect(player.getSnapshot()).toMatchObject({ beat: 0, playing: false, endBeat: 0 });
    player.dispose();
  });
  it('clips contextual playback, seeking and scrubbing to the review range', async () => {
    const { player, oscillators, advance } = audio();
    player.load(track, 2); await player.setRange({ startBeat: 2, endBeat: 3, loop: false });
    await player.play();
    expect(oscillators[0].stop.mock.calls[0][0]).toBeCloseTo(.53);
    advance(.6); expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 3 });
    expect(vi.getTimerCount()).toBe(0);
    await player.play(); expect(player.getSnapshot().beat).toBe(2);
    await player.seek(-9); expect(player.getSnapshot()).toMatchObject({ playing: true, beat: 2 });
    player.beginScrub(); await player.scrubTo(999); await player.endScrub();
    expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 3 });
    player.stop(); expect(player.getSnapshot().beat).toBe(2);
    player.dispose();
  });
  it('repeats only the review window with one timer, and can disable repeat while playing', async () => {
    const { player, advance, oscillators } = audio();
    player.load(track); await player.setRange({ startBeat: 2, endBeat: 3, loop: true }); await player.play();
    for (let i = 0; i < 3; i++) {
      advance(.6); expect(player.getSnapshot()).toMatchObject({ playing: true, beat: 2 });
      expect(vi.getTimerCount()).toBe(1);
    }
    expect(oscillators).toHaveLength(4);
    advance(.25); const before = player.getSnapshot().beat;
    await player.setRange({ startBeat: 2, endBeat: 3, loop: false });
    expect(player.getSnapshot().beat).toBeCloseTo(before);
    advance(.6); expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 3 });
    expect(vi.getTimerCount()).toBe(0); player.dispose();
  });
  it('allows the silent tail of a solo track and clears review bounds when returning to lyrics', async () => {
    const { player, advance } = audio();
    const solo = { ...track, notes: track.notes.slice(0, 1) };
    player.load(solo, 2, 10); await player.setRange({ startBeat: 2, endBeat: 8, loop: false });
    await player.play(); advance(2);
    expect(player.getSnapshot().playing).toBe(true);
    advance(2); expect(player.getSnapshot()).toMatchObject({ playing: false, beat: 8 });
    player.load(track, 20); expect(player.getSnapshot()).toMatchObject({ range: null, beat: 20, endBeat: 22 });
    await player.play(); expect(player.getSnapshot().playing).toBe(true); player.dispose();
  });
  it('does not restart an obsolete review after a slow start and source change', async () => {
    const { player, context, oscillators } = audio();
    let ready!: () => void;
    context.state = 'suspended'; context.resume.mockImplementation(() => new Promise<void>(resolve => { ready = resolve; }));
    player.load(track); await player.setRange({ startBeat: 2, endBeat: 3, loop: true });
    const pending = player.play();
    player.load({ ...track, id: 'different' }, 20); ready(); await pending;
    expect(oscillators).toHaveLength(0);
    expect(player.getSnapshot()).toMatchObject({ playing: false, preparing: false, beat: 20, range: null });
    expect(vi.getTimerCount()).toBe(0); player.dispose();
  });
});
