import { Check, Eye, EyeOff, FileMusic, FolderOpen, Mic2, Save, Upload, Volume2, VolumeX, Plus, X } from 'lucide-react';
import { useEffect, useRef, type ChangeEvent } from 'react';
import type { MidiTrackData } from '../types';
import { Widget, WidgetStack } from './WidgetStack';
import brandLogo from '../../assets/brand/feathersing/svg/feathersing-logo-on-dark.svg';
import { getFeatureFlags } from '../featureFlags';
import { TrackOverlapWarning } from './TrackOverlapWarning';
import type { TrackOverlap } from '../trackOverlaps';

interface TrackSidebarProps {
  songName: string;
  tracks: MidiTrackData[];
  voiceTrackId: string;
  beatsPerMeasure: number;
  onOverlapFocus: (trackId: string, overlap: TrackOverlap) => void;
  locatedNote: { trackId: string; noteId: string; keepTrackScroll?: boolean } | null;
  hiddenTrackIds: string[];
  libraryFiles: MidiFileEntry[];
  recentFiles: MidiFileEntry[];
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onNativeImport: () => void;
  onOpenKnownFile: (filePath: string) => void;
  onLoadDemo: () => void;
  onVoiceTrackChange: (trackId: string) => void;
  onToggleMute: (trackId: string) => void;
  onToggleVisibility: (trackId: string) => void;
  onSaveProject: () => void;
  onSaveAsProject: () => void;
  onAddQuickFile: () => void;
  onRemoveQuickFile: (filePath: string) => void;
  projectPath: string;
  onOpenProject: (event?: ChangeEvent<HTMLInputElement>) => void;
  projectBusy: boolean;
  saveDisabled: boolean;
  projectStatus: string;
}

