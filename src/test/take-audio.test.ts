import { describe, expect, it } from 'vitest';
import { audioPeak, recordingGain, wavHeader, wavSamples } from '../takeAudio';

describe('recorded take listening and export level', () => {
  it('amplifies a very quiet take by 40 dB without exceeding the ceiling', () => {
    const channels = [new Float32Array([0, .0025, -.005, 0])];
    const peak = audioPeak(channels), gain = recordingGain(peak);
    expect(gain).toBe(100);
    expect(20 * Math.log10(gain)).toBe(40);
    expect(peak * gain).toBeCloseTo(.5);
    const pcm = new DataView(wavSamples(channels, 0, 4, gain));
    expect(pcm.getInt16(2, true) / 32767).toBeCloseTo(.25, 4);
    expect(pcm.getInt16(4, true) / 32768).toBeCloseTo(-.5, 4);
    expect(channels[0][2]).toBeCloseTo(-.005); // The project's source stays unchanged.
  });
  it('uses one gain for both stereo channels and retains timing, silences and dynamics', () => {
    const channels = [new Float32Array([0, .04, -.02, 0]), new Float32Array([0, .02, -.01, 0])];
    const gain = recordingGain(audioPeak(channels));
    expect(gain).toBeCloseTo(20);
    const first = wavSamples(channels, 0, 2, gain), second = wavSamples(channels, 2, 4, gain);
    const all = new Uint8Array(first.byteLength + second.byteLength);
    all.set(new Uint8Array(first)); all.set(new Uint8Array(second), first.byteLength);
    expect(all).toEqual(new Uint8Array(wavSamples(channels, 0, 4, gain)));
    const pcm = new DataView(all.buffer);
    expect(pcm.getInt16(0, true)).toBe(0); expect(pcm.getInt16(2, true)).toBe(0);
    expect(pcm.getInt16(4, true) / 32767).toBeCloseTo(.8, 4);
    expect(pcm.getInt16(6, true) / 32767).toBeCloseTo(.4, 4);
    expect(pcm.getInt16(8, true) / 32768).toBeCloseTo(-.4, 4);
    expect(pcm.getInt16(10, true) / 32768).toBeCloseTo(-.2, 4);
    expect(pcm.getInt16(12, true)).toBe(0); expect(pcm.getInt16(14, true)).toBe(0);
  });
  it('leaves silence alone and reduces already loud peaks instead of clipping', () => {
    expect(recordingGain(0)).toBe(1);
    expect(recordingGain(.000001)).toBe(1);
    const gain = recordingGain(1.1);
    expect(gain * 1.1).toBeCloseTo(.8);
    expect(gain).toBeLessThan(1);
    expect(recordingGain(NaN)).toBe(1);
    expect(audioPeak([new Float32Array([NaN, Infinity, -.25])])).toBe(.25);
    const pcm = new DataView(wavSamples([new Float32Array([NaN, Infinity, -Infinity])], 0, 3, 1));
    expect([0, 2, 4].map(offset => pcm.getInt16(offset, true))).toEqual([0, 0, 0]);
  });
  it('writes a PCM WAV header with the exact channel count and sample duration', () => {
    const view = new DataView(wavHeader(48000, 2, 72000));
    expect(new TextDecoder().decode(new Uint8Array(view.buffer, 0, 4))).toBe('RIFF');
    expect(new TextDecoder().decode(new Uint8Array(view.buffer, 8, 4))).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true) / view.getUint32(28, true)).toBe(1.5);
    expect(() => wavHeader(48000, 2, 2 ** 32)).toThrow();
  });
});
