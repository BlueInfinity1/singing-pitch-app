import { Gauge, Pause, Play, RotateCcw, Repeat2, SkipBack, Volume2, VolumeX } from 'lucide-react';
import { formatBeatPosition } from '../midi';
import { useState } from 'react';
import { parseDecimal } from '../practice';

interface TransportBarProps {
  restRemaining?: number;
  isPlaying: boolean;
  countInRemaining: number;
  playheadBeat: number;
  totalBeats: number;
  beatsPerMeasure: number;
  bpm: number;
  originalBpm: number;
  volume: number;
  loopEnabled: boolean;
  onPlayToggle: () => void;
  onRestart: () => void;
  onBpmChange: (bpm: number) => void;
  onVolumeChange: (volume: number) => void;
  onMuteToggle: () => void;
  onLoopToggle: () => void;
}

export function TransportBar({
  restRemaining = 0,
  isPlaying,
  countInRemaining,
  playheadBeat,
  totalBeats,
  beatsPerMeasure,
  bpm,
  originalBpm,
  volume,
  loopEnabled,
  onPlayToggle,
  onRestart,
  onBpmChange,
  onVolumeChange,
  onMuteToggle,
  onLoopToggle,
}: TransportBarProps) {
  const [bpmDraft, setBpmDraft] = useState<string | null>(null);
  const [invalidBpm, setInvalidBpm] = useState(false);
  const minBpm = Math.min(40, originalBpm, bpm);
  const maxBpm = Math.max(220, originalBpm, bpm);
  const commitBpm = () => {
    if (bpmDraft === null) return;
    const value = parseDecimal(bpmDraft);
    if (value === null || value < minBpm || value > maxBpm) {
      setInvalidBpm(true);
      return;
    }
    onBpmChange(value);
    setBpmDraft(null);
    setInvalidBpm(false);
  };
  return (
    <div className="transport-bar">
      <div className="transport-buttons">
        <button type="button" className="icon-button" onClick={onRestart} aria-label="Palaa loopin alkuun">
          <SkipBack size={18} fill="currentColor" />
        </button>
        <button type="button" className="play-button" onClick={onPlayToggle} aria-label={isPlaying ? 'Tauko' : 'Toista'}>
          {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
        </button>
        <button
          type="button"
          className={`icon-button ${loopEnabled ? 'active' : ''}`}
          onClick={onLoopToggle}
          aria-label="Looppaus"
          aria-pressed={loopEnabled}
        >
          <Repeat2 size={18} />
        </button>
      </div>

      <div className="position-readout" title={`Tahti ja isku. Biittikohta kappaleen alusta: ${Number(playheadBeat.toFixed(3))}`}>
        {restRemaining > 0 ? <strong className="count-in" role="status">Hengähdys {restRemaining} s</strong> : countInRemaining > 0 ? <strong className="count-in" role="status">Alkulaskenta {countInRemaining}</strong> : <><small>TAHTI</small><strong>{formatBeatPosition(playheadBeat, beatsPerMeasure)}</strong><span>/ {formatBeatPosition(totalBeats, beatsPerMeasure)}</span></>}
      </div>

      <div className="transport-spacer" />

      <div className="bpm-control">
        <Gauge size={17} />
        <div className="bpm-copy">
          <small>NOPEUS</small>
          {bpmDraft === null ? (
            <button type="button" className="bpm-value" onClick={() => setBpmDraft(String(bpm))} title="Klikkaa ja syötä tarkka BPM" aria-label={`Muokkaa nopeutta: ${bpm} BPM`}>
              {bpm} <span>BPM</span>
            </button>
          ) : (
            <input
              className="bpm-input"
              type="text"
              inputMode="decimal"
              autoFocus
              value={bpmDraft}
              aria-label="Tarkka BPM"
              aria-invalid={invalidBpm}
              title={`BPM ${minBpm}–${maxBpm}. Enter vahvistaa, Esc peruu.`}
              onFocus={(event) => event.target.select()}
              onChange={(event) => { setBpmDraft(event.target.value); setInvalidBpm(false); }}
              onBlur={commitBpm}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitBpm();
                if (event.key === 'Escape') { setBpmDraft(null); setInvalidBpm(false); }
              }}
            />
          )}
          {invalidBpm && <small className="bpm-error" role="alert">{minBpm}–{maxBpm} BPM</small>}
        </div>
        <input
          type="range"
          min={minBpm}
          max={maxBpm}
          step="0.1"
          value={bpm}
          onChange={(event) => onBpmChange(Number(event.target.value))}
          aria-label="Soittonopeus"
        />
        <button type="button" className="reset-button" onClick={() => onBpmChange(originalBpm)} title="Palauta alkuperäinen BPM">
          <RotateCcw size={14} />
        </button>
      </div>

      <div className="volume-control">
        <button type="button" onClick={onMuteToggle} aria-label={volume === 0 ? 'Poista mykistys' : 'Mykistä MIDI'}>
          {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        <input
          type="range"
          min="0"
          max="100"
          value={volume}
          onChange={(event) => onVolumeChange(Number(event.target.value))}
          aria-label="MIDI-äänenvoimakkuus"
        />
        <strong>{volume} %</strong>
      </div>
    </div>
  );
}
