import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import { AI_LANGUAGES, AI_LIMITS, AI_MODELS, validateAiResult, type AiAnalysis, type AiAlignment, type AiAnchor, type AiLanguage, type AiMusicRequest, type AiReply, type AiRequest, type AiStatus, type AiSyllabification, type AiSyllableRepair } from '../../shared/lyricAi.mjs';
import { createAiPreviewTrack, makeAiRequest, materializeAlignment, splitAlignmentByTrack, validatePreviewAnchors } from '../aiLyrics';
import { aiTextTokens, makeSyllabifyRequest, materializeSyllabification, sameLyricRows } from '../syllabification';
import type { SongData, TrackLyrics } from '../types';
import { Dialog } from './Dialog';
import { AiLyricsPreview } from './AiLyricsPreview';
import { useLyricAudition } from '../useLyricAudition';
import type { LyricsDisplayPreferences } from '../lyricsDisplay';
import { TrackOverlapWarning } from './TrackOverlapWarning';
import { TrackOverlapInspector } from './TrackOverlapInspector';
import { collectOverlapIssues, overlapReviewId } from '../overlapReview';

interface Props { song: SongData; initialText: string; initialTrackId: string; excerpt: boolean; bpm: number; onApply: (lyrics: TrackLyrics[], primaryTrackId: string) => void; onClose: () => void;
  lyricsDisplay: LyricsDisplayPreferences; onLyricsDisplayChange: (value: LyricsDisplayPreferences) => void }
type Preview = { lyrics: TrackLyrics; uncertainIds: string[]; request: AiMusicRequest; reply: AiReply };
type SyllableDraft = { source: string; previousMode: AiMusicRequest['syllableMode']; result: AiSyllabification; uncertainWords: string[]; repairs?: AiSyllableRepair[] };
type DebugAttempt = { id: string; phase: AiRequest['phase']; startedAt: string; finishedAt?: string; status: string; stage: string;
  draft: Record<string, unknown>; request?: AiRequest; reply?: AiReply; error?: string };
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'AI-toiminto epäonnistui.').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function SyllableRepairNotice({ repairs, tokens, alignment = true }: { repairs?: AiSyllableRepair[]; tokens: { text: string; line: number }[]; alignment?: boolean }) {
  if (!repairs?.length) return null;
  const unplaced = repairs.reduce((sum, item) => sum + item.unplacedParts, 0);
  return <div className="ai-syllable-repairs" role="status" aria-label="Palautetut tavurajat">
    <strong>Vahvistettu tavujakosi säilytettiin</strong>
    <p>AI jakoi {repairs.length === 1 ? 'yhden sanan' : `${repairs.length} sanaa`} eri tavalla. Sovellus palautti tekstisi tavurajat. Tarkista nämä sanat {alignment ? 'esikatselusta' : 'tekstikentästä'}:</p>
    <ul>{repairs.map(item => <li key={item.token}><strong>{tokens[item.token].text}</strong> · tekstirivi {tokens[item.token].line + 1}
      {item.unplacedParts > 0 && ` · ${item.unplacedParts} tavun ajoitus epäselvä AI-ehdotuksessa`}</li>)}</ul>
    {unplaced > 0 && <p><strong>AI-ehdotuksessa {unplaced} tavua jäi kohdistamatta.</strong> Niiden ajoitusta ei voitu palauttaa varmasti. Valitse katkoviivalla merkitty tavu ja klikkaa sen nuottia. Muut kohdistukset säilyivät.</p>}
  </div>;
}

