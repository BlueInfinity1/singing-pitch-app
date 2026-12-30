import { orderedNotes } from './lyrics';
import type { MidiNoteData, MidiTrackData } from './types';

export interface LyricAuditionRange { startBeat: number; endBeat: number; loop: boolean }
export interface LyricAuditionState {
  source: MidiTrackData | null;
  beat: number;
  endBeat: number;
  playing: boolean;
  preparing: boolean;
  scrubbing: boolean;
  volume: number;
  range: LyricAuditionRange | null;
}
type Voice = { oscillator: OscillatorNode; gain: GainNode };
const clamp = (value: number, end: number) => Math.max(0, Math.min(end, Number.isFinite(value) ? value : 0));

// A private clock/output keeps seeking independent of the main song, loop and
// MIDI mute. This player never changes the notes or the lyric anchors.
export class LyricAudition {
  private context?: AudioContext;
  private output?: GainNode;
  private compressor?: DynamicsCompressorNode;
  private voices = new Set<Voice>();
  private listeners = new Set<() => void>();
  private notes: MidiNoteData[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private generation = 0;
  private bpm = 120;
  private restartBeat = 0;
  private originBeat = 0;
  private originTime = 0;
  private cutoff = 0;
  private cursor = 0;
  private scrubOrigin = 0;
  private resumeAfterScrub = false;
  private lastCueTime = -Infinity;
  private state: LyricAuditionState = { source: null, beat: 0, endBeat: 0, playing: false, preparing: false, scrubbing: false, volume: 75, range: null };

  constructor(private createContext: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' })) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.state;
  private publish(patch: Partial<LyricAuditionState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
  private rangeEnd() { return this.state.range?.endBeat ?? this.state.endBeat; }
  private clampBeat(beat: number) { return Math.max(this.state.range?.startBeat ?? 0, clamp(beat, this.rangeEnd())); }
  private position() {
    return this.state.playing && this.context
      ? clamp(this.originBeat + Math.max(0, this.context.currentTime - this.originTime) * this.bpm / 60, this.cutoff)
      : this.state.beat;
  }
  private clearVoices() {
    const now = this.context?.currentTime ?? 0;
    for (const voice of this.voices) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, .004);
      voice.oscillator.stop(now + .018);
    }
    this.voices.clear();
  }
  private cancel() { this.generation++; clearInterval(this.timer); this.timer = undefined; this.clearVoices(); }
  private async ready() {
    if (!this.context) {
      this.context = this.createContext();
      this.compressor = this.context.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.ratio.value = 6;
      this.output = this.context.createGain();
      this.output.gain.value = this.state.volume / 100;
      this.compressor.connect(this.output); this.output.connect(this.context.destination);
    }
    const context = this.context;
    if (context.state !== 'running') await context.resume();
    return context;
  }
  private schedule(note: MidiNoteData, at: number, duration: number) {
    const context = this.context;
    if (!context || !this.compressor || duration <= 0 || this.voices.size >= 64) return;
    const oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.type = 'triangle'; oscillator.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
    const level = .25 * Math.max(.25, Math.min(1, note.velocity));
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + Math.min(.006, duration / 3));
    gain.gain.setValueAtTime(level, at + Math.max(duration / 3, duration - .015));
    gain.gain.linearRampToValueAtTime(0, at + duration);
    oscillator.connect(gain); gain.connect(this.compressor);
    const voice = { oscillator, gain };
    this.voices.add(voice);
    oscillator.onended = () => { this.voices.delete(voice); oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(at); oscillator.stop(at + duration + .005);
  }
  private scheduleAhead = () => {
    if (!this.context || !this.state.playing) return;
    const now = this.context.currentTime, seconds = 60 / this.bpm;
    while (this.cursor < this.notes.length) {
      const note = this.notes[this.cursor];
      const at = this.originTime + (note.startBeat - this.originBeat) * seconds;
      if (at > now + .15 || note.startBeat >= this.cutoff) break;
      this.cursor++;
      const off = this.originTime + (Math.min(this.cutoff, note.startBeat + note.durationBeats) - this.originBeat) * seconds;
      if (off > now) this.schedule(note, Math.max(now, at), off - Math.max(now, at));
    }
    const beat = this.position();
    if (beat >= this.cutoff) {
      if (this.state.range?.loop && this.cutoff === this.state.range.endBeat) {
        this.startAt(this.state.range.startBeat, this.state.range.endBeat); return;
      }
      this.cancel(); this.publish({ beat: this.cutoff, playing: false, preparing: false });
    } else this.publish({ beat });
  };
  private startAt(beat: number, cutoff = this.rangeEnd()) {
    this.cancel();
    this.originBeat = beat; this.originTime = this.context!.currentTime + .025; this.cutoff = cutoff;
    // A seek into a sustained note plays its remaining duration.
    this.cursor = this.notes.findIndex(note => note.startBeat >= beat);
    if (this.cursor === -1) this.cursor = this.notes.length;
    for (const note of this.notes) {
      if (note.startBeat >= beat) break;
      const remaining = Math.min(cutoff, note.startBeat + note.durationBeats) - beat;
      if (remaining > 0) this.schedule(note, this.originTime, remaining * 60 / this.bpm);
    }
    this.publish({ beat, playing: true, preparing: false, scrubbing: false });
    this.scheduleAhead();
    if (this.state.playing && this.timer === undefined) this.timer = setInterval(this.scheduleAhead, 30);
  }
  load = (track: MidiTrackData, from = 0, duration = 0) => {
    this.cancel(); this.notes = orderedNotes(track); this.resumeAfterScrub = false;
    const endBeat = this.notes.reduce((end, note) => Math.max(end, note.startBeat + note.durationBeats), Number.isFinite(duration) ? Math.max(0, duration) : 0);
    this.restartBeat = clamp(from, endBeat);
    this.publish({ source: track, endBeat, beat: this.restartBeat, playing: false, preparing: false, scrubbing: false, range: null });
  };
  setRange = async (range: LyricAuditionRange | null) => {
    const resume = this.state.playing || this.state.preparing;
    this.pause();
    const startBeat = clamp(range?.startBeat ?? 0, this.state.endBeat), endBeat = clamp(range?.endBeat ?? this.state.endBeat, this.state.endBeat);
    this.publish({ range: range && endBeat > startBeat ? { startBeat, endBeat, loop: range.loop } : null });
    this.publish({ beat: this.clampBeat(this.state.beat) });
    if (resume) await this.play();
  };
  play = async (track?: MidiTrackData, from?: number, length?: number) => {
    if (track) this.load(track, from ?? 0);
    if (!this.notes.length) return;
    const end = this.rangeEnd();
    const beat = this.clampBeat(from ?? (this.state.beat >= end ? this.state.range?.startBeat ?? this.restartBeat : this.state.beat));
    if (beat >= end) return;
    this.cancel(); const attempt = this.generation;
    this.publish({ beat, playing: false, preparing: true, scrubbing: false });
    try {
      await this.ready();
      if (attempt !== this.generation) return;
      this.startAt(beat, length === undefined ? end : Math.min(end, beat + Math.max(0, length)));
    } catch (error) {
      if (attempt !== this.generation) return;
      this.cancel(); this.publish({ playing: false, preparing: false }); throw error;
    }
  };
  pause = () => {
    const beat = this.position(); this.cancel(); this.resumeAfterScrub = false;
    this.publish({ beat, playing: false, preparing: false, scrubbing: false });
  };
  stop = () => { this.pause(); this.publish({ beat: this.state.range?.startBeat ?? this.restartBeat }); };
  seek = async (beat: number, cueWhenPaused = false) => {
    const resume = this.state.playing || this.state.preparing;
    this.pause(); this.publish({ beat: this.clampBeat(beat) });
    if (resume) await this.play(undefined, this.state.beat); else if (cueWhenPaused) await this.cue(true);
  };
  private async cue(force: boolean) {
    const attempt = ++this.generation;
    let context: AudioContext;
    try { context = await this.ready(); }
    catch (error) { if (attempt === this.generation) throw error; else return; }
    if (attempt !== this.generation || this.state.playing || this.state.preparing) return;
    if (!force && context.currentTime - this.lastCueTime < .06) return;
    this.clearVoices(); this.lastCueTime = context.currentTime;
    const start = this.state.beat, end = Math.min(this.rangeEnd(), start + .14 * this.bpm / 60);
    for (const note of this.notes) {
      if (note.startBeat >= end) break;
      const first = Math.max(start, note.startBeat), last = Math.min(end, note.startBeat + note.durationBeats);
      if (last > first) this.schedule(note, context.currentTime + .008 + (first - start) * 60 / this.bpm, (last - first) * 60 / this.bpm);
    }
  }
  beginScrub = () => {
    if (this.state.scrubbing) return;
    const resume = this.state.playing || this.state.preparing;
    this.scrubOrigin = this.position(); this.pause(); this.resumeAfterScrub = resume; this.lastCueTime = -Infinity;
    this.publish({ scrubbing: true });
  };
  scrubTo = async (beat: number) => {
    if (!this.state.scrubbing) return;
    this.publish({ beat: this.clampBeat(beat) });
    await this.cue(false);
  };
  endScrub = async (cancelled = false) => {
    if (!this.state.scrubbing) return;
    const resume = this.resumeAfterScrub; this.resumeAfterScrub = false;
    this.generation++;
    this.publish({ scrubbing: false, ...(cancelled ? { beat: this.scrubOrigin } : {}) });
    if (resume) { this.clearVoices(); await this.play(undefined, this.state.beat); }
    else if (cancelled) this.clearVoices(); else await this.cue(true);
  };
  setBpm = (bpm: number) => {
    if (!Number.isFinite(bpm) || bpm <= 0 || bpm === this.bpm) return;
    const beat = this.position(); this.bpm = bpm;
    if (this.state.playing) this.startAt(beat, this.cutoff);
  };
  setVolume = (volume: number) => {
    const value = clamp(volume, 100);
    if (this.output && this.context) this.output.gain.setTargetAtTime(value / 100, this.context.currentTime, .01);
    this.publish({ volume: value });
  };
  dispose = () => {
    this.pause();
    const context = this.context; this.context = undefined; this.output = undefined; this.compressor = undefined;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };
}
