import { AlertTriangle, ChevronLeft, ChevronRight, CircleHelp, Redo2, Save, SlidersHorizontal, Undo2 } from 'lucide-react';
import brandSymbol from '../assets/brand/feathersing/svg/feathersing-symbol-micro.svg';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { chooseVoiceTrack, createDemoSong, findTargetNote, parseMidiFile } from './midi';
import { MidiPlayback } from './playback';
import { normalizeLoop, type LoopRange } from './practice';
import { analyzeTake, DEFAULT_FEEDBACK } from './feedback';
import { PracticeRecorder } from './recording';
import { downloadFile, MAX_PROJECT_BYTES, parseProject, serializeProject, type ProjectSettings } from './project';
import { projectChangeKey } from './projectChanges';
import { PracticeHistory, type PracticeEditPatch, type PracticeEditState } from './practiceHistory';
import { usePanelLayout } from './usePanelLayout';
import { useWidgetLayout } from './useWidgetLayout';
import { WidgetWorkspace } from './components/WidgetStack';
import { HelpDialog } from './components/HelpDialog';
import { Dialog } from './components/Dialog';
import { useMicrophone } from './useMicrophone';
import { useTakeAudio } from './useTakeAudio';
import { SessionPanel } from './components/SessionPanel';
import { NoteInspector } from './components/NoteInspector';
import { PianoRoll } from './components/PianoRoll';
import { LyricsEditor } from './components/LyricsEditor';
import { getFeatureFlags } from './featureFlags';
import { lyricPlacements, mergeTrackLyrics } from './lyrics';
import { useLyricGroupMove } from './useLyricGroupMove';
import { LYRICS_DISPLAY_KEY, readLyricsDisplay } from './lyricsDisplay';
import { PracticePanel } from './components/PracticePanel';
import { TrackSidebar } from './components/TrackSidebar';
import { TransportBar } from './components/TransportBar';
import { TrainingPanel } from './components/TrainingPanel';
import { CalibrationPanel } from './components/CalibrationPanel';
import { ViewMenu } from './components/ViewMenu';
import { parseViewPreferences, VIEW_PREFERENCES_KEY, type ViewFeature, type ViewPreferences } from './viewPreferences';
import { MAX_VOCAL_SHIFT, readStoredVocalShift, takeDisplaySamples, vocalShiftInSemitones, VOCAL_SHIFT_STORAGE_KEY } from './vocalShift';
import { DEFAULT_REPETITION, nextTempo, sameRange, successfulTake } from './training';
import type { DetectedPitch, FeedbackSettings, PracticeRegion, PracticeTake, RepetitionSettings, SongData, TrackLyrics, VocalPitchSample } from './types';

const TRANSPOSE_STORAGE_KEY = 'capella-song-transpose';
const FEATURE_WIDGETS: Partial<Record<ViewFeature, string>> = {
  loopControls: 'loop', vocalShift: 'pitch', micSensitivity: 'pitch', transpose: 'transpose',
  timing: 'timing-feedback', feedback: 'timing-feedback', namedRegions: 'training', repetition: 'training',
  suggestions: 'training', progress: 'training', calibration: 'calibration', noteInspector: 'inspector',
};
const AiLyricsDialog = lazy(() => import('./components/AiLyricsDialog').then(module => ({ default: module.AiLyricsDialog })));

function readSongTranspose(songName: string): number {
  try {
    const values = JSON.parse(localStorage.getItem(TRANSPOSE_STORAGE_KEY) ?? '{}');
    const value = Number(values[songName.toLocaleLowerCase()]);
    return Number.isFinite(value) ? Math.max(-36, Math.min(36, value)) : 0;
  } catch {
    return 0;
  }
}

function saveSongTranspose(songName: string, transpose: number): void {
  try {
    const values = JSON.parse(localStorage.getItem(TRANSPOSE_STORAGE_KEY) ?? '{}');
    values[songName.toLocaleLowerCase()] = transpose;
    localStorage.setItem(TRANSPOSE_STORAGE_KEY, JSON.stringify(values));
  } catch {
    localStorage.setItem(TRANSPOSE_STORAGE_KEY, JSON.stringify({ [songName.toLocaleLowerCase()]: transpose }));
  }
}

