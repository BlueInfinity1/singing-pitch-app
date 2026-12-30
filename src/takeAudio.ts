const TARGET_PEAK = 0.8;
const MAX_GAIN = 100; // +40 dB, bounded even for near-silent input.
const SILENCE_PEAK = 0.00001;
const CHUNK_FRAMES = 262144;

export function recordingGain(peak: number): number {
  return Number.isFinite(peak) && peak > SILENCE_PEAK ? Math.min(MAX_GAIN, TARGET_PEAK / peak) : 1;
}

export function audioPeak(channels: Float32Array[], start = 0, end = channels[0]?.length ?? 0): number {
  let peak = 0;
  for (const channel of channels) {
    for (let index = start; index < end; index++) {
      const value = Math.abs(channel[index]);
      if (Number.isFinite(value)) peak = Math.max(peak, value);
    }
  }
  return peak;
}

export function wavHeader(sampleRate: number, channelCount: number, frames: number): ArrayBuffer {
  const size = frames * channelCount * 2;
  if (!Number.isInteger(frames) || frames < 0 || channelCount < 1 || channelCount > 32 || sampleRate < 1 || size > 0xffffffff - 36) throw new Error('Äänitiedosto on liian suuri WAV-muotoon.');
  const header = new ArrayBuffer(44), view = new DataView(header);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + size, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * 2, true); view.setUint16(32, channelCount * 2, true);
  view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, size, true);
  return header;
}

export function wavSamples(channels: Float32Array[], start: number, end: number, gain: number): ArrayBuffer {
  const bytes = new ArrayBuffer((end - start) * channels.length * 2), view = new DataView(bytes);
  let offset = 0;
  for (let index = start; index < end; index++) {
    for (const channel of channels) {
      const sample = Number.isFinite(channel[index]) ? Math.max(-1, Math.min(1, channel[index] * gain)) : 0;
      view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      offset += 2;
    }
  }
  return bytes;
}

export interface NormalizedRecording { blob: Blob; gain: number; peak: number; duration: number; silent: boolean }

// A single constant gain preserves the timing and dynamics of the complete take.
// Decode/encode happens only for listening/export; the project keeps the original.
export async function normalizeRecording(source: string, signal?: AbortSignal): Promise<NormalizedRecording> {
  signal?.throwIfAborted();
  const response = await fetch(source, { signal });
  const bytes = await response.arrayBuffer();
  signal?.throwIfAborted();
  const context = new OfflineAudioContext(1, 1, 48000);
  const buffer = await context.decodeAudioData(bytes);
  signal?.throwIfAborted();
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  let peak = 0;
  const yieldIfNeeded = async (end: number) => {
    if (end < buffer.length) await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
  };
  for (let start = 0; start < buffer.length; start += CHUNK_FRAMES) {
    const end = Math.min(buffer.length, start + CHUNK_FRAMES);
    peak = Math.max(peak, audioPeak(channels, start, end));
    await yieldIfNeeded(end);
  }
  const gain = recordingGain(peak);
  const parts: ArrayBuffer[] = [wavHeader(buffer.sampleRate, buffer.numberOfChannels, buffer.length)];
  for (let start = 0; start < buffer.length; start += CHUNK_FRAMES) {
    const end = Math.min(buffer.length, start + CHUNK_FRAMES);
    parts.push(wavSamples(channels, start, end, gain));
    await yieldIfNeeded(end);
  }
  return { blob: new Blob(parts, { type: 'audio/wav' }), gain, peak, duration: buffer.duration, silent: peak <= SILENCE_PEAK };
}