export function AiLyricsDialog({ song, initialText, initialTrackId, excerpt, bpm, onApply, onClose, lyricsDisplay, onLyricsDisplayChange }: Props) {
  const [text, setText] = useState(initialText);
  const [scope, setScope] = useState<AiMusicRequest['scope']>(excerpt ? 'excerpt' : 'song');
  const [language, setLanguage] = useState<AiLanguage>('auto');
  const [syllableMode, setSyllableMode] = useState<AiMusicRequest['syllableMode']>('auto');
  const [syllableDraft, setSyllableDraft] = useState<SyllableDraft | null>(null);
  const [instructions, setInstructions] = useState('');
  const [trackIds, setTrackIds] = useState([initialTrackId]);
  const trackId = trackIds[0] ?? initialTrackId;
  const [model, setModel] = useState(AI_MODELS[0]);
  const [anchors, setAnchors] = useState<AiAnchor[]>([]);
  const [analysis, setAnalysis] = useState<AiAnalysis | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [settings, setSettings] = useState(true);
  const [inspection, setInspection] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState<Set<string>>(() => new Set());
  const content = useRef<HTMLDivElement>(null);
  const returnPosition = useRef<{ top: number; focus: HTMLElement | null } | null>(null);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState<AiRequest['phase'] | 'key' | null>(null);
  const [error, setError] = useState('');
  const [copyingDebug, setCopyingDebug] = useState(false);
  const [debugMessage, setDebugMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const lastAttempt = useRef<DebugAttempt | null>(null);
  const [usage, setUsage] = useState({ inputTokens: 0, outputTokens: 0, calls: 0 });
  const requestId = useRef<string | null>(null);
  const previewHeading = useRef<HTMLParagraphElement>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const alive = useRef(true);
  const [previewHistory, setPreviewHistory] = useState<{ past: TrackLyrics[]; future: TrackLyrics[] }>({ past: [], future: [] });
  const audition = useLyricAudition(bpm);
  const currentTrack = song.tracks.find(track => track.id === trackId)!;
  const selectedTracks = song.tracks.filter(track => trackIds.includes(track.id));
  const selectedNoteCount = selectedTracks.reduce((count, track) => count + track.notes.length, 0);
  const issues = useMemo(() => collectOverlapIssues(song.tracks.filter(track => trackIds.includes(track.id))), [song.tracks, trackIds]);
  const inspectedIssue = issues.find(issue => issue.id === inspection);
  const previewRequest = preview?.request;
  const previewTrack = useMemo(() => previewRequest ? createAiPreviewTrack(song, previewRequest) : undefined, [song, previewRequest]);
  const noteSources = useMemo(() => new Map(previewRequest?.notes.map(note => [note.id, song.tracks.find(track => track.id === (note.trackId ?? previewRequest.trackId))!])), [song.tracks, previewRequest]);
  const tokens = useMemo(() => aiTextTokens(text), [text]);
  const lines = [...new Set(tokens.map(token => token.line))].map(line => ({ line, text: tokens.filter(token => token.line === line).map(token => token.text).join(' ') }));
  const supported = !!window.desktop?.runLyricAi;
  const debugDraft = () => ({
    lyricsText: text, instructions, model, language, syllableMode, scope, trackIds: [...trackIds], anchors: structuredClone(anchors),
    song: { name: song.name, ppq: song.ppq, originalBpm: song.originalBpm, playbackBpm: bpm, totalBeats: song.totalBeats, beatsPerMeasure: song.beatsPerMeasure,
      tracks: song.tracks.map(track => ({ id: track.id, name: track.name, instrument: track.instrument, channel: track.channel, noteCount: track.notes.length })) },
    overlaps: { count: issues.length, locations: issues.slice(0, 100).map(issue => ({ trackId: issue.track.id, startBeat: issue.overlap.startBeat,
      endBeat: issue.overlap.endBeat, noteIds: issue.overlap.notes.map(note => note.id) })), truncated: issues.length > 100 },
  });
  const copyDebug = async () => {
    if (!window.desktop?.copyLyricAiDebug || copyingDebug) return;
    setCopyingDebug(true); setDebugMessage(null);
    try {
      await window.desktop.copyLyricAiDebug({ lastAttempt: lastAttempt.current, currentDraft: debugDraft(), currentError: error,
        connectionSource: status?.source, analysis, preview: preview ? { request: preview.request, lyrics: preview.lyrics, uncertainIds: preview.uncertainIds } : null,
        previewHistory: { undo: previewHistory.past.length, redo: previewHistory.future.length }, usage });
      if (alive.current) setDebugMessage({ text: 'Kopioitu – liitä viestiin Ctrl+V.', failed: false });
    } catch {
      if (alive.current) setDebugMessage({ text: 'Kopiointi epäonnistui. Yritä uudelleen.', failed: true });
    } finally { if (alive.current) setCopyingDebug(false); }
  };
  const inspect = (id: string) => {
    if (!inspection) returnPosition.current = { top: content.current?.closest('.dialog-content')?.scrollTop ?? 0, focus: document.activeElement instanceof HTMLElement ? document.activeElement : null };
    audition.pause(); setInspection(id);
  };
  const returnFromInspection = () => { audition.pause(); setInspection(null); };
  useLayoutEffect(() => {
    const viewport = content.current?.closest('.dialog-content');
    if (!viewport) return;
    if (inspection) viewport.scrollTop = 0;
    else if (returnPosition.current) {
      viewport.scrollTop = returnPosition.current.top;
      returnPosition.current.focus?.focus({ preventScroll: true }); returnPosition.current = null;
    }
  }, [inspection]);
  useEffect(() => {
    alive.current = true;
    window.desktop?.lyricAiStatus?.().then(value => { if (alive.current) setStatus(value); }).catch(error => { if (alive.current) setError(errorText(error)); });
    return () => { alive.current = false; if (requestId.current) void window.desktop?.cancelLyricAi?.(requestId.current).catch(() => {}); requestId.current = null; };
  }, []);
  useEffect(() => { if (previewRequest) previewHeading.current?.scrollIntoView({ block: 'start' }); }, [previewRequest]);
  useEffect(() => {
    if (!syllableDraft) return;
    textInput.current?.closest('label')?.scrollIntoView({ block: 'start' });
    textInput.current?.focus({ preventScroll: true });
  }, [syllableDraft]);
  useEffect(() => { if (error) errorMessage.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
  const invalidate = (clearAnalysis = false) => { setPreview(null); setError(''); if (clearAnalysis) setAnalysis(null); audition.stop(); };
  const toggleTrack = (id: string) => { setTrackIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]); invalidate(); };
  const editText = (next: string) => {
    const sameRows = sameLyricRows(text, next);
    setText(next); if (!sameRows) setAnchors([]); invalidate(!sameRows);
  };
  const cancel = () => {
    const id = requestId.current; requestId.current = null; setBusy(null);
    if (lastAttempt.current?.id === id) Object.assign(lastAttempt.current, { status: 'cancelled', finishedAt: new Date().toISOString() });
    if (id) void window.desktop?.cancelLyricAi?.(id).catch(() => {});
  };
  const run = async (phase: AiRequest['phase']) => {
    if (!window.desktop?.runLyricAi || busy) return;
    setError(''); setDebugMessage(null); audition.stop();
    const id = crypto.randomUUID();
    const attempt: DebugAttempt = { id, phase, startedAt: new Date().toISOString(), status: 'running', stage: 'prepare-request', draft: debugDraft() };
    lastAttempt.current = attempt;
    let request: AiRequest;
    try { request = phase === 'syllabify' ? makeSyllabifyRequest(text, { model, language, instructions })
      : makeAiRequest(song, text, { phase, model, scope, instructions, trackId, trackIds, anchors, language, syllableMode }); }
    catch (error) {
      Object.assign(attempt, { status: 'failed', error: errorText(error), finishedAt: new Date().toISOString() });
      setError(errorText(error)); return;
    }
    attempt.request = structuredClone(request); attempt.stage = 'desktop-request'; requestId.current = id; setBusy(phase);
    try {
      const reply = await window.desktop.runLyricAi(id, request);
      if (!alive.current || requestId.current !== id) return;
      attempt.reply = structuredClone(reply); attempt.stage = 'preview-validation';
      validateAiResult(reply.result, request);
      attempt.stage = 'preview-materialization';
      setUsage(previous => ({ inputTokens: previous.inputTokens + reply.usage.inputTokens, outputTokens: previous.outputTokens + reply.usage.outputTokens, calls: previous.calls + 1 }));
      if (request.phase === 'syllabify') {
        const result = reply.result as AiSyllabification;
        const nextText = materializeSyllabification(text, result, request);
        setSyllableDraft({ source: text, previousMode: syllableMode, result, repairs: reply.syllableRepairs,
          uncertainWords: result.words.filter(word => word.uncertain).map(word => request.tokens[word.token].text) });
        setText(nextText); setSyllableMode('as-written'); setPreview(null);
      } else if (request.phase === 'analyze') {
        const result = reply.result as AiAnalysis;
        setAnalysis(result); setPreview(null);
      } else {
        setPreview({ ...materializeAlignment(reply.result as AiAlignment, request), request, reply });
        setPreviewHistory({ past: [], future: [] }); setSettings(false);
      }
      attempt.status = 'succeeded'; attempt.stage = 'complete';
    } catch (error) {
      if (alive.current && requestId.current === id) { attempt.status = 'failed'; attempt.error = errorText(error); setError(errorText(error)); }
    }
    finally { attempt.finishedAt = new Date().toISOString(); if (alive.current && requestId.current === id) { requestId.current = null; setBusy(null); } }
  };
  const changePreview = (lyrics: TrackLyrics) => {
    if (!preview) return false;
    try {
      validatePreviewAnchors(lyrics, preview.request);
      if (JSON.stringify(lyrics) === JSON.stringify(preview.lyrics)) return true;
      setPreviewHistory({ past: [...previewHistory.past.slice(-49), preview.lyrics], future: [] });
      setPreview({ ...preview, lyrics }); setError(''); return true;
    } catch (error) { setError(errorText(error)); return false; }
  };
  const undoPreview = (redo = false) => {
    if (!preview) return;
    const { past, future } = previewHistory;
    const lyrics = (redo ? future : past).at(-1);
    if (!lyrics) return;
    setPreviewHistory(redo
      ? { past: [...past, preview.lyrics], future: future.slice(0, -1) }
      : { past: past.slice(0, -1), future: [...future, preview.lyrics] });
    setPreview({ ...preview, lyrics });
    setError('');
  };
  const setKey = async () => {
    if (!window.desktop?.setLyricAiKey) return;
    setBusy('key'); setError('');
    try { const status = await window.desktop.setLyricAiKey(apiKey); if (alive.current) { setStatus(status); setApiKey(''); } }
    catch (error) { if (alive.current) setError(errorText(error)); }
    finally { if (alive.current) setBusy(null); }
  };
  return <Dialog title="AI-avusteinen sanoitusten tuonti" onClose={onClose} closeOnBackdrop={false} actions={<div className="ai-debug-actions">
    <button type="button" className="ai-debug-copy" disabled={!window.desktop?.copyLyricAiDebug || copyingDebug} onClick={() => void copyDebug()}
      title="Kopioi sanoitukset, lisäohjeet, kappaleen ja raitojen tiedot, lähetetty pyyntö, AI-vastaus sekä virhe. API-avainta ei kopioida eikä pakettia lähetetä automaattisesti.">
      <Copy size={15} /> {copyingDebug ? 'Kopioidaan…' : 'Kopioi debug-tiedot'}
    </button>
    {debugMessage && <small className={debugMessage.failed ? 'debug-copy-error' : ''} role={debugMessage.failed ? 'alert' : 'status'}>{debugMessage.text}</small>}
  </div>}>
    <div ref={content} className="ai-lyrics" onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase()) && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault(); event.stopPropagation(); undoPreview(event.shiftKey || event.key.toLowerCase() === 'y');
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); }
    }}>
      {inspectedIssue && <TrackOverlapInspector song={song} bpm={bpm} issues={issues} issue={inspectedIssue} reviewed={reviewed}
        onSelect={setInspection} onReviewed={(id, value) => setReviewed(previous => { const next = new Set(previous); if (value) next.add(id); else next.delete(id); return next; })}
        onBack={returnFromInspection} hasPreview={!!preview} audition={audition} />}
      <div hidden={!!inspectedIssue}>
      <p className="ai-intro"><Sparkles size={16} /> Kokeellinen kohdistus · {song.name}</p>
      <p>AI-painikkeet lähettävät OpenAI:lle tekstin ja lisäohjeet; raitaehdotus ja kohdistus myös MIDI-nuottitiedot. Tarkista ehdotus: pelkkä MIDI ei kerro sanojen ajoitusta varmasti. API-käyttö veloitetaan käytössä olevalta OpenAI-tililtä.</p>
      {!supported && <p className="lyrics-error" role="alert">AI-yhteys on käytettävissä FeatherSingin työpöytäversiossa.</p>}
      <details className="ai-connection" open={status?.configured === false || undefined}><summary>OpenAI-yhteys · {status?.configured ? 'avain käytettävissä' : 'lisää API-avain'}</summary>
        <p>{status?.source === 'environment' ? 'Ympäristön OPENAI_API_KEY on käytössä.' : status?.source === 'session' ? 'Istunnon API-avain on käytössä.' : 'Lisää oma OpenAI API-avain.'} Avain säilyy vain taustaprosessin muistissa. Sitä ei tallenneta projektiin tai sovelluksen tiedostoihin.</p>
        <label>API-avain<input type="password" value={apiKey} autoComplete="off" spellCheck={false} maxLength={4096} placeholder="sk-…" disabled={!supported || !!busy} onChange={event => setApiKey(event.target.value)} /></label>
        <button type="button" disabled={!supported || !!busy || !apiKey.trim()} onClick={() => void setKey()}>Käytä tässä istunnossa</button>
        {status?.source === 'session' && <button type="button" disabled={!!busy} onClick={() => { void window.desktop?.setLyricAiKey?.('').then(setStatus).catch(error => setError(errorText(error))); }}>Poista istuntoavain</button>}
        <label>Malli<select value={model} disabled={!!busy} onChange={event => { setModel(event.target.value); invalidate(); }}>{AI_MODELS.map(model => <option key={model}>{model}</option>)}</select></label>
      </details>
      {preview && <button type="button" aria-expanded={settings} onClick={() => setSettings(value => !value)}>{settings ? 'Piilota tuonnin asetukset' : 'Muuta tekstiä, lisäohjeita tai lukituksia'}</button>}
      {settings && <fieldset disabled={!!busy} className="ai-form">
        <label>Sanoitusteksti<textarea ref={textInput} value={text} maxLength={AI_LIMITS.text} placeholder={'Liitä tavalliset sanat tähän — tavutusta ei tarvita valmiiksi.\nRivinvaihto erottaa säkeet, tyhjä rivi säkeistöt.'} onChange={event => editText(event.target.value)} /></label>
        <div className="ai-row"><label className="lyrics-file-button">Tuo TXT<input type="file" accept=".txt,text/plain" aria-label="Tuo TXT AI-kohdistukseen" onChange={async event => {
          const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
          try {
            if (file.size > AI_LIMITS.text * 4) throw new Error('Tekstitiedosto on liian suuri AI-prototyypille.');
            const value = await file.text(); if (!alive.current) return;
            if (value.length > AI_LIMITS.text) throw new Error('AI-prototyypin tekstiraja on 20 000 merkkiä.');
            makeSyllabifyRequest(value, { model, language, instructions: '' });
            setText(value); setScope('song'); setAnchors([]); setSyllableDraft(null); setSyllableMode('auto'); invalidate(true);
          } catch (error) { setError(errorText(error)); }
        }} /></label><span>{tokens.length}/{AI_LIMITS.tokens} sanaa</span>
          <label>Tekstin laajuus<select value={scope} onChange={event => { setScope(event.target.value as AiMusicRequest['scope']); invalidate(true); }}><option value="song">Koko kappale</option><option value="excerpt">Ote kappaleesta</option></select></label>
        </div>
        <section className="ai-syllables" aria-label="Sanoituksen tavutus">
          <strong>Tavutus</strong>
          <p>Tavallinen kopioitu teksti riittää. Tavuta teksti, jos haluat tarkistaa tavut ennen kohdistamista. Voit muokata tavurajoja tekstikentän yhdysmerkeillä, esimerkiksi au-rin-ko.</p>
          <div className="ai-row"><label>Sanoituksen kieli<select value={language} onChange={event => { setLanguage(event.target.value as AiLanguage); invalidate(); }}>{Object.entries(AI_LANGUAGES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <button type="button" disabled={!status?.configured || !tokens.length} onClick={() => void run('syllabify')}><Sparkles size={14} /> {busy === 'syllabify' ? 'Tavutetaan…' : 'Tavuta teksti'}</button>
            {syllableDraft && <button type="button" title="Palauttaa tavutusta edeltäneen tekstin, myös jos olet muokannut sitä tavutuksen jälkeen." onClick={() => {
              editText(syllableDraft.source); setSyllableMode(syllableDraft.previousMode); setSyllableDraft(null);
            }}>Kumoa tavutus</button>}
          </div>
          <label className="ai-syllable-option"><input type="checkbox" checked={syllableMode === 'auto'} onChange={event => { setSyllableMode(event.target.checked ? 'auto' : 'as-written'); invalidate(); }} /> Tavuta sanat kohdistuksen yhteydessä</label>
          <small>{syllableMode === 'auto' ? 'Voit siirtyä suoraan kohdistukseen. AI tavuttaa sanat samalla; tekstissä jo olevat tavurajat säilyvät.' : 'Kohdistus säilyttää tekstin nykyisen tavutuksen. Lisää tai poista yhdysmerkkejä korjataksesi sitä; ilman yhdysmerkkejä sana pysyy yhtenä osana.'}</small>
          {syllableDraft && <div className="ai-syllable-result" role="status"><strong>Tavutusehdotus on tekstikentässä. Tarkista ja korjaa tarvittaessa.</strong><p>{syllableDraft.result.summary}</p>
            <SyllableRepairNotice repairs={syllableDraft.repairs} tokens={aiTextTokens(syllableDraft.source)} alignment={false} />
            {syllableDraft.uncertainWords.length > 0 && <p className="ai-questions">Tarkista erityisesti: {syllableDraft.uncertainWords.slice(0, 12).join(', ')}{syllableDraft.uncertainWords.length > 12 ? '…' : ''}</p>}
            {syllableDraft.result.questions.map((question, index) => <p key={index} className="ai-questions">{question}</p>)}
          </div>}
        </section>
        <label>Lisäohjeet ja vastaukset AI:n kysymyksiin<textarea className="ai-instructions" maxLength={AI_LIMITS.instructions} value={instructions} placeholder="Esim. toinen säkeistö alkaa tahdista 80. Laulu siirtyy kertosäkeessä toiselle raidalle." onChange={event => { setInstructions(event.target.value); invalidate(); }} /></label>
        <button type="button" className="ai-primary" disabled={!status?.configured || !tokens.length} onClick={() => void run('analyze')}><Sparkles size={14} /> Ehdota lauluraitoja ja tulkitse ohjeet</button>
        {analysis && <div className="ai-analysis" aria-label="AI:n lauluraitaehdotukset"><p>{analysis.summary}</p>
          <p>Valitse ehdotuksista yksi tai useampi raita. AI-ehdotus ei muuta valintojasi automaattisesti.</p>
          {analysis.candidates.map(candidate => <label className="ai-candidate" key={candidate.trackId}><input type="checkbox" checked={trackIds.includes(candidate.trackId)}
            onChange={() => toggleTrack(candidate.trackId)} /><span><strong>{song.tracks.find(track => track.id === candidate.trackId)?.name}</strong><small>{candidate.reason}</small></span></label>)}
          {analysis.questions.length > 0 && <div className="ai-questions"><strong>AI pyytää tarkennusta</strong>{analysis.questions.map((question, index) => <p key={index}>{question}</p>)}<p>Kirjoita vastaus lisäohjeisiin ja pyydä uusi ehdotus tai jatka valitsemallasi raidalla.</p></div>}
          {analysis.suggestedAnchors.map((anchor, index) => <div className="ai-suggested-anchor" key={index}><span>Ehdotus: tekstirivi {anchor.line + 1} → tahti {anchor.bar}, isku {anchor.beatInBar}<small>{lines.find(line => line.line === anchor.line)?.text}</small></span>
            <button type="button" onClick={() => { setAnchors(current => [...current.filter(item => item.line !== anchor.line), anchor]); invalidate(); }}>Vahvista lukitus</button></div>)}
        </div>}
        <section className="ai-track-selection" aria-label="Kohdistuksen lauluraidat">
          <h3>Lauluraidat kohdistukseen</h3>
          <p>Valitse kaikki raidat, joiden välillä laulu kulkee. Esimerkiksi klarinetti ja oboe voivat esittää eri laulajia. AI valitsee tavuille sopivan raidan ja sävelen; muut nuotit voi ohittaa.</p>
          <div className="ai-track-options">{song.tracks.filter(track => track.notes.length).map(track => <div className="ai-track-option" key={track.id}>
            <div className="ai-track-row"><label><input type="checkbox" aria-label={`Kohdista raidalle ${track.name}`} checked={trackIds.includes(track.id)} onChange={() => toggleTrack(track.id)} />
              <i style={{ background: track.color }} /><span><strong>{track.name}</strong><small>{track.instrument} · {track.notes.length} nuottia</small></span></label>
              <button type="button" aria-label={`Kuuntele raita ${track.name}`} onClick={() => void audition.play(track, Math.min(...track.notes.map(note => note.startBeat)), 16).catch(error => setError(errorText(error)))}>Kuuntele</button></div>
            {trackIds.includes(track.id) && <TrackOverlapWarning track={track} beatsPerMeasure={song.beatsPerMeasure} onInspect={overlap => inspect(overlapReviewId(track.id, overlap))} />}
          </div>)}</div>
          <small className={!trackIds.length || selectedNoteCount > AI_LIMITS.notes ? 'lyrics-error' : ''} role="status">{trackIds.length} raitaa valittu · {selectedNoteCount}/{AI_LIMITS.notes} nuottia{!trackIds.length ? ' · Valitse vähintään yksi raita.' : selectedNoteCount > AI_LIMITS.notes ? ' · Vähennä valittuja raitoja.' : ''}</small>
        </section>
        <details className="ai-anchors" open={anchors.length > 0 || undefined}><summary>Tarkat aloituslukitukset ({anchors.length})</summary>
          <p>Rivinumerot sisältävät tyhjät rivit. Tahti ja isku alkavat luvusta 1; aikajanan biitti alkaa nollasta. Tahtilukitus käyttää nykyisen sävelnäkymän tahtijakoa ({song.beatsPerMeasure} biittiä/tahti).</p>
          {anchors.map((anchor, index) => <div className="ai-anchor" key={index}>
            <label>Tekstirivi<select aria-label={`Lukitus ${index + 1}: tekstirivi`} value={anchor.line} onChange={event => { setAnchors(current => current.map((item, i) => i === index ? { ...item, line: +event.target.value } : item)); invalidate(); }}>{lines.map(line => <option key={line.line} value={line.line}>{line.line + 1}: {line.text}</option>)}</select></label>
            <label>Tahti<input type="number" min="1" max={Math.ceil(song.totalBeats / song.beatsPerMeasure)} value={anchor.bar || ''} aria-label={`Lukitus ${index + 1}: tahti`} onChange={event => { setAnchors(current => current.map((item, i) => i === index ? { ...item, bar: +event.target.value } : item)); invalidate(); }} /></label>
            <label>Isku<input type="number" min="1" max={song.beatsPerMeasure + 0.99} step="0.25" value={anchor.beatInBar || ''} aria-label={`Lukitus ${index + 1}: isku`} onChange={event => { setAnchors(current => current.map((item, i) => i === index ? { ...item, beatInBar: +event.target.value } : item)); invalidate(); }} /></label>
            {trackIds.length > 1 || anchor.trackId ? <label>Raita<select aria-label={`Lukitus ${index + 1}: raita`} value={anchor.trackId ?? ''} onChange={event => { setAnchors(current => current.map((item, i) => i === index ? { ...item, trackId: event.target.value || undefined } : item)); invalidate(); }}><option value="">Mikä tahansa valittu</option>{song.tracks.filter(track => trackIds.includes(track.id) || track.id === anchor.trackId).map(track => <option key={track.id} value={track.id}>{track.name}{trackIds.includes(track.id) ? '' : ' (ei valittu)'}</option>)}</select></label> : null}
            <button type="button" aria-label={`Poista lukitus ${index + 1}`} onClick={() => { setAnchors(current => current.filter((_, i) => i !== index)); invalidate(); }}>×</button>
          </div>)}
          <button type="button" disabled={anchors.length >= 32 || !lines.some(line => !anchors.some(anchor => anchor.line === line.line))} onClick={() => {
            const line = lines.find(line => !anchors.some(anchor => anchor.line === line.line)); if (!line) return;
            const beat = Math.round(Math.min(...currentTrack.notes.map(note => note.startBeat)) * 4) / 4;
            setAnchors(current => [...current, { line: line.line, bar: Math.floor(beat / song.beatsPerMeasure) + 1, beatInBar: beat % song.beatsPerMeasure + 1 }]); invalidate();
          }}>Lisää aloituslukitus</button>
        </details>
        <button type="button" className="ai-primary" disabled={!status?.configured || !tokens.length || !trackIds.length || selectedNoteCount > AI_LIMITS.notes} onClick={() => void run('align')}><Sparkles size={14} /> Luo kohdistusehdotus</button>
      </fieldset>}
      {busy && <div className="ai-busy" role="status">{busy === 'syllabify' ? 'AI tavuttaa tekstiä…' : busy === 'analyze' ? 'AI tutkii raitoja ja lisäohjeita…' : busy === 'align' ? 'AI kohdistaa sanoja lauluraitaan…' : 'Päivitetään yhteyttä…'}{busy !== 'key' && <button type="button" onClick={cancel}>Peruuta pyyntö</button>}</div>}
      {error && <p ref={errorMessage} className="lyrics-error ai-error" role="alert">{error}</p>}
      {preview && <>
        <p ref={previewHeading}>{preview.reply.result.summary}</p>
        <SyllableRepairNotice repairs={preview.reply.syllableRepairs} tokens={preview.request.tokens} />
        {preview.reply.result.questions.map((question, index) => <p className="ai-questions" key={index}>{question}</p>)}
        {issues.length > 0 && <button type="button" disabled={!!busy} className="ai-overlap-review-open" onClick={() => inspect((issues.find(issue => !reviewed.has(issue.id)) ?? issues[0]).id)}>
          Kuuntele ja tarkista ongelmakohdat ({issues.length}) · {issues.filter(issue => reviewed.has(issue.id)).length} tarkistettu
        </button>}
        <AiLyricsPreview key={preview.request.trackId + preview.lyrics.tokens[0]?.id} track={previewTrack!} noteSources={noteSources} lyrics={preview.lyrics} uncertainIds={preview.uncertainIds} onChange={changePreview}
          audition={audition} bpm={bpm} onAudioError={error => setError(errorText(error))}
          lyricsDisplay={lyricsDisplay} onLyricsDisplayChange={onLyricsDisplayChange} />
        <div className="ai-row"><button type="button" disabled={!previewHistory.past.length} onClick={() => undoPreview()}>Kumoa esikatselun muutos</button><button type="button" disabled={!previewHistory.future.length} onClick={() => undoPreview(true)}>Tee uudelleen</button></div>
        <p>Hyväksyminen tallentaa tavut niille raidoille, joiden nuotteihin ne on kohdistettu, ja korvaa näiden raitojen nykyiset sanoitukset. Kohdistamattomat tavut jäävät raidalle <strong>{currentTrack.name}</strong>. Ctrl+Z kumoaa koko tuonnin.</p>
        {trackIds.length > 1 && <p>Harjoittelussa on edelleen yksi aktiivinen lauluraita kerrallaan. Aluksi valitaan <strong>{currentTrack.name}</strong>; toisen laulajan sanat näet vaihtamalla lauluraitaa Raidat-paneelista. Samanaikaiset, eri sanoja laulavat äänet kohdistetaan erillisinä tuonteina.</p>}
        <div className="dialog-actions"><button type="button" onClick={onClose}>Hylkää ehdotus</button><button type="button" className="primary" disabled={!!busy} onClick={() => {
          try { const lyrics = splitAlignmentByTrack(preview.lyrics, preview.request); audition.stop(); onApply(lyrics, preview.request.trackId!); }
          catch (error) { setError(errorText(error)); }
        }}>Hyväksy kohdistus</button></div>
      </>}
      {(audition.playing || audition.preparing) && audition.source !== previewTrack && <button type="button" onClick={audition.stop}>Pysäytä esikuuntelu</button>}
      {usage.calls > 0 && <details className="ai-usage"><summary>Prototyypin käyttö ({usage.calls} valmistunutta kutsua)</summary><p>Syöte: {usage.inputTokens} tokenia · ulostulo: {usage.outputTokens} tokenia. Peruttu tai epäonnistunut API-kutsu voi myös kuluttaa tilin saldoa; tarkista kokonaiskäyttö OpenAI-tililtä.</p></details>}
      </div>
    </div>
  </Dialog>;
}
