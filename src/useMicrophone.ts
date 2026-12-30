import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { describePitch, detectFundamentalFrequency, getPitchFrameSize, parseMicSensitivity, PitchTracker, sensitivityToRmsThreshold } from './pitch';
import type { DetectedPitch } from './types';

export function useMicrophone(onPitchSample: (pitch: DetectedPitch | null) => void) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [pitch, setPitch] = useState<DetectedPitch | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sensitivity, setSensitivity] = useState(() => parseMicSensitivity(localStorage.getItem('capella-mic-sensitivity')));
  const sensitivityRef = useRef(sensitivity);
  const sampleCallback = useRef(onPitchSample);
  useLayoutEffect(() => { sampleCallback.current = onPitchSample; }, [onPitchSample]);
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef(0);
  const generation = useRef(0);
  const pendingStart = useRef<Promise<MediaStream | null> | null>(null);

  const stop = useCallback(() => {
    generation.current++;
    cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    void contextRef.current?.close();
    streamRef.current = null;
    contextRef.current = null;
    pendingStart.current = null;
    setStream(null);
    setPitch(null);
    setBusy(false);
    sampleCallback.current(null);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback((): Promise<MediaStream | null> => {
    if (streamRef.current) return Promise.resolve(streamRef.current);
    if (pendingStart.current) return pendingStart.current;
    const attempt = ++generation.current;
    setError('');
    setBusy(true);
    const promise = (async () => {
      try {
        const input = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
        if (attempt !== generation.current) { input.getTracks().forEach((track) => track.stop()); return null; }
        streamRef.current = input;
        const context = new AudioContext();
        contextRef.current = context;
        await context.resume();
        if (attempt !== generation.current) return null;
        const analyser = context.createAnalyser();
        analyser.fftSize = getPitchFrameSize(context.sampleRate);
        analyser.smoothingTimeConstant = 0;
        context.createMediaStreamSource(input).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const tracker = new PitchTracker();
        let lastUpdate = 0;
        setStream(input);
        const sample = (timestamp: number) => {
          if (attempt !== generation.current) return;
          if (timestamp - lastUpdate >= 33) {
            analyser.getFloatTimeDomainData(samples);
            const estimate = detectFundamentalFrequency(samples, context.sampleRate, sensitivityToRmsThreshold(sensitivityRef.current));
            const result = tracker.update(estimate, timestamp);
            const detected = result ? describePitch(result.frequency, result.confidence) : null;
            setPitch(detected);
            sampleCallback.current(detected);
            lastUpdate = timestamp;
          }
          frameRef.current = requestAnimationFrame(sample);
        };
        frameRef.current = requestAnimationFrame(sample);
        return input;
      } catch {
        if (attempt === generation.current) { stop(); setError('Mikrofonia ei voitu avata. Tarkista käyttöoikeus ja valittu äänilaite.'); }
        return null;
      } finally {
        if (attempt === generation.current) { pendingStart.current = null; setBusy(false); }
      }
    })();
    pendingStart.current = promise;
    return promise;
  }, [stop]);

  const changeSensitivity = (value: number) => {
    sensitivityRef.current = value;
    setSensitivity(value);
    localStorage.setItem('capella-mic-sensitivity', String(value));
  };
  return { stream, pitch, error, busy, sensitivity, changeSensitivity, start, stop, listening: stream !== null };
}