export function TrackSidebar({
  songName,
  tracks,
  voiceTrackId,
  beatsPerMeasure, onOverlapFocus,
  locatedNote,
  hiddenTrackIds,
  libraryFiles,
  recentFiles,
  onImport,
  onNativeImport,
  onOpenKnownFile,
  onLoadDemo,
  onVoiceTrackChange,
  onToggleMute,
  onToggleVisibility,
  onSaveProject, onSaveAsProject, onAddQuickFile, onRemoveQuickFile, projectPath,
  onOpenProject,
  projectBusy,
  saveDisabled,
  projectStatus,
}: TrackSidebarProps) {
  const trackRows = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => {
    if (locatedNote && !locatedNote.keepTrackScroll) trackRows.current.get(locatedNote.trackId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [locatedNote]);
  return (
    <aside className="sidebar" data-widget-scroll>
      <div className="brand-block">
        <img className="brand-logo" src={brandLogo} alt="FeatherSing" width={520} height={136} draggable={false} />
      </div>

      <WidgetStack panel="left">
      <Widget id="project" title="Kappale ja projekti">
      <div className="file-card">
        <FileMusic size={18} />
        <div>
          <small>AVOINNA</small>
          <strong title={songName}>{songName}</strong>
        </div>
      </div>

      <div className="project-actions">
        <button type="button" onClick={onSaveProject} disabled={projectBusy || saveDisabled} title={projectPath || 'Tallenna nuotit, asetukset ja harjoitusotot (Ctrl+S). Toisto pysäytetään tarvittaessa.'}><Save size={14} /> Tallenna projekti</button>
        {window.desktop ? <button type="button" disabled={projectBusy} onClick={() => onOpenProject()}><FolderOpen size={14} /> Avaa projekti</button> : <label className={projectBusy ? 'disabled' : ''}><FolderOpen size={14} /> Avaa projekti<input type="file" accept=".pitchproject" disabled={projectBusy} onChange={onOpenProject} /></label>}
      </div>
      <button type="button" className="save-as-button" disabled={projectBusy} onClick={onSaveAsProject}>Tallenna nimellä…</button>
      <div className="project-status" role="status">{projectBusy ? 'Käsitellään projektia…' : projectStatus || 'Nuotit, asetukset ja otot yhdessä tiedostossa'}</div>

      {window.desktop ? (
        <button type="button" className="import-button" disabled={projectBusy} onClick={onNativeImport}>
          <Upload size={17} />
          Avaa MIDI-tiedosto
        </button>
      ) : (
        <label className="import-button">
          <Upload size={17} />
          Tuo MIDI-tiedosto
          <input type="file" accept=".mid,.midi,audio/midi" onChange={onImport} />
        </label>
      )}
      <button type="button" className="demo-button" disabled={projectBusy} onClick={onLoadDemo}>Palauta demokappale</button>
      </Widget>

      {window.desktop && <Widget id="library" title="Pikavalinnat" defaultHeight={200} actions={<button className="add-quick-file" type="button" onClick={onAddQuickFile} disabled={projectBusy} aria-label="Lisää pikavalintoihin"><Plus size={13} /> Lisää</button>}>
        <div className="file-list">
          {libraryFiles.map(file => <div className="file-list-row" key={file.path}>
            <button type="button" className="quick-file" disabled={projectBusy} onClick={() => onOpenKnownFile(file.path)} title={file.path}>
              {file.kind === 'project' ? <FolderOpen size={13} /> : <FileMusic size={13} />}<span>{file.name.replace(/\.(midi?|pitchproject)$/i, '')}</span>
            </button>
            <button className="remove-quick-file" type="button" disabled={projectBusy} onClick={() => onRemoveQuickFile(file.path)} aria-label={`Poista pikavalinta ${file.name}`} title="Poista pikavalinta. Alkuperäinen tiedosto säilyy."><X size={13} /></button>
          </div>)}
          {libraryFiles.length === 0 && <small className="file-list-empty">Lisää MIDI-kappale tai harjoitusprojekti.</small>}
        </div>
      </Widget>}
      {recentFiles.length > 0 && <Widget id="recent" title="Viimeksi avatut" defaultHeight={160} actions={<small>{recentFiles.length}</small>}>
        <div className="file-list">{recentFiles.map(file => <button type="button" className="quick-file" disabled={projectBusy} key={file.path} onClick={() => onOpenKnownFile(file.path)} title={file.path}>
          {file.kind === 'project' ? <FolderOpen size={13} /> : <FileMusic size={13} />}<span>{file.name.replace(/\.(midi?|pitchproject)$/i, '')}</span><small className="file-kind">{file.kind === 'project' ? 'Projekti' : 'MIDI'}</small>
        </button>)}</div>
      </Widget>}

      <Widget id="tracks" title="Raidat" defaultHeight={320} actions={<small>{tracks.length}</small>}>
      <span className="sr-only" role="status">{locatedNote ? `Paikannettu raita: ${tracks.find(track => track.id === locatedNote.trackId)?.name ?? ''}` : ''}</span>
      {tracks.filter(track => track.id === voiceTrackId).map(track => <TrackOverlapWarning key={track.id} track={track} beatsPerMeasure={beatsPerMeasure} onFocus={overlap => onOverlapFocus(track.id, overlap)} />)}
      <div className="track-list">
        {tracks.map((track) => {
          const isVoice = track.id === voiceTrackId;
          const isHidden = hiddenTrackIds.includes(track.id);
          return (
            <div className={`track-item ${isVoice ? 'selected' : ''} ${locatedNote?.trackId === track.id ? 'located' : ''} ${track.isMuted ? 'muted' : ''} ${isHidden ? 'hidden' : ''}`} key={track.id}
              data-track-id={track.id} ref={element => { if (element) trackRows.current.set(track.id, element); else trackRows.current.delete(track.id); }}>
              <button
                className="track-main"
                type="button"
                onClick={() => onVoiceTrackChange(track.id)}
                aria-label={`Aseta ${track.name} lauluraidaksi`}
                title={`${track.name} · ${track.instrument}. Klikkaa asettaaksesi lauluraidaksi.`}
              >
                <span className="track-color" style={{ backgroundColor: track.color }} />
                <span className="track-copy">
                  <strong>{track.name}</strong>
                  <small>{track.instrument} · {track.notes.length} nuottia</small>
                </span>
                {isVoice && <span className="voice-badge"><Mic2 size={12} /> Laulu</span>}
              </button>
              <button
                type="button"
                className="visibility-button"
                onClick={() => onToggleVisibility(track.id)}
                aria-label={isHidden ? `Näytä ${track.name}` : `Piilota ${track.name}`}
                title={isHidden ? 'Näytä sävelpalkit' : 'Piilota sävelpalkit'}
              >
                {isHidden ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <button
                type="button"
                className="mute-button"
                onClick={() => onToggleMute(track.id)}
                aria-label={track.isMuted ? `Poista ${track.name} mykistys` : `Mykistä ${track.name}`}
              >
                {track.isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              {isVoice && <Check className="track-check" size={13} />}
            </div>
          );
        })}
      </div>
      </Widget>
      </WidgetStack>

      <div className="privacy-note">
        <span className="privacy-dot" />
        Harjoittelu tapahtuu tällä laitteella.{getFeatureFlags().ai && ' AI-tuonti lähettää valitun tekstin ja MIDI-tiedot pilveen pyydettäessä.'}
      </div>
    </aside>
  );
}
