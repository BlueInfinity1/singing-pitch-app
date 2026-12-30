export interface LyricsDisplayPreferences {
  placement: 'notes' | 'lane';
  readingLine: boolean;
  readingLinePosition: 'above' | 'below';
}

export const LYRICS_DISPLAY_KEY = 'feathersing-lyrics-display-v1';

export function readLyricsDisplay(value: string | null): LyricsDisplayPreferences {
  try {
    const stored = JSON.parse(value ?? '{}');
    return { placement: stored?.placement === 'lane' ? 'lane' : 'notes', readingLine: stored?.readingLine === true,
      readingLinePosition: stored?.readingLinePosition === 'below' ? 'below' : 'above' };
  } catch {
    return { placement: 'notes', readingLine: false, readingLinePosition: 'above' };
  }
}
