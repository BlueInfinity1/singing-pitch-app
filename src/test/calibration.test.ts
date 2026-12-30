import { describe, expect, it } from 'vitest';
import { CALIBRATION_OFFSETS, estimateLatency } from '../calibration';
const pulses = CALIBRATION_OFFSETS.map(offset => 1 + offset);
function frames(delays: number[], noise = .0001) {
  return Array.from({ length: 4200 }, (_, index) => {
    const time = index * .0025;
    return { time, rms: pulses.some((pulse, n) => time >= pulse + delays[n] && time < pulse + delays[n] + .04) ? .08 : noise };
  });
}
describe('latency calibration', () => {
  it('measures stable acoustic loopback delay without human reaction time', () => {
    const result = estimateLatency(frames([.12, .122, .119, .121, .123, .12, .12]), pulses);
    expect(result.matched).toBe(7);
    expect(Math.abs(result.latencyMs - 121)).toBeLessThanOrEqual(3);
  });
  it('ignores one spurious delay but rejects inconsistent, silent and noisy captures', () => {
    expect(estimateLatency(frames([.12, .12, .6, .12, .12, .12, .12]), pulses).matched).toBe(6);
    expect(() => estimateLatency(frames([.1, .2, .3, .4, .5, .6, .7]), pulses)).toThrow('vaihteli');
    expect(() => estimateLatency(frames(Array(7).fill(2)), pulses)).toThrow();
    expect(() => estimateLatency(frames(Array(7).fill(.12), .1), pulses)).toThrow();
  });
});
