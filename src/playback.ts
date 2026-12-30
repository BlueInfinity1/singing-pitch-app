import * as Tone from 'tone';
import type { MidiNoteData, SongData } from './types';

export class MidiPlayback {
  private synths = new Map<string, Tone.PolySynth>();
  private mutedTrackIds = new Set<string>();
  private transpose = 0;
  private song?: SongData;
  private activeNotes = new Map<string, Map<string, number>>();
  private loopStartBeat = 0;
  private loopEndBeat = 0;
  private metronomeEnabled = false;
  private clickSynth?: Tone.PolySynth;
  private previewSynth?: Tone.PolySynth;
  private playGeneration = 0;
  private countInTimer?: ReturnType<typeof setTimeout>;
  private resolveCountIn?: () => void;
  private positionReadyAt = 0;
  private commandedBeat = 0;
  private pausedBeat = 0;
  private lastLoopAudioTime = -Infinity;
  private breakAtLoop = false;
  private boundaryAt: number | null = null;
  private boundaryConsumed = false;

  private handleStart = (time: number): void => {
    this.releaseAll(time);
    const transport = Tone.getTransport();
    this.resumeHeldNotes(transport.getTicksAtTime(time) / transport.PPQ, time);
  };

  private handleLoopStart = (time: number): void => {
    this.lastLoopAudioTime = time;
    this.releaseAll(time);
    if (this.breakAtLoop) {
      this.boundaryAt = time;
      this.boundaryConsumed = false;
      this.pausedBeat = this.loopEndBeat;
      Tone.getTransport().pause(time);
      return;
    }
    this.resumeHeldNotes(this.loopStartBeat, time);
  };

  private handleStop = (time: number): void => this.releaseAll(time);

  configure(song: SongData): void {
    this.detachTransportEvents();
    this.stop();
    this.disposeSynths();
    this.song = song;
    this.lastLoopAudioTime = -Infinity;
    this.mutedTrackIds = new Set(
      song.tracks.filter((track) => track.isMuted).map((track) => track.id),
    );
    const transport = Tone.getTransport();
    transport.cancel(0);
    // Preserve the source MIDI's beat resolution, including exact loop positions.
    transport.PPQ = song.ppq;
    transport.on('start', this.handleStart);
    transport.on('loopStart', this.handleLoopStart);
    transport.on('stop', this.handleStop);
    transport.on('pause', this.handleStop);
    transport.scheduleRepeat((time) => {
      if (!this.metronomeEnabled || (this.boundaryAt !== null && time >= this.boundaryAt)) return;
      const beat = Math.round(transport.getTicksAtTime(time) / transport.PPQ);
      this.click(time, beat % song.beatsPerMeasure === 0);
    }, `${transport.PPQ}i`);

    song.tracks.forEach((track, index) => {
      const oscillatorTypes = ['triangle', 'sine', 'triangle8', 'sine4'] as const;
      const synth = new Tone.PolySynth({
        maxPolyphony: 32,
        voice: Tone.Synth,
        options: {
          oscillator: { type: oscillatorTypes[index % oscillatorTypes.length] },
          envelope: { attack: 0.008, decay: 0.08, sustain: 0.35, release: 0.18 },
          volume: -4,
        },
      }).toDestination();
      this.synths.set(track.id, synth);
      this.activeNotes.set(track.id, new Map());

      track.notes.forEach((note) => {
        const start = `${Math.round(note.startBeat * transport.PPQ)}i`;
        const end = `${Math.max(Math.round(note.startBeat * transport.PPQ) + 1, Math.round((note.startBeat + note.durationBeats) * transport.PPQ))}i`;
        transport.schedule((time) => {
          this.attackNote(track.id, note, time);
        }, start);
        // Schedule note-off in musical ticks too: a sustained note must follow
        // tempo changes made after its attack, rather than a fixed second count.
        transport.schedule((time) => this.releaseNote(track.id, note.id, time), end);
      });
    });
  }

  setTranspose(semitones: number): void {
    if (this.transpose === semitones) return;
    this.transpose = semitones;
    this.releaseAll();
    if (this.isStarted()) this.resumeHeldNotes(this.getBeat(), Tone.now());
  }

  setTrackMuted(trackId: string, muted: boolean): void {
    if (muted) {
      this.mutedTrackIds.add(trackId);
      this.synths.get(trackId)?.releaseAll();
      this.activeNotes.get(trackId)?.clear();
    } else {
      this.mutedTrackIds.delete(trackId);
    }
  }

  setBpm(bpm: number): void {
    if (!Number.isFinite(bpm) || bpm <= 0) return;
    Tone.getTransport().bpm.value = bpm;
  }

