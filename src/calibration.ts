export interface LevelFrame { time: number; rms: number }
export interface CalibrationResult { latencyMs: number; spreadMs: number; matched: number }
// Uneven spacing prevents a late echo being mistaken for the following pulse.
export const CALIBRATION_OFFSETS = [0, 1.31, 2.89, 4.06, 5.73, 7.18, 8.57];
const median = (values: number[]) => { const sorted = values.slice().sort((a,b) => a-b); return sorted[Math.floor(sorted.length / 2)] ?? 0; };

export function estimateLatency(frames: LevelFrame[], pulses: number[]): CalibrationResult {
  const baseline = frames.filter(frame => frame.time < pulses[0] - .1).map(frame => frame.rms);
  if (baseline.length < 20) throw new Error('Taustamelua ei saatu mitattua. Kokeile uudelleen.');
  const noise = median(baseline);
  const threshold = Math.max(.003, noise * 5);
  const onsets: number[] = [];
  let wasHigh = false;
  let lastOnset = -Infinity;
  for (const frame of frames) {
    const high = frame.rms >= threshold;
    if (high && !wasHigh && frame.time - lastOnset > .15) { onsets.push(frame.time); lastOnset = frame.time; }
    wasHigh = high;
  }
  const offsets = pulses.flatMap(pulse => {
    const matches = onsets.filter(time => time >= pulse && time <= pulse + 1);
    return matches.length === 1 ? [(matches[0] - pulse) * 1000] : [];
  });
  if (offsets.length < 5) throw new Error('Testiäänet eivät erottuneet. Vie mikrofoni lähemmäs kaiutinta, säädä voimakkuutta ja pidä huone hiljaisena.');
  const center = median(offsets);
  const consistent = offsets.filter(value => Math.abs(value - center) <= 25);
  if (consistent.length < 5) throw new Error('Viive vaihteli liikaa. Vähennä taustamelua ja kokeile uudelleen.');
  return { latencyMs: Math.round(median(consistent)), spreadMs: Math.round(Math.max(...consistent) - Math.min(...consistent)), matched: consistent.length };
}

export class LatencyCalibration {
  private context?: AudioContext;
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setTimeout>;
  private reject?: (error: Error) => void;
  private generation = 0;

  cancel() {
    this.generation++;
    clearTimeout(this.timer);
    this.reject?.(new Error('Mittaus peruttu.'));
    this.reject = undefined;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
    void this.context?.close(); this.context = undefined;
  }

  async measure(onProgress: (remaining: number) => void): Promise<CalibrationResult> {
    this.cancel();
    const attempt = this.generation;
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
      if (attempt !== this.generation) { input.getTracks().forEach(track => track.stop()); throw new Error('Mittaus peruttu.'); }
      this.stream = input;
      const context = new AudioContext(); this.context = context;
      await context.resume();
      await context.audioWorklet.addModule(new URL('./calibration-worklet.js', import.meta.url));
      if (attempt !== this.generation) throw new Error('Mittaus peruttu.');
      const meter = new AudioWorkletNode(context, 'calibration-level');
      const source = context.createMediaStreamSource(input);
      source.connect(meter).connect(context.destination); // Worklet output is silence.
      const frames: LevelFrame[] = [];
      meter.port.onmessage = event => { frames.push(event.data as LevelFrame); };
      const first = context.currentTime + 1;
      const pulses = CALIBRATION_OFFSETS.map(offset => first + offset);
      for (const at of pulses) {
        const oscillator = context.createOscillator(); const gain = context.createGain();
        oscillator.frequency.value = 1100;
        gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.12, at + .003);
        gain.gain.setValueAtTime(.12, at + .035); gain.gain.linearRampToValueAtTime(0, at + .045);
        oscillator.connect(gain).connect(context.destination); oscillator.start(at); oscillator.stop(at + .05);
      }
      const finishAt = pulses[pulses.length - 1] + 1.1;
      const deadline = performance.now() + 20000;
      await new Promise<void>((resolve, reject) => {
        this.reject = reject;
        meter.onprocessorerror = () => reject(new Error('Äänimittaus keskeytyi. Kokeile uudelleen.'));
        const poll = () => {
          if (performance.now() > deadline) { reject(new Error('Äänilaite ei vastannut ajoissa. Kokeile uudelleen.')); return; }
          onProgress(Math.max(0, Math.ceil(finishAt - context.currentTime)));
          if (context.currentTime >= finishAt) resolve();
          else this.timer = setTimeout(poll, 100);
        };
        poll();
      });
      if (attempt !== this.generation) throw new Error('Mittaus peruttu.');
      return estimateLatency(frames, pulses);
    } finally { if (attempt === this.generation) { this.reject = undefined; this.cancel(); } }
  }
}