function App() {
  const { ai: aiEnabled } = getFeatureFlags();
  const [song, setSong] = useState<SongData>(() => createDemoSong());
  const [voiceTrackId, setVoiceTrackId] = useState('demo-melody');
  const [bpm, setBpm] = useState(song.originalBpm);
  const [volume, setVolume] = useState(75);
  const [volumeBeforeMute, setVolumeBeforeMute] = useState(75);
  const [transpose, setTranspose] = useState(() => readSongTranspose(song.name));
  const [transposeStep, setTransposeStep] = useState<1 | 12>(1);
  const [vocalShiftSemitones, setVocalShiftSemitones] = useState(() => {
    try { return readStoredVocalShift(localStorage.getItem(VOCAL_SHIFT_STORAGE_KEY), localStorage.getItem('capella-vocal-octave-shift')); }
    catch { return 0; }
  });
  const vocalOctaveShift = Math.trunc(vocalShiftSemitones / 12);
  const vocalSemitoneShift = vocalShiftSemitones % 12;
  const [viewPreferences, setViewPreferences] = useState(() => {
    try { return parseViewPreferences(localStorage.getItem(VIEW_PREFERENCES_KEY)); }
    catch { return parseViewPreferences(null); }
  });
  useEffect(() => { try { localStorage.setItem(VIEW_PREFERENCES_KEY, JSON.stringify(viewPreferences)); } catch { /* View remains usable without storage. */ } }, [viewPreferences]);
  useEffect(() => { try { localStorage.setItem(VOCAL_SHIFT_STORAGE_KEY, String(vocalShiftSemitones)); } catch { /* The project still preserves the shift. */ } }, [vocalShiftSemitones]);
  const panelLayout = usePanelLayout();
  const widgetLayout = useWidgetLayout();
  const [helpOpen, setHelpOpen] = useState(false);
  const [lyricsEditing, setLyricsEditing] = useState(false);
  const [lyricsDisplay, setLyricsDisplay] = useState(() => {
    try { return readLyricsDisplay(localStorage.getItem(LYRICS_DISPLAY_KEY)); }
    catch { return readLyricsDisplay(null); }
  });
  useEffect(() => { try { localStorage.setItem(LYRICS_DISPLAY_KEY, JSON.stringify(lyricsDisplay)); } catch { /* Keep display controls usable without storage. */ } }, [lyricsDisplay]);
  const [aiLyricsImport, setAiLyricsImport] = useState<{ text: string; excerpt: boolean } | null>(null);
  const [selectedLyricId, setSelectedLyricId] = useState<string | null>(null);
  const [lyricTrack, setLyricTrack] = useState(voiceTrackId);
  if (lyricTrack !== voiceTrackId) {
    setLyricTrack(voiceTrackId);
    setSelectedLyricId(null);
  }
  const [activeSettingsOpen, setActiveSettingsOpen] = useState(false);
  const [replacePrompt, setReplacePrompt] = useState(false);
  const replaceAnswer = useRef<((proceed: boolean) => void) | null>(null);
  const [projectPath, setProjectPath] = useState('');
  const [loopPreview, setLoopPreview] = useState<LoopRange | null>(null);
  const [loopEditRevision, setLoopEditRevision] = useState(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [historyMessage, setHistoryMessage] = useState('');
  const [practiceHistory] = useState(() => new PracticeHistory());
  const [, renderHistory] = useState(0);
  const historyAction = useRef<(direction: 'undo' | 'redo') => void>(() => {});
  const [regionRecall, setRegionRecall] = useState<(LoopRange & { revision: number }) | null>(null);
  const [loopStart, setLoopStart] = useState(0);
  const [loopEnd, setLoopEnd] = useState(song.totalBeats);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [snapToBeats, setSnapToBeats] = useState(() => localStorage.getItem('capella-snap-to-beats') !== 'false');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [countInRemaining, setCountInRemaining] = useState(0);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const [countInBars, setCountInBars] = useState<0 | 1 | 2>(0);
  const [inputLatencyMs, setInputLatencyMs] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackSettings>(DEFAULT_FEEDBACK);
  const [regions, setRegions] = useState<PracticeRegion[]>([]);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);
  // The recorder and keyboard handlers must only see committed edits.
  const editState = useRef<PracticeEditState>({ loopStart, loopEnd, loopEnabled, voiceTrackId, regions });
  useLayoutEffect(() => {
    editState.current = { loopStart, loopEnd, loopEnabled, voiceTrackId, regions, lyrics: song.lyrics ?? [] };
  });
  const recordEdit = useCallback((patch: PracticeEditPatch, label: string) => {
    const next = { ...editState.current, ...patch };
    if (practiceHistory.record(editState.current, next, label)) {
      editState.current = next;
      renderHistory(value => value + 1);
      setHistoryMessage('');
    }
    setLoopEditRevision(value => value + 1);
    setLoopPreview(null);
  }, [practiceHistory]);
  const [repetition, setRepetition] = useState<RepetitionSettings>(DEFAULT_REPETITION);
  const [restRemaining, setRestRemaining] = useState(0);
  const [successStreak, setSuccessStreak] = useState(0);
  const [trainingStatus, setTrainingStatus] = useState('');
  const [calibrating, setCalibrating] = useState(false);
  const streakRef = useRef(0);
  const cycleComplete = useRef(() => {});
  const activeRegionRef = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    activeRegionRef.current = regions.find(region => region.voiceTrackId === voiceTrackId && sameRange(region, { startBeat: loopStart, endBeat: loopEnd }))?.id;
  });
  const [takes, setTakes] = useState<PracticeTake[]>([]);
  const [removedTake, setRemovedTake] = useState<PracticeTake | null>(null);
  const [selectedTakeId, setSelectedTakeId] = useState('');
  const [comparisonTakeId, setComparisonTakeId] = useState('');
  const [inspectedNote, setInspectedNote] = useState<{ trackId: string; noteId: string; focus?: boolean; keepTrackScroll?: boolean } | null>(null);
  const [recordArmed, setRecordArmed] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectStatus, setProjectStatus] = useState('');
  const [dirty, setDirty] = useState(false);
  const [playheadBeat, setPlayheadBeat] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState('');
  const [libraryFiles, setLibraryFiles] = useState<MidiFileEntry[]>([]);
  const [recentFiles, setRecentFiles] = useState<MidiFileEntry[]>([]);
  const [vocalSamples, setVocalSamples] = useState<VocalPitchSample[]>([]);
  const [hiddenTrackIds, setHiddenTrackIds] = useState<string[]>([]);
  const [clearOnPlay, setClearOnPlay] = useState(
    () => localStorage.getItem('capella-clear-on-play') === 'true',
  );
  const [followPlayhead, setFollowPlayhead] = useState(
    () => localStorage.getItem('capella-follow-playhead') === 'true',
  );
  const [scoreRevision, setScoreRevision] = useState(0);
  const [playback] = useState(() => new MidiPlayback());
  const armedRef = useRef(recordArmed);
  const [recorder] = useState(() => new PracticeRecorder((message, reason) => {
    if (reason === 'start') setRecordArmed(false);
    setError(message);
  }));
  const lastObservedBeat = useRef(0);
  const lastRecordedBeat = useRef(0);
  const projectGeneration = useRef(0);
  const { isRecording, pendingTakes } = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot);
  const takeSequence = useRef(0);
  const takesRef = useRef(takes);
  const inputStreamRef = useRef<MediaStream | null>(null);
  const startGeneration = useRef(0);
  const cancelPendingMicrophone = useRef(() => {});
  const dirtyRef = useRef(false);
  const cleanKey = useRef<string | null>(null);
  const cleanOnLoad = useRef(true);
  const latestChangeKey = useRef<() => string>(() => '');
  const saveAction = useRef<(saveAs?: boolean) => Promise<boolean>>(async () => false);
  const saving = useRef(false);
  const recordingSettings = useRef({ voiceTrackId, bpm, transpose, vocalOctaveShift, vocalSemitoneShift, inputLatencyMs });
  useLayoutEffect(() => {
    recordingSettings.current = { voiceTrackId, bpm, transpose, vocalOctaveShift, vocalSemitoneShift, inputLatencyMs };
  });
  const markDirty = useCallback(() => { setProjectStatus(''); }, []);

  const finishTake = useCallback((endBeat: number, reason: PracticeTake['endReason']) => {
    if (!recorder.isRecording()) return Promise.resolve(null);
    const generation = projectGeneration.current;
    return recorder.finish(endBeat, reason).then((take) => {
      if (!take || generation !== projectGeneration.current) return null;
      takesRef.current = [...takesRef.current, take].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      setTakes(takesRef.current);
      setSelectedTakeId(take.id);
      markDirty();
      return take;
    });
  }, [markDirty, recorder]);

  const beginTake = useCallback((startBeat: number) => {
    if (!armedRef.current || !inputStreamRef.current || recorder.isRecording()) return;
    const settings = recordingSettings.current;
    const started = recorder.tryBegin({
      voiceTrackId: settings.voiceTrackId,
      bpm: settings.bpm,
      transpose: settings.transpose,
      vocalOctaveShift: settings.vocalOctaveShift,
      vocalSemitoneShift: settings.vocalSemitoneShift,
      regionId: activeRegionRef.current,
      name: `Otto ${takeSequence.current + 1}`,
      startBeat,
      audioOffsetSeconds: playback.getRecordingOffset(startBeat) + settings.inputLatencyMs / 1000,
    }, inputStreamRef.current, takesRef.current.length);
    if (started) {
      takeSequence.current++;
      lastRecordedBeat.current = startBeat;
    } else {
      armedRef.current = false;
    }
  }, [playback, recorder]);

  const refreshMidiFiles = useCallback(async () => {
    if (!window.desktop) return;
    const files = await window.desktop.listMidiFiles();
    setLibraryFiles(files.library);
    setRecentFiles(files.recent);
  }, []);

  useEffect(() => {
    if (!window.desktop) return;
    let active = true;
    void window.desktop.listMidiFiles().then(files => {
      if (!active) return;
      setLibraryFiles(files.library);
      setRecentFiles(files.recent);
    }).catch(() => { if (active) setError('Pikavalintojen lataus epäonnistui.'); });
    return () => { active = false; };
  }, []);

  // Only a new score should rebuild the scheduled notes. Normal parameter
  // adjustments keep the same transport and use the latest committed values.
  const configureScore = useEffectEvent(() => {
    playback.configure(song);
    playback.setBpm(bpm);
    playback.setLoop(loopEnabled, loopStart, loopEnd);
    playback.setTranspose(transpose);
  });
  useEffect(() => {
    configureScore();
    return () => playback.dispose();
  }, [playback, scoreRevision]);

  useEffect(() => { playback.setMetronome(metronomeEnabled); }, [metronomeEnabled, playback]);
  useEffect(() => { playback.setBreakAtLoop(repetition.restSeconds > 0 || repetition.countInEachLoop || repetition.adaptiveEnabled); }, [playback, repetition]);
  const streakContext = useMemo(() => ({ bpm, voiceTrackId, transpose, vocalShiftSemitones, inputLatencyMs, feedback }),
    [bpm, voiceTrackId, transpose, vocalShiftSemitones, inputLatencyMs, feedback]);
  const [streakSettings, setStreakSettings] = useState(streakContext);
  if (streakSettings !== streakContext) {
    setStreakSettings(streakContext);
    setSuccessStreak(0);
  }
  useLayoutEffect(() => { streakRef.current = 0; }, [streakContext]);

  useEffect(() => {
    playback.setVolume(volume);
  }, [playback, volume]);

  useEffect(() => {
    // Finish at the old position before a changed loop can move the transport.
    // The next take starts only after all new playback settings are applied.
    const wasRecording = recorder.isRecording();
    if (wasRecording) void finishTake(playback.getBeat(), 'settings');
    playback.setBpm(bpm);
    playback.setTranspose(transpose);
    playback.setLoop(loopEnabled, loopStart, loopEnd);
    if (wasRecording) {
      beginTake(playback.getBeat());
      lastObservedBeat.current = playback.getBeat();
    }
  }, [beginTake, bpm, finishTake, inputLatencyMs, loopEnabled, loopEnd, loopStart, playback, recorder, transpose, vocalShiftSemitones, voiceTrackId]);

  useEffect(() => {
    if (!isPlaying) return undefined;
    let frame = 0;
    lastObservedBeat.current = playback.getBeat();
    const update = () => {
      if (playback.consumeLoopBoundary()) { cycleComplete.current(); return; }
      const beat = playback.getBeat();
      if (loopEnabled && beat < lastObservedBeat.current - 0.01) {
        finishTake(loopEnd, 'loop');
        beginTake(loopStart);
        lastRecordedBeat.current = loopStart;
        if (clearOnPlay) setVocalSamples([]);
      }
      lastObservedBeat.current = beat;
      if (!loopEnabled && beat >= song.totalBeats) {
        playback.pause();
        finishTake(song.totalBeats, 'song-end');
        setPlayheadBeat(song.totalBeats);
        setIsPlaying(false);
        return;
      }
      setPlayheadBeat(beat);
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [beginTake, clearOnPlay, finishTake, isPlaying, loopEnabled, loopEnd, loopStart, playback, song.totalBeats]);

  const voiceTrack = song.tracks.find((track) => track.id === voiceTrackId);
  const lyricGroupEditing = useLyricGroupMove(voiceTrack, song.lyrics?.find(lyrics => lyrics.trackId === voiceTrackId), selectedLyricId);
  const { setEnabled: setLyricGroupEnabled } = lyricGroupEditing;
  useEffect(() => { if (!lyricsEditing) setLyricGroupEnabled(false); }, [lyricsEditing, setLyricGroupEnabled]);
  const targetNote = useMemo(
    () => findTargetNote(voiceTrack, playheadBeat, transpose),
    [playheadBeat, transpose, voiceTrack],
  );

  const stopPractice = useCallback(() => {
    startGeneration.current++;
    cancelPendingMicrophone.current();
    playback.pause();
    const beat = Math.min(song.totalBeats, playback.getBeat());
    finishTake(beat, 'stop');
    setPlayheadBeat(beat);
    setIsPlaying(false);
    setIsStarting(false);
    setCountInRemaining(0);
    setRestRemaining(0);
    streakRef.current = 0;
    setSuccessStreak(0);
    setTrainingStatus('');
  }, [finishTake, playback, song.totalBeats]);

  const prepareReplace = useCallback(async () => {
    stopPractice();
    await recorder.flush();
    if (cleanKey.current === latestChangeKey.current()) return true;
    return new Promise<boolean>(resolve => { replaceAnswer.current = resolve; setReplacePrompt(true); });
  }, [recorder, stopPractice]);

  const resetSession = useCallback(() => {
    projectGeneration.current++;
    setIsPlaying(false);
    cleanOnLoad.current = true;
    setProjectPath('');
    setLoopPreview(null);
    setRegionRecall(null);
    setSelectedRegionId(null);
    setSelectedLyricId(null);
    setLyricsEditing(false);
    setAiLyricsImport(null);
    practiceHistory.clear();
    renderHistory(value => value + 1);
    setLoopEditRevision(value => value + 1);
    setHistoryRevision(value => value + 1);
    setHistoryMessage('');
    takesRef.current = [];
    takeSequence.current = 0;
    setTakes([]);
    setRemovedTake(null);
    setSelectedTakeId('');
    setComparisonTakeId('');
    setInspectedNote(null);
    armedRef.current = false;
    setRecordArmed(false);
    dirtyRef.current = false;
    setDirty(false);
    setProjectStatus('');
    setRegions([]);
    setRepetition(DEFAULT_REPETITION);
    setCalibrating(false);
  }, [practiceHistory]);

  const applyMidiData = useCallback(async (data: ArrayBuffer, name: string) => {
      const imported = parseMidiFile(data, name);
      if (!await prepareReplace()) return false;
      resetSession();
      playback.pause();
      setSong(imported);
      setVoiceTrackId(imported.lyrics?.[0]?.trackId ?? chooseVoiceTrack(imported.tracks)?.id ?? imported.tracks[0].id);
      setBpm(imported.originalBpm);
      setTranspose(readSongTranspose(imported.name));
      setLoopStart(0);
      setLoopEnd(imported.totalBeats);
      setLoopEnabled(true);
      setCountInBars(0);
      setPlayheadBeat(0);
      setZoom(1);
      setVocalSamples([]);
      setHiddenTrackIds([]);
      setScoreRevision((current) => current + 1);
      return true;
  }, [playback, prepareReplace, resetSession]);

  const importMidi = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setError('');
      await applyMidiData(await file.arrayBuffer(), file.name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'MIDI-tiedoston lukeminen epäonnistui.');
    } finally {
      event.target.value = '';
    }
  };

  const applyDesktopMidi = useCallback(async (payload: MidiFilePayload) => {
    const bytes = payload.data instanceof Uint8Array ? payload.data : Uint8Array.from(payload.data);
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return applyMidiData(data, payload.name);
  }, [applyMidiData]);

  const recordAcceptedFile = async (filePath: string) => {
    try { await window.desktop?.acceptFile(filePath); await refreshMidiFiles(); }
    catch { setError('Tiedosto avattiin, mutta avaushistoriaa ei voitu tallentaa.'); }
  };
  const acceptPayload = async (payload: PracticeFilePayload) => {
    const applied = payload.kind === 'project' ? await applyProject(payload.contents) : await applyDesktopMidi(payload);
    if (!applied) return;
    if (payload.kind === 'project') setProjectPath(payload.path);
    await recordAcceptedFile(payload.path);
  };
  const openNativeMidi = async () => {
    setProjectBusy(true);
    try { setError(''); const payload = await window.desktop?.openMidiFile(); if (payload) await acceptPayload(payload); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'MIDI-tiedoston avaaminen epäonnistui.'); }
    finally { setProjectBusy(false); }
  };
  const openKnownMidi = async (filePath: string) => {
    setProjectBusy(true);
    try { setError(''); const payload = await window.desktop?.openKnownMidiFile(filePath); if (payload) await acceptPayload(payload); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Tiedoston avaaminen epäonnistui.'); await refreshMidiFiles(); }
    finally { setProjectBusy(false); }
  };
  const addQuickFile = async () => {
    setProjectBusy(true);
    try {
      setError('');
      const payload = await window.desktop?.pickQuickFile();
      if (!payload) return;
      if (payload.kind === 'project') parseProject(payload.contents);
      else { const data = Uint8Array.from(payload.data); parseMidiFile(data.buffer, payload.name); }
      await window.desktop?.pinFile(payload.path);
      await refreshMidiFiles();
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Pikavalinnan lisääminen epäonnistui.'); }
    finally { setProjectBusy(false); }
  };
  const removeQuickFile = async (filePath: string) => {
    try { await window.desktop?.removeQuickFile(filePath); await refreshMidiFiles(); }
    catch { setError('Pikavalinnan poistaminen epäonnistui.'); }
  };

  const loadDemo = async () => {
    if (!await prepareReplace()) return false;
    resetSession();
    const demo = createDemoSong();
    playback.pause();
    setSong(demo);
    setVoiceTrackId(demo.tracks[0].id);
    setBpm(demo.originalBpm);
    setTranspose(readSongTranspose(demo.name));
    setLoopStart(0);
    setLoopEnd(demo.totalBeats);
    setLoopEnabled(true);
    setCountInBars(0);
    setPlayheadBeat(0);
    setError('');
    setVocalSamples([]);
    setHiddenTrackIds([]);
    setScoreRevision((current) => current + 1);
  };

  const toggleMute = (trackId: string) => {
    markDirty();
    const track = song.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return;
    const muted = !track.isMuted;
    playback.setTrackMuted(trackId, muted);
    setSong((current) => ({
      ...current,
      tracks: current.tracks.map((track) =>
        track.id === trackId ? { ...track, isMuted: muted } : track,
      ),
    }));
  };

  const toggleTrackVisibility = (trackId: string) => {
    markDirty();
    setHiddenTrackIds((current) => current.includes(trackId)
      ? current.filter((id) => id !== trackId)
      : [...current, trackId]);
  };

  const togglePlay = async () => {
    if (calibrating || projectBusy) return;
    if (isPlaying || isStarting) { stopPractice(); return; }
    const attempt = ++startGeneration.current;
    setIsStarting(true);
    setError('');
    if (armedRef.current) {
      const stream = await microphone.start();
      if (attempt !== startGeneration.current) return;
      if (!stream) { setIsStarting(false); return; }
      inputStreamRef.current = stream;
    }
    const outsideLoop = loopEnabled && (playheadBeat < loopStart || playheadBeat >= loopEnd);
    const fromBeat = playheadBeat >= song.totalBeats || outsideLoop
      ? (loopEnabled ? loopStart : 0)
      : playheadBeat;
    if (clearOnPlay) setVocalSamples([]);
    lastObservedBeat.current = fromBeat;
    setPlayheadBeat(fromBeat);
    try {
      const started = await playback.play(fromBeat, countInBars * song.beatsPerMeasure, setCountInRemaining);
      if (!started || attempt !== startGeneration.current) return;
      const startedAt = playback.getBeat();
      beginTake(startedAt);
      setPlayheadBeat(startedAt);
      setIsPlaying(true);
    } catch {
      setError('Toistoa ei voitu aloittaa. Tarkista äänilaite.');
    } finally {
      if (attempt === startGeneration.current) { setIsStarting(false); setCountInRemaining(0); }
    }
  };

  const seek = useCallback((beat: number) => {
    startGeneration.current++;
    if (!playback.isStarted()) { playback.pause(); setIsStarting(false); setRestRemaining(0); setCountInRemaining(0); }
    streakRef.current = 0; setSuccessStreak(0); setTrainingStatus('');
    finishTake(playback.getBeat(), 'seek');
    lastObservedBeat.current = beat;
    playback.seek(beat);
    setPlayheadBeat(beat);
    if (playback.isStarted()) beginTake(beat);
  }, [beginTake, finishTake, playback]);

  const recordPitchSample = useCallback((pitch: DetectedPitch | null) => {
    if (!playback.isStarted()) return;
    const settings = recordingSettings.current;
    const capturedBeat = playback.getCaptureBeat(settings.inputLatencyMs);
    if (capturedBeat === null) return;
    const beat = Math.max(0, capturedBeat);
    const sample: VocalPitchSample = {
      beat,
      midi: pitch && pitch.confidence >= 0.65 ? pitch.midi + pitch.cents / 100 : null,
      capturedAt: performance.now(),
    };
    // A transport wrap is finalized by the display loop; do not append the new
    // iteration's samples to the tail of the previous recording in the meantime.
    if (beat >= lastRecordedBeat.current) {
      recorder.addSample(sample);
      lastRecordedBeat.current = beat;
    }
    setVocalSamples((current) => [...current.slice(-11_999), sample]);
  }, [playback, recorder]);

  const microphone = useMicrophone(recordPitchSample);
  const settings = useMemo<ProjectSettings>(() => ({ regions, repetition, voiceTrackId, bpm, transpose, transposeStep,
    vocalOctaveShift, vocalSemitoneShift, volume, loopStart, loopEnd, loopEnabled, snapToBeats, followPlayhead,
    clearOnPlay, hiddenTrackIds, metronomeEnabled, countInBars, inputLatencyMs, micSensitivity: microphone.sensitivity, feedback }),
    [regions, repetition, voiceTrackId, bpm, transpose, transposeStep, vocalOctaveShift, vocalSemitoneShift, volume,
      loopStart, loopEnd, loopEnabled, snapToBeats, followPlayhead, clearOnPlay, hiddenTrackIds, metronomeEnabled,
      countInBars, inputLatencyMs, microphone.sensitivity, feedback]);
  const scoreKey = useMemo(() => JSON.stringify(song), [song]);
  const changeKey = useMemo(() => projectChangeKey(scoreKey, settings, takes), [scoreKey, settings, takes]);
  const snapshot = useRef({ song, settings });
  useLayoutEffect(() => {
    snapshot.current = { song, settings };
    latestChangeKey.current = () => projectChangeKey(scoreKey, settings, takesRef.current);
  });
  useLayoutEffect(() => {
    if (cleanOnLoad.current) { cleanKey.current = changeKey; cleanOnLoad.current = false; }
    dirtyRef.current = changeKey !== cleanKey.current;
    setDirty(dirtyRef.current);
  }, [changeKey, scoreRevision]);
  useLayoutEffect(() => {
    cycleComplete.current = () => {
      const attempt = ++startGeneration.current;
      setIsPlaying(false);
      setIsStarting(true);
      setPlayheadBeat(loopEnd);
      void (async () => {
        try {
          const take = await finishTake(loopEnd, 'loop');
          if (attempt !== startGeneration.current) return;
          const complete = take && sameRange(take, { startBeat: loopStart, endBeat: loopEnd });
          const passed = !!complete && successfulTake(analyzeTake(take, voiceTrack, feedback));
          const next = nextTempo(repetition, bpm, streakRef.current, passed);
          streakRef.current = next.streak; setSuccessStreak(next.streak);
          if (repetition.adaptiveEnabled) setTrainingStatus(!take ? 'Nopeutus odottaa äänitettyä kokonaista ottoa.' : next.increased ? `Tempo nousi: ${next.bpm} BPM` : next.bpm >= repetition.maxBpm ? 'Tavoitenopeus saavutettu.' : `Onnistumissarja ${next.streak} / ${repetition.successesRequired}`);
          if (next.increased) { playback.setBpm(next.bpm); recordingSettings.current.bpm = next.bpm; setBpm(next.bpm); markDirty(); }
          if (clearOnPlay) setVocalSamples([]);
          const started = await playback.play(loopStart, repetition.countInEachLoop ? countInBars * song.beatsPerMeasure : 0, setCountInRemaining, repetition.restSeconds, setRestRemaining);
          if (!started || attempt !== startGeneration.current) return;
          beginTake(playback.getBeat());
          lastObservedBeat.current = playback.getBeat();
          setPlayheadBeat(playback.getBeat());
          setIsPlaying(true);
        } catch { setError('Seuraavan harjoituskierroksen käynnistys epäonnistui.'); }
        finally { if (attempt === startGeneration.current) { setIsStarting(false); setRestRemaining(0); setCountInRemaining(0); } }
      })();
    };
    cancelPendingMicrophone.current = () => { if (microphone.busy) microphone.stop(); };
  });
  useEffect(() => { inputStreamRef.current = microphone.stream; }, [microphone.stream]);

  const stopMicrophone = () => {
    finishTake(playback.getBeat(), 'stop');
    armedRef.current = false;
    setRecordArmed(false);
    microphone.stop();
  };

  const armRecording = (armed: boolean) => {
    armedRef.current = armed;
    setRecordArmed(armed);
    if (!armed) finishTake(playback.getBeat(), 'stop');
  };

  const startRecording = async () => {
    if (calibrating || projectBusy) return;
    armRecording(true);
    if (!isPlaying) { await togglePlay(); return; }
    const stream = await microphone.start();
    if (!stream || !playback.isStarted()) return;
    inputStreamRef.current = stream;
    beginTake(playback.getBeat());
  };

  const restart = () => seek(loopEnabled ? loopStart : 0);

  const changeVolume = (nextVolume: number) => {
    markDirty();
    if (nextVolume > 0) setVolumeBeforeMute(nextVolume);
    setVolume(nextVolume);
  };

  const toggleMasterMute = () => {
    markDirty();
    if (volume === 0) setVolume(volumeBeforeMute || 75);
    else {
      setVolumeBeforeMute(volume);
      setVolume(0);
    }
  };

  const changeClearOnPlay = (enabled: boolean) => {
    markDirty();
    setClearOnPlay(enabled);
    localStorage.setItem('capella-clear-on-play', String(enabled));
  };

  const changeFollowPlayhead = (enabled: boolean) => {
    markDirty();
    setFollowPlayhead(enabled);
    localStorage.setItem('capella-follow-playhead', String(enabled));
  };

  const changeTranspose = (value: number) => {
    if (isStarting) stopPractice();
    markDirty();
    const safeValue = Math.max(-36, Math.min(36, value));
    setTranspose(safeValue);
    saveSongTranspose(song.name, safeValue);
  };

  const changeVocalShift = (value: number) => {
    if (!Number.isFinite(value)) return;
    const safeValue = Math.max(-MAX_VOCAL_SHIFT, Math.min(MAX_VOCAL_SHIFT, Math.round(value)));
    if (safeValue === vocalShiftSemitones) return;
    if (isStarting) stopPractice();
    markDirty();
    setVocalShiftSemitones(safeValue);
  };

  const changeLoop = (start: number, end: number) => {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const range = normalizeLoop(start, end, song.totalBeats);
    recordEdit({ loopStart: range.start, loopEnd: range.end }, 'Loopin rajaus');
    if (isStarting) stopPractice();
    streakRef.current = 0; setSuccessStreak(0); setTrainingStatus('');
    markDirty();
    setLoopStart(range.start);
    setLoopEnd(range.end);
  };

  const selectLoop = (start: number, end: number, trackId?: string) => {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    if (isStarting) stopPractice();
    streakRef.current = 0; setSuccessStreak(0); setTrainingStatus('');
    markDirty();
    const range = normalizeLoop(start, end, song.totalBeats);
    recordEdit({ loopStart: range.start, loopEnd: range.end, loopEnabled: true, ...(trackId ? { voiceTrackId: trackId } : {}) }, 'Loopin rajaus');
    if (trackId) setVoiceTrackId(trackId);
    setLoopStart(range.start);
    setLoopEnd(range.end);
    setLoopEnabled(true);
    // Editing a loop keeps playback running at its current musical position.
    if (!isPlaying) seek(range.start);
  };

  const hasLoopSelection = loopEnabled || loopStart !== 0 || loopEnd !== song.totalBeats;
  const clearLoop = () => {
    if (calibrating || projectBusy || replacePrompt) return;
    recordEdit({ loopStart: 0, loopEnd: song.totalBeats, loopEnabled: false }, 'Valinnan tyhjennys');
    if (!hasLoopSelection) return;
    if (isStarting) stopPractice();
    setLoopStart(0);
    setLoopEnd(song.totalBeats);
    setLoopEnabled(false);
    streakRef.current = 0; setSuccessStreak(0); setTrainingStatus('');
    setHistoryMessage('Valinta tyhjennetty. Ctrl+Z palauttaa rajauksen.');
    markDirty();
  };

  const changeSnapToBeats = (enabled: boolean) => {
    markDirty();
    setSnapToBeats(enabled);
    localStorage.setItem('capella-snap-to-beats', String(enabled));
  };

  const toggleLoop = () => { recordEdit({ loopEnabled: !loopEnabled }, loopEnabled ? 'Looppaus pois' : 'Looppaus päälle'); if (isStarting) stopPractice(); setLoopEnabled((enabled) => !enabled); streakRef.current = 0; setSuccessStreak(0); markDirty(); };
  const changeVoiceTrack = (id: string) => { recordEdit({ voiceTrackId: id }, 'Lauluraidan vaihto'); if (isStarting) stopPractice(); setVoiceTrackId(id); setInspectedNote(null); markDirty(); };

  const saveProject = async (saveAs = false): Promise<boolean> => {
    if (saving.current) return false;
    saving.current = true;
    setProjectBusy(true);
    setError('');
    try {
      stopPractice();
      await recorder.flush();
      const current = snapshot.current;
      const savedTakes = takesRef.current;
      const savedKey = projectChangeKey(JSON.stringify(current.song), current.settings, savedTakes);
      const contents = serializeProject(current.song, current.settings, savedTakes);
      if (window.desktop) {
        const destination = await window.desktop.saveProject(contents, current.song.name, saveAs ? undefined : projectPath || undefined);
        if (!destination) return false;
        setProjectPath(destination);
        await recordAcceptedFile(destination);
      } else downloadFile(new Blob([contents], { type: 'application/json' }), `${current.song.name.replace(/[<>:"/\\|?*]/g, '_')}.pitchproject`);
      cleanKey.current = savedKey;
      dirtyRef.current = latestChangeKey.current() !== savedKey;
      setDirty(dirtyRef.current);
      setProjectStatus('Projekti tallennettu');
      return true;
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Projektin tallennus epäonnistui.'); return false; }
    finally { saving.current = false; setProjectBusy(false); }
  };
  useLayoutEffect(() => {
    saveAction.current = saveProject;
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      if (document.querySelector('dialog[open]')) { event.preventDefault(); return; }
      event.preventDefault(); if (!replaceAnswer.current) void saveAction.current(event.shiftKey);
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
  const answerReplace = (proceed: boolean) => {
    const answer = replaceAnswer.current; replaceAnswer.current = null; setReplacePrompt(false); answer?.(proceed);
  };

  const applyProject = async (contents: string) => {
    const project = parseProject(contents);
    if (!await prepareReplace()) return false;
    resetSession();
    const settings = project.settings;
    setSong(project.song);
    setVoiceTrackId(settings.voiceTrackId);
    setBpm(settings.bpm);
    setTranspose(settings.transpose);
    setTransposeStep(settings.transposeStep);
    setVocalShiftSemitones(vocalShiftInSemitones(settings));
    setVolume(settings.volume);
    setLoopStart(settings.loopStart);
    setLoopEnd(settings.loopEnd);
    setLoopEnabled(settings.loopEnabled);
    setSnapToBeats(settings.snapToBeats);
    setFollowPlayhead(settings.followPlayhead);
    setClearOnPlay(settings.clearOnPlay);
    setHiddenTrackIds(settings.hiddenTrackIds);
    setMetronomeEnabled(settings.metronomeEnabled);
    setCountInBars(settings.countInBars);
    setInputLatencyMs(settings.inputLatencyMs);
    setFeedback(settings.feedback);
    setRegions(settings.regions ?? []);
    setSelectedRegionId(settings.regions?.find(region => region.voiceTrackId === settings.voiceTrackId
      && sameRange(region, { startBeat: settings.loopStart, endBeat: settings.loopEnd }))?.id ?? null);
    setRepetition(settings.repetition ?? DEFAULT_REPETITION);
    microphone.changeSensitivity(settings.micSensitivity);
    takesRef.current = project.takes;
    takeSequence.current = Math.max(project.takes.length, ...project.takes.map((take) => Number(/^Otto (\d+)$/.exec(take.name)?.[1] ?? 0)));
    setTakes(project.takes);
    setSelectedTakeId(project.takes.at(-1)?.id ?? '');
    setVocalSamples([]);
    setPlayheadBeat(settings.loopStart);
    setZoom(1);
    setScoreRevision((revision) => revision + 1);
    setProjectStatus('Projekti avattu');
    return true;
  };

  const openProject = async (event?: ChangeEvent<HTMLInputElement>) => {
    setProjectBusy(true);
    setError('');
    try {
      const file = event?.target.files?.[0];
      if (file) {
        if (file.size > MAX_PROJECT_BYTES) throw new Error('Projektin enimmäiskoko on 100 Mt.');
        await applyProject(await file.text());
      } else {
        const payload = await window.desktop?.openProject();
        if (payload) await acceptPayload(payload);
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Projektin avaaminen epäonnistui.'); }
    finally { if (event) event.target.value = ''; setProjectBusy(false); }
  };

  const selectedTake = takes.find((take) => take.id === selectedTakeId);
  const comparisonTake = takes.find((take) => take.id === comparisonTakeId && take.id !== selectedTakeId && take.voiceTrackId === selectedTake?.voiceTrackId);
  const selectedFeedback = useMemo(() => selectedTake ? analyzeTake(selectedTake, song.tracks.find((track) => track.id === selectedTake.voiceTrackId), feedback) : undefined, [feedback, selectedTake, song.tracks]);
  const comparisonFeedback = useMemo(() => comparisonTake ? analyzeTake(comparisonTake, song.tracks.find((track) => track.id === comparisonTake.voiceTrackId), feedback) : undefined, [comparisonTake, feedback, song.tracks]);
  const inspectedTrack = song.tracks.find((track) => track.id === inspectedNote?.trackId);
  const inspectedTarget = inspectedTrack?.notes.find((note) => note.id === inspectedNote?.noteId);
  const inspectedTake = selectedTake?.voiceTrackId === inspectedTrack?.id ? selectedTake : undefined;
  const takeAudio = useTakeAudio(selectedTake?.audioDataUrl, !isPlaying && !isStarting
    && (viewPreferences.recordings || (viewPreferences.noteInspector && !!inspectedTake)));
  const feedbackHidden = feedback.mode === 'after' && (isPlaying || isStarting);
  const displaySamples = useMemo(() => {
    if (feedbackHidden) return [];
    if (!selectedTake || isPlaying) return vocalSamples;
    return takeDisplaySamples(selectedTake, transpose, vocalShiftSemitones);
  }, [feedbackHidden, isPlaying, selectedTake, transpose, vocalShiftSemitones, vocalSamples]);
  const comparisonSamples = useMemo(() => {
    if (!comparisonTake || feedbackHidden || isPlaying) return [];
    return takeDisplaySamples(comparisonTake, transpose, vocalShiftSemitones);
  }, [comparisonTake, feedbackHidden, isPlaying, transpose, vocalShiftSemitones]);

  const revealToolPanel = (feature: ViewFeature) => {
    const widget = FEATURE_WIDGETS[feature];
    if (widget) panelLayout.setVisible(widgetLayout.panelFor(widget), true);
  };
  const showTool = (feature: ViewFeature) => { setViewPreferences(current => ({ ...current, [feature]: true })); revealToolPanel(feature); setActiveSettingsOpen(false); };
  const locateNote = (trackId: string, noteId: string) => { panelLayout.setVisible(widgetLayout.panelFor('tracks'), true); setInspectedNote({ trackId, noteId, focus: false }); };
  const changeLyrics = (value: TrackLyrics, label: string) => {
    if (calibrating || projectBusy || replacePrompt) return false;
    const current = song.lyrics ?? [];
    const previous = current.find(item => item.trackId === value.trackId);
    if (JSON.stringify(previous) === JSON.stringify(value)) return;
    const lyrics = previous ? current.map(item => item.trackId === value.trackId ? value : item) : [...current, value];
    recordEdit({ lyrics }, label);
    setSong(current => ({ ...current, lyrics }));
    markDirty();
  };
  const applyAiLyrics = (values: TrackLyrics[], primaryTrackId: string) => {
    if (!aiEnabled || calibrating || projectBusy || replacePrompt || !song.tracks.some(track => track.id === primaryTrackId)
      || !values.length || values.some(value => !song.tracks.some(track => track.id === value.trackId))) return;
    const lyrics = mergeTrackLyrics(song.lyrics ?? [], values);
    recordEdit({ lyrics, voiceTrackId: primaryTrackId }, 'AI-sanoitusten tuonti');
    setSong(current => ({ ...current, lyrics })); setVoiceTrackId(primaryTrackId); setInspectedNote(null);
    setAiLyricsImport(null); setLyricsEditing(true); panelLayout.setVisible('right', true); markDirty();
    const placed = lyricPlacements(values.find(value => value.trackId === primaryTrackId), song.tracks.find(track => track.id === primaryTrackId));
    if (placed.length) {
      const start = Math.max(0, placed[0].startBeat - 1), end = Math.min(song.totalBeats, Math.max(placed[0].endBeat + 1, start + 16));
      setRegionRecall(previous => ({ start, end, revision: (previous?.revision ?? 0) + 1 })); seek(start);
    }
  };
  const inspectNote = (trackId: string, noteId: string) => { showTool('noteInspector'); panelLayout.setVisible(widgetLayout.panelFor('tracks'), true); setInspectedNote({ trackId, noteId, focus: true }); };
  const changeViewPreferences = (value: ViewPreferences) => {
    setViewPreferences(calibrating ? { ...value, calibration: true } : value);
    for (const [key, enabled] of Object.entries(value)) if (enabled && !viewPreferences[key as ViewFeature]) revealToolPanel(key as ViewFeature);
    if (viewPreferences.noteInspector && !value.noteInspector) setInspectedNote(null);
  };

  const removeTake = () => {
    if (!selectedTake || isPlaying) return;
    setRemovedTake(selectedTake);
    takesRef.current = takesRef.current.filter((take) => take.id !== selectedTake.id);
    setTakes(takesRef.current);
    setSelectedTakeId(takesRef.current.at(-1)?.id ?? '');
    setInspectedNote(null);
    markDirty();
  };

  const undoRemoveTake = () => {
    if (!removedTake || takesRef.current.length >= 100) return;
    takesRef.current = [...takesRef.current, removedTake].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    setTakes(takesRef.current);
    setSelectedTakeId(removedTake.id);
    setRemovedTake(null);
    markDirty();
  };

  const chooseRegion = useCallback((region: PracticeRegion, updatedRegions?: PracticeRegion[]) => {
    recordEdit({ loopStart: region.startBeat, loopEnd: region.endBeat, loopEnabled: true, voiceTrackId: region.voiceTrackId,
      ...(updatedRegions ? { regions: updatedRegions } : {}) }, updatedRegions ? 'Alueen muokkaus' : 'Alueen valinta');
    if (updatedRegions) setRegions(updatedRegions);
    setSelectedRegionId(region.id);
    stopPractice();
    setVoiceTrackId(region.voiceTrackId);
    setLoopPreview(null);
    setLoopStart(region.startBeat); setLoopEnd(region.endBeat); setLoopEnabled(true);
    playback.setLoop(true, region.startBeat, region.endBeat);
    playback.seek(region.startBeat); setPlayheadBeat(region.startBeat);
    setRegionRecall(previous => ({ start: region.startBeat, end: region.endBeat, revision: (previous?.revision ?? 0) + 1 }));
    setInspectedNote(null); markDirty();
  }, [markDirty, playback, recordEdit, stopPractice]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat || calibrating) return;
      if ((event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < 9 && regions[index]) { event.preventDefault(); chooseRegion(regions[index]); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [regions, chooseRegion, calibrating]);

  useLayoutEffect(() => {
    historyAction.current = direction => {
      if (calibrating || projectBusy || replacePrompt) return;
      if (loopPreview !== null) {
        setLoopPreview(null);
        setLoopEditRevision(value => value + 1);
        setHistoryMessage('Keskeneräinen rajaus peruttu.');
        return;
      }
      const edit = practiceHistory[direction]();
      if (!edit) return;
      const next = { ...editState.current, ...edit.patch };
      editState.current = next;
      const restoresLoop = edit.patch.loopStart !== undefined || edit.patch.loopEnd !== undefined
        || edit.patch.loopEnabled !== undefined || edit.patch.voiceTrackId !== undefined;
      if (restoresLoop) {
        stopPractice();
        setLoopStart(next.loopStart); setLoopEnd(next.loopEnd); setLoopEnabled(next.loopEnabled);
        setVoiceTrackId(next.voiceTrackId);
        playback.setLoop(next.loopEnabled, next.loopStart, next.loopEnd);
        playback.seek(next.loopStart); setPlayheadBeat(next.loopStart);
        setRegionRecall(previous => ({ start: next.loopStart, end: next.loopEnd, revision: (previous?.revision ?? 0) + 1 }));
        setInspectedNote(null);
      }
      if (edit.patch.regions) setRegions(next.regions);
      if (edit.patch.lyrics) setSong(current => {
        const restored = { ...current, lyrics: next.lyrics };
        if (!restored.lyrics?.length) delete restored.lyrics;
        return restored;
      });
      setLoopPreview(null);
      setLoopEditRevision(value => value + 1);
      setHistoryRevision(value => value + 1);
      setHistoryMessage(`${direction === 'undo' ? 'Kumottu' : 'Tehty uudelleen'}: ${edit.label}.`);
      renderHistory(value => value + 1);
      markDirty();
    };
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      const keyName = event.key.toLowerCase();
      if (keyName !== 'z' && keyName !== 'y') return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      // Typing keeps the browser's own text undo; a committed position field
      // and all non-text controls use the practice history.
      const editingText = target?.closest('textarea, [contenteditable="true"]')
        || (target instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color'].includes(target.type));
      if (editingText && target?.dataset.undoScope !== 'practice') return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      historyAction.current(keyName === 'y' || event.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const activeHiddenCount = [
    !viewPreferences.vocalShift && vocalShiftSemitones !== 0, !viewPreferences.transpose && transpose !== 0,
    !viewPreferences.recordings && (recordArmed || isRecording || pendingTakes > 0),
    !viewPreferences.repetition && (repetition.restSeconds > 0 || repetition.countInEachLoop || repetition.adaptiveEnabled),
    !viewPreferences.timing && (metronomeEnabled || countInBars > 0), !viewPreferences.feedback && feedback.mode === 'after',
    !viewPreferences.calibration && inputLatencyMs > 0, !viewPreferences.viewTools && (followPlayhead || clearOnPlay),
  ].filter(Boolean).length;

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="titlebar-start">
          <span className="window-title"><img className="window-brand-icon" src={brandSymbol} alt="" aria-hidden="true" draggable={false} />FeatherSing</span>
          <button type="button" className="header-save" disabled={projectBusy} title="Tallenna harjoitusprojekti (Ctrl+S). Toisto pysäytetään tarvittaessa." onClick={() => void saveProject()}><Save size={15} /> Tallenna projekti{dirty ? ' •' : ''}</button>
          <div className="history-actions" role="group" aria-label="Kumoa ja tee uudelleen">
            <button type="button" aria-label="Kumoa" title={practiceHistory.undoLabel ? `Kumoa: ${practiceHistory.undoLabel} (Ctrl+Z)` : 'Ei kumottavia muutoksia (Ctrl+Z)'} disabled={!practiceHistory.undoLabel || calibrating || projectBusy} onPointerDown={event => event.preventDefault()} onClick={() => historyAction.current('undo')}><Undo2 size={16} /></button>
            <button type="button" aria-label="Tee uudelleen" title={practiceHistory.redoLabel ? `Tee uudelleen: ${practiceHistory.redoLabel} (Ctrl+Shift+Z / Ctrl+Y)` : 'Ei uudelleen tehtäviä muutoksia'} disabled={!practiceHistory.redoLabel || calibrating || projectBusy} onPointerDown={event => event.preventDefault()} onClick={() => historyAction.current('redo')}><Redo2 size={16} /></button>
          </div>
          <span className="sr-only" role="status">{historyMessage}</span>
        </div>
        <div className="drag-region">
          <span className="title-divider" />
          <span className="document-title">{song.name}</span>
        </div>
        <div className="window-actions">
          <button type="button" aria-label="Ohje" title="Käyttöohje" onClick={() => setHelpOpen(true)}><CircleHelp size={16} /></button>
          <ViewMenu value={viewPreferences} onChange={changeViewPreferences} locked={calibrating ? { calibration: 'Mittaus käynnissä. Lopeta mittaus ennen piilottamista.' } : {}} />
        </div>
      </header>

      <WidgetWorkspace layout={widgetLayout.layout} onChange={widgetLayout.setLayout} visible={panelLayout.visible} onRevealPanel={panel => panelLayout.setVisible(panel, true)}>
      <div className="workspace" style={{ gridTemplateColumns: panelLayout.columns }}>
        <div className="left-panel" id="left-panel" hidden={!panelLayout.visible.left}>
        <TrackSidebar
          locatedNote={inspectedNote}
          songName={song.name}
          tracks={song.tracks}
          voiceTrackId={voiceTrackId}
          beatsPerMeasure={song.beatsPerMeasure}
          onOverlapFocus={(trackId, overlap) => {
            const note = overlap.notes.reduce((closest, note) => Math.abs(note.startBeat - overlap.startBeat) < Math.abs(closest.startBeat - overlap.startBeat) ? note : closest);
            setHiddenTrackIds(current => current.filter(id => id !== trackId));
            setInspectedNote({ trackId, noteId: note.id, focus: true, keepTrackScroll: true });
          }}
          libraryFiles={libraryFiles}
          recentFiles={recentFiles}
          onImport={importMidi}
          onNativeImport={openNativeMidi}
          onOpenKnownFile={openKnownMidi}
          onLoadDemo={loadDemo}
          onVoiceTrackChange={changeVoiceTrack}
          onSaveProject={() => void saveProject()}
          onSaveAsProject={() => void saveProject(true)}
          onAddQuickFile={addQuickFile}
          onRemoveQuickFile={removeQuickFile}
          projectPath={projectPath}
          onOpenProject={openProject}
          projectBusy={projectBusy}
          saveDisabled={false}
          projectStatus={dirty ? 'Harjoituksessa on tallentamattomia muutoksia' : projectStatus || (projectPath ? 'Projekti tallessa' : 'MIDI avattu · voit tallentaa harjoitusprojektin')}
          onToggleMute={toggleMute}
          hiddenTrackIds={hiddenTrackIds}
          onToggleVisibility={toggleTrackVisibility}
        />

        </div>
        <div className={`panel-edge left ${panelLayout.visible.left ? '' : 'is-collapsed'} ${panelLayout.resizing === 'left' ? 'is-resizing' : ''}`}>
          <div className="panel-splitter" {...panelLayout.splitter('left', !calibrating || widgetLayout.panelFor('calibration') !== 'left')} />
          {!panelLayout.visible.left && <button type="button" className="panel-restore" aria-label="Palauta vasen sivupaneeli" aria-controls="left-panel" title="Palauta vasen sivupaneeli" onClick={event => {
            event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="separator"]')?.focus({ preventScroll: true });
            panelLayout.setVisible('left', true);
          }}><ChevronRight size={17} /></button>}
        </div>
        <main className="main-stage">
          {error && (
            <div className="error-banner">
              <AlertTriangle size={16} />
              <span>{error}</span>
              <button type="button" onClick={() => setError('')}>Sulje</button>
            </div>
          )}
          {activeHiddenCount > 0 && <div className="active-settings-summary"><button type="button" onClick={() => setActiveSettingsOpen(true)} title="Näytä piilotettujen työkalujen käytössä olevat asetukset"><SlidersHorizontal size={13} /> Aktiiviset asetukset ({activeHiddenCount})</button></div>}
          <PianoRoll
            key={`roll-${scoreRevision}`}
            tracks={song.tracks}
            lyrics={song.lyrics?.find(lyrics => lyrics.trackId === voiceTrackId)}
            lyricsDisplay={lyricsDisplay} onLyricsDisplayChange={setLyricsDisplay}
            onLyricsChange={changeLyrics}
            lyricGroupEditing={lyricGroupEditing}
            lyricsEditing={lyricsEditing}
            selectedLyricId={selectedLyricId}
            onLyricSelect={setSelectedLyricId}
            onLyricsToggle={() => {
              setLyricsEditing(value => !value);
              if (!lyricsEditing) {
                panelLayout.setVisible('right', true);
                document.getElementById('right-panel')?.scrollTo({ top: 0 });
              }
            }}
            voiceTrackId={voiceTrackId}
            playheadBeat={playheadBeat}
            totalBeats={song.totalBeats}
            loopStart={loopStart}
            loopEnd={loopEnd}
            loopPreview={loopPreview}
            focusRange={regionRecall}
            loopRevision={loopEditRevision}
            loopEnabled={loopEnabled}
            snapToBeats={snapToBeats}
            transpose={transpose}
            beatsPerMeasure={song.beatsPerMeasure}
            zoom={zoom}
            vocalSamples={displaySamples}
            comparisonSamples={comparisonSamples}
            traceLabel={!isPlaying && selectedTake ? selectedTake.name : 'Oma ääni'}
            traceShiftSemitones={!isPlaying && selectedTake ? vocalShiftInSemitones(selectedTake) : vocalShiftSemitones}
            inspectedNote={inspectedNote}
            noteFeedback={feedbackHidden || isPlaying ? [] : selectedFeedback?.notes ?? []}
            feedbackTrackId={selectedTake?.voiceTrackId}
            onNoteInspect={inspectNote}
            onNoteLocate={locateNote}
            vocalShiftSemitones={vocalShiftSemitones}
            showViewTools={viewPreferences.viewTools}
            showNoteInspector={viewPreferences.noteInspector}
            clearOnPlay={clearOnPlay}
            followPlayhead={followPlayhead}
            hiddenTrackIds={hiddenTrackIds}
            onZoomChange={setZoom}
            onSeek={seek}
            onLoopSelection={selectLoop}
            hasLoopSelection={hasLoopSelection}
            onLoopClear={clearLoop}
            onLoopPreview={setLoopPreview}
            onClearVocalSamples={() => { setVocalSamples([]); setSelectedTakeId(''); setComparisonTakeId(''); }}
            onClearOnPlayChange={changeClearOnPlay}
            onFollowPlayheadChange={changeFollowPlayhead}
          />
          <TransportBar
            restRemaining={restRemaining}
            key={`transport-${scoreRevision}`}
            isPlaying={isPlaying || isStarting}
            countInRemaining={countInRemaining}
            playheadBeat={playheadBeat}
            totalBeats={song.totalBeats}
            beatsPerMeasure={song.beatsPerMeasure}
            bpm={bpm}
            originalBpm={song.originalBpm}
            volume={volume}
            loopEnabled={loopEnabled}
            onPlayToggle={togglePlay}
            onRestart={restart}
            onBpmChange={(value) => { setBpm(value); markDirty(); }}
            onVolumeChange={changeVolume}
            onMuteToggle={toggleMasterMute}
            onLoopToggle={toggleLoop}
          />
          {viewPreferences.recordings && <SessionPanel takes={takes} selected={selectedTake} comparison={comparisonTake} result={selectedFeedback} comparisonResult={comparisonFeedback}
            takeAudio={takeAudio}
            onRemove={removeTake} onUndoRemove={undoRemoveTake} canUndoRemove={removedTake !== null}
            recording={isRecording} armed={recordArmed} busy={isStarting || microphone.busy} playing={isPlaying || isStarting} feedbackHidden={feedbackHidden} pending={pendingTakes}
            onRecord={startRecording} onStop={stopPractice} onArmedChange={armRecording} onSelect={(id) => { setSelectedTakeId(id); setInspectedNote(null); }} onCompare={setComparisonTakeId} onInspectNote={inspectNote} />}
        </main>

        <div className={`panel-edge right ${panelLayout.visible.right ? '' : 'is-collapsed'} ${panelLayout.resizing === 'right' ? 'is-resizing' : ''}`}>
          <div className="panel-splitter" {...panelLayout.splitter('right', !calibrating || widgetLayout.panelFor('calibration') !== 'right')} />
          {!panelLayout.visible.right && <button type="button" className="panel-restore" aria-label="Palauta oikea sivupaneeli" aria-controls="right-panel" title="Palauta oikea sivupaneeli" onClick={event => {
            event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="separator"]')?.focus({ preventScroll: true });
            panelLayout.setVisible('right', true);
          }}><ChevronLeft size={17} /></button>}
        </div>
        <div className="practice-column" id="right-panel" hidden={!panelLayout.visible.right} data-widget-scroll>
        {lyricsEditing && voiceTrack && <LyricsEditor key={`${scoreRevision}-${voiceTrackId}`} track={voiceTrack}
          groupEditing={lyricGroupEditing}
          onAiImport={aiEnabled ? (text, excerpt) => { if (calibrating || projectBusy || replacePrompt) return; stopPractice(); setAiLyricsImport({ text, excerpt }); } : undefined}
          lyrics={song.lyrics?.find(lyrics => lyrics.trackId === voiceTrackId)} selectedId={selectedLyricId}
          onSelect={setSelectedLyricId} onChange={changeLyrics} onClose={() => setLyricsEditing(false)}
          onFocus={(start, end) => {
            const range = { start, end: Math.min(song.totalBeats, end) };
            setRegionRecall(previous => ({ ...range, revision: (previous?.revision ?? 0) + 1 }));
            seek(start);
          }} />}
        <PracticePanel
          noteInspectorTools={viewPreferences.noteInspector && inspectedTarget && inspectedTrack && !feedbackHidden && <NoteInspector key={`${inspectedTrack.id}-${inspectedTarget.id}`} note={inspectedTarget} midi={Math.max(0, Math.min(127, inspectedTarget.midi + (inspectedTake?.transpose ?? transpose)))} trackName={inspectedTrack.name}
          take={inspectedTake} result={inspectedTake ? selectedFeedback?.notes.find((note) => note.noteId === inspectedTarget.id) : undefined} playing={isPlaying || isStarting}
          takeAudio={inspectedTake ? takeAudio : undefined}
          onClose={() => setInspectedNote(null)} onAudition={() => { void playback.auditionNote(Math.max(0, Math.min(127, inspectedTarget.midi + (inspectedTake?.transpose ?? transpose)))); }}
          onLoop={() => selectLoop(Math.max(0, inspectedTarget.startBeat - 0.5), Math.min(song.totalBeats, inspectedTarget.startBeat + inspectedTarget.durationBeats + 0.5))} />}
          features={viewPreferences}
          trainingTools={(viewPreferences.namedRegions || viewPreferences.repetition || viewPreferences.suggestions || viewPreferences.progress) &&
            <TrainingPanel key={`training-${scoreRevision}`} historyRevision={historyRevision} sections={viewPreferences} regions={regions} voiceTrackId={voiceTrackId} startBeat={loopStart} endBeat={loopEnd} totalBeats={song.totalBeats}
              selectedRegionId={selectedRegionId} onRegionSelectionChange={setSelectedRegionId} tracks={song.tracks}
              onUpdateRegion={region => chooseRegion(region, regions.map(item => item.id === region.id ? region : item))}
              onRegionsChange={(value, label) => { recordEdit({ regions: value }, label); setRegions(value); markDirty(); }} onChoose={chooseRegion}
              repetition={repetition} onRepetitionChange={value => { if (isStarting) stopPractice(); setRepetition(value); streakRef.current = 0; setSuccessStreak(0); setTrainingStatus(''); markDirty(); }} streak={successStreak} status={trainingStatus}
              takes={takes} track={voiceTrack} selectedTake={selectedTake} result={selectedFeedback} feedback={feedback} hidden={feedbackHidden} transpose={transpose} vocalShift={vocalShiftSemitones}
              onSelectTake={id => { showTool('recordings'); setSelectedTakeId(id); setInspectedNote(null); }} onSuggest={(start, end, trackId) => selectLoop(start, end, trackId)} playing={isPlaying || isStarting} />}
          calibrationTools={<CalibrationPanel key={`calibration-${scoreRevision}`} value={inputLatencyMs} onPrepare={() => { stopPractice(); microphone.stop(); }} onBusyChange={setCalibrating} onApply={value => { setInputLatencyMs(value); markDirty(); }} />}
          scoreRevision={scoreRevision}
          loopRevision={loopEditRevision}
          loopPreviewing={loopPreview !== null}
          microphone={{ ...microphone, busy: microphone.busy || calibrating, stop: stopMicrophone, changeSensitivity: (value) => { microphone.changeSensitivity(value); markDirty(); } }}
          feedback={feedback} feedbackHidden={feedbackHidden} metronomeEnabled={metronomeEnabled} countInBars={countInBars} inputLatencyMs={inputLatencyMs}
          onFeedbackChange={(value) => { setFeedback(value); markDirty(); }} onMetronomeChange={(value) => { setMetronomeEnabled(value); markDirty(); }}
          onCountInChange={(value) => { setCountInBars(value); markDirty(); }} onInputLatencyChange={(value) => { setInputLatencyMs(value); markDirty(); }}
          targetMidi={targetNote?.midi}
          playheadBeat={playheadBeat}
          transpose={transpose}
          transposeStep={transposeStep}
          vocalShiftSemitones={vocalShiftSemitones}
          loopStart={loopPreview?.start ?? loopStart}
          loopEnd={loopPreview?.end ?? loopEnd}
          totalBeats={song.totalBeats}
          beatsPerMeasure={song.beatsPerMeasure}
          bpm={bpm}
          loopEnabled={loopEnabled}
          snapToBeats={snapToBeats}
          onLoopToggle={toggleLoop}
          onSnapToBeatsChange={changeSnapToBeats}
          onTransposeChange={changeTranspose}
          onTransposeStepChange={(value) => { setTransposeStep(value); markDirty(); }}
          onVocalShiftChange={changeVocalShift}
          onLoopChange={changeLoop}
          hasLoopSelection={hasLoopSelection}
          onLoopClear={clearLoop}
          onLoopPreview={setLoopPreview}
        />
        </div>
      </div>
      </WidgetWorkspace>
      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
      {aiEnabled && aiLyricsImport && <Suspense fallback={<Dialog title="Avataan sanoitusten AI-tuontia" onClose={() => setAiLyricsImport(null)}><p role="status">Ladataan työkalua…</p></Dialog>}>
        <AiLyricsDialog key={scoreRevision} song={song} initialText={aiLyricsImport.text} excerpt={aiLyricsImport.excerpt}
          initialTrackId={voiceTrackId} bpm={bpm} onApply={applyAiLyrics} onClose={() => setAiLyricsImport(null)}
          lyricsDisplay={lyricsDisplay} onLyricsDisplayChange={setLyricsDisplay} />
      </Suspense>}
      {activeSettingsOpen && <Dialog title="Piilotettujen työkalujen aktiiviset asetukset" onClose={() => setActiveSettingsOpen(false)}>
        <p>Nämä asetukset ovat käytössä, vaikka niiden säätimet on piilotettu. Valitse asetus tuodaksesi säätimet näkyviin.</p>
        <div className="active-settings-list">
            {!viewPreferences.vocalShift && vocalShiftSemitones !== 0 && <button type="button" onClick={() => showTool('vocalShift')}>Lauluviiva {vocalShiftSemitones > 0 ? '+' : ''}{vocalShiftSemitones} puolisäv.</button>}
            {!viewPreferences.transpose && transpose !== 0 && <button type="button" onClick={() => showTool('transpose')}>Sävellaji {transpose > 0 ? '+' : ''}{transpose} puolisäv.</button>}
            {!viewPreferences.recordings && (recordArmed || isRecording || pendingTakes > 0) && <button type="button" onClick={() => showTool('recordings')}>{isRecording ? '● Äänitys käynnissä' : pendingTakes ? 'Ottoa viimeistellään' : 'Tallennus toistolla'}</button>}
            {!viewPreferences.repetition && (repetition.restSeconds > 0 || repetition.countInEachLoop || repetition.adaptiveEnabled) && <button type="button" onClick={() => showTool('repetition')}>Kierrosharjoittelu käytössä</button>}
            {!viewPreferences.timing && (metronomeEnabled || countInBars > 0) && <button type="button" onClick={() => showTool('timing')}>{metronomeEnabled ? 'Metronomi käytössä' : `Alkulaskenta ${countInBars} ${countInBars === 1 ? 'tahti' : 'tahtia'}`}</button>}
            {!viewPreferences.feedback && feedback.mode === 'after' && <button type="button" onClick={() => showTool('feedback')}>Palaute toiston jälkeen</button>}
            {!viewPreferences.calibration && inputLatencyMs > 0 && <button type="button" onClick={() => showTool('calibration')}>Viivekorjaus {inputLatencyMs} ms</button>}
            {!viewPreferences.viewTools && (followPlayhead || clearOnPlay) && <button type="button" onClick={() => showTool('viewTools')}>{followPlayhead ? 'Näkymän seuranta' : 'Viivan automaattityhjennys'}</button>}
        </div>
        {activeHiddenCount === 0 && <p>Piilotetuissa työkaluissa ei ole aktiivisia asetuksia.</p>}
      </Dialog>}
      {replacePrompt && <Dialog title="Tallennetaanko harjoitus ennen vaihtamista?" onClose={() => answerReplace(false)}>
        <p>Kappaleen harjoitusasetuksiin tai ottoihin on tehty muutoksia. Tallenna ne projektiksi, jos haluat jatkaa myöhemmin samasta tilanteesta.</p>
        <div className="dialog-actions">
          <button type="button" onClick={() => answerReplace(false)}>Peruuta</button>
          <button type="button" onClick={() => answerReplace(true)}>Vaihda tallentamatta</button>
          <button type="button" className="primary" onClick={async () => { if (await saveProject()) answerReplace(cleanKey.current === latestChangeKey.current()); }}>Tallenna ja vaihda</button>
        </div>
      </Dialog>}
    </div>
  );
}

export default App;