  setMetronome(enabled: boolean): void { this.metronomeEnabled = enabled; }

  setBreakAtLoop(enabled: boolean): void { this.breakAtLoop = enabled; }

  consumeLoopBoundary(): boolean {
    if (this.boundaryAt === null || Tone.immediate() < this.boundaryAt || this.boundaryConsumed) return false;
    this.boundaryConsumed = true;
    return true;
  }

  previewNote(midi: number): void {
    if (!this.previewSynth) this.previewSynth = new Tone.PolySynth({
      maxPolyphony: 2, voice: Tone.Synth,
      options: { oscillator: { type: 'sine' }, envelope: { attack: 0.01, decay: 0.05, sustain: 0.5, release: 0.15 }, volume: -8 },
    }).toDestination();
    this.previewSynth.releaseAll();
    this.previewSynth.triggerAttackRelease(Tone.Frequency(midi, 'midi').toFrequency(), 0.7);
  }

  async auditionNote(midi: number): Promise<void> { await Tone.start(); this.previewNote(midi); }

  private click(time: number, accent: boolean): void {
    if (!this.clickSynth) this.clickSynth = new Tone.PolySynth({
      maxPolyphony: 4, voice: Tone.Synth,
      options: { oscillator: { type: 'sine' }, envelope: { attack: 0.001, decay: 0.025, sustain: 0, release: 0.01 }, volume: -12 },
    }).toDestination();
    this.clickSynth.triggerAttackRelease(accent ? 1400 : 900, 0.035, time, accent ? 0.75 : 0.5);
  }

  setVolume(percent: number): void {
    const destination = Tone.getDestination();
    const normalized = Math.max(0, Math.min(100, percent));
    destination.mute = normalized === 0;
    // Musical volume curve: 75 % is unity gain and the top end provides
    // extra headroom for quiet MIDI arrangements.
    if (normalized > 0) destination.volume.value = (normalized / 100) * 32 - 24;
  }

  setLoop(enabled: boolean, startBeat: number, endBeat: number): void {
    const transport = Tone.getTransport();
    this.loopStartBeat = Math.round(startBeat * transport.PPQ) / transport.PPQ;
    this.loopEndBeat = Math.round(endBeat * transport.PPQ) / transport.PPQ;
    transport.loopStart = `${Math.round(startBeat * transport.PPQ)}i`;
    transport.loopEnd = `${Math.round(endBeat * transport.PPQ)}i`;
    transport.loop = enabled;
    if (enabled && this.isStarted()) {
      const beat = this.getBeat();
      if (beat < startBeat || beat >= endBeat) this.seek(startBeat);
    }
  }

  async play(fromBeat: number, countInBeats = 0, onCount: (remaining: number) => void = () => {}, restSeconds = 0, onRest: (remaining: number) => void = () => {}): Promise<boolean> {
    this.cancelCountIn();
    const attempt = this.playGeneration;
    await Tone.start();
    if (attempt !== this.playGeneration) return false;
    const restEnds = performance.now() + restSeconds * 1000;
    while (performance.now() < restEnds) {
      onRest(Math.ceil((restEnds - performance.now()) / 1000));
      await new Promise<void>((resolve) => {
        this.resolveCountIn = resolve;
        this.countInTimer = setTimeout(resolve, Math.min(100, restEnds - performance.now()));
      });
      if (attempt !== this.playGeneration) return false;
    }
    onRest(0);
    for (let remaining = Math.ceil(countInBeats); remaining > 0; remaining--) {
      onCount(remaining);
      this.click(Tone.now(), remaining === Math.ceil(countInBeats));
      await new Promise<void>((resolve) => {
        this.resolveCountIn = resolve;
        this.countInTimer = setTimeout(resolve, 60000 / Tone.getTransport().bpm.value);
      });
      if (attempt !== this.playGeneration) return false;
    }
    this.resolveCountIn = undefined;
    this.countInTimer = undefined;
    onCount(0);
    const transport = Tone.getTransport();
    this.boundaryAt = null;
    if (transport.loop && (fromBeat < this.loopStartBeat || fromBeat >= this.loopEndBeat)) fromBeat = this.loopStartBeat;
    transport.ticks = Math.round(fromBeat * transport.PPQ);
    this.commandedBeat = fromBeat;
    this.pausedBeat = fromBeat;
    this.positionReadyAt = Tone.now() + 0.03;
    transport.start(this.positionReadyAt);
    return true;
  }

  pause(): void {
    this.pausedBeat = this.getBeat();
    this.cancelCountIn();
    Tone.getTransport().pause();
    this.boundaryAt = null;
  }

  stop(): void {
    this.boundaryAt = null;
    this.cancelCountIn();
    const transport = Tone.getTransport();
    transport.stop();
    transport.ticks = 0;
    this.pausedBeat = 0;
    this.releaseAll();
  }

  seek(beat: number): void {
    this.boundaryAt = null;
    const transport = Tone.getTransport();
    if (!this.isStarted()) this.releaseAll();
    transport.ticks = Math.max(0, Math.round(beat * transport.PPQ));
    this.commandedBeat = Math.max(0, beat);
    this.pausedBeat = this.commandedBeat;
    this.positionReadyAt = this.isStarted() ? Tone.now() + 60 / transport.bpm.value / transport.PPQ : 0;
  }

  getBeat(): number {
    if (this.boundaryAt !== null && Tone.immediate() >= this.boundaryAt) return this.loopEndBeat;
    if (!this.isStarted()) return this.pausedBeat;
    if (Tone.immediate() < this.positionReadyAt) return this.commandedBeat;
    return Tone.getTransport().getTicksAtTime(Tone.immediate()) / Tone.getTransport().PPQ;
  }

  getCaptureBeat(latencyMs = 0): number | null {
    if (!this.isStarted()) return null;
    const now = Tone.immediate();
    const at = now - latencyMs / 1000;
    if (at < this.positionReadyAt || (now >= this.lastLoopAudioTime && at < this.lastLoopAudioTime)) return null;
    return Tone.getTransport().getTicksAtTime(at) / Tone.getTransport().PPQ;
  }

  getRecordingOffset(startBeat: number): number {
    return Math.max(0, this.positionReadyAt - Tone.immediate()) + (startBeat - this.getBeat()) * 60 / Tone.getTransport().bpm.value;
  }

  isStarted(): boolean {
    if (this.boundaryAt !== null) return Tone.immediate() < this.boundaryAt;
    return Tone.getTransport().state === 'started';
  }

  dispose(): void {
    this.stop();
    this.detachTransportEvents();
    Tone.getTransport().cancel(0);
    this.disposeSynths();
    this.song = undefined;
    this.clickSynth?.dispose();
    this.previewSynth?.dispose();
    this.clickSynth = undefined;
    this.previewSynth = undefined;
  }

  private cancelCountIn(): void {
    this.playGeneration++;
    if (this.countInTimer !== undefined) clearTimeout(this.countInTimer);
    this.resolveCountIn?.();
    this.resolveCountIn = undefined;
    this.countInTimer = undefined;
    this.clickSynth?.releaseAll();
  }

  private detachTransportEvents(): void {
    const transport = Tone.getTransport();
    transport.off('start', this.handleStart);
    transport.off('loopStart', this.handleLoopStart);
    transport.off('stop', this.handleStop);
    transport.off('pause', this.handleStop);
  }

  private attackNote(trackId: string, note: MidiNoteData, time: number): void {
    if (this.boundaryAt !== null && time >= this.boundaryAt) return;
    if (this.mutedTrackIds.has(trackId)) return;
    const active = this.activeNotes.get(trackId);
    if (!active || active.has(note.id)) return;
    const midi = Math.min(127, Math.max(0, note.midi + this.transpose));
    // Overlapping copies of the same pitch share a voice until the last note-off.
    const alreadySounding = [...active.values()].includes(midi);
    active.set(note.id, midi);
    if (!alreadySounding) this.synths.get(trackId)?.triggerAttack(
      Tone.Frequency(midi, 'midi').toFrequency(), time, Math.max(0.12, note.velocity * 0.9),
    );
  }

  private releaseNote(trackId: string, noteId: string, time: number): void {
    const active = this.activeNotes.get(trackId);
    const midi = active?.get(noteId);
    if (!active || midi === undefined) return;
    active.delete(noteId);
    if (![...active.values()].includes(midi)) {
      this.synths.get(trackId)?.triggerRelease(Tone.Frequency(midi, 'midi').toFrequency(), time);
    }
  }

  private resumeHeldNotes(beat: number, time: number): void {
    const ppq = Tone.getTransport().PPQ;
    const tick = Math.round(beat * ppq);
    this.song?.tracks.forEach((track) => track.notes.forEach((note) => {
      if (Math.round(note.startBeat * ppq) < tick && Math.round((note.startBeat + note.durationBeats) * ppq) > tick) {
        this.attackNote(track.id, note, time);
      }
    }));
  }

  private disposeSynths(): void {
    this.synths.forEach((synth) => synth.dispose());
    this.synths.clear();
    this.activeNotes.clear();
  }

  private releaseAll(time?: number): void {
    this.synths.forEach((synth) => synth.releaseAll(time));
    this.activeNotes.forEach((notes) => notes.clear());
  }
}
