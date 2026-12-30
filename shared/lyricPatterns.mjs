// Local, deterministic evidence for the alignment prompt. These are matching
// subsequences, not inferred song sections or confirmed lyric anchors.
const GRID = 24;
const MAX_GROUPS = 8;
const MAX_OCCURRENCES = 12;
const MIN_NOTES = 6;
const roundBeat = value => +value.toFixed(5);
const sample = values => values.length <= MAX_OCCURRENCES ? values
  : Array.from({ length: MAX_OCCURRENCES }, (_, index) => values[Math.round(index * (values.length - 1) / (MAX_OCCURRENCES - 1))]);

function distinctGroups(candidates) {
  const chosen = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score || a.ranges[0][0] - b.ranges[0][0])) {
    // Suppress sliding-window duplicates when all occurrences are already
    // substantially covered by the same larger repeated pattern.
    if (chosen.some(group => candidate.ranges.every(([start, end]) => group.ranges.some(([otherStart, otherEnd]) =>
      Math.max(0, Math.min(end, otherEnd) - Math.max(start, otherStart) + 1) / (end - start + 1) >= 0.8)))) continue;
    chosen.push(candidate);
    if (chosen.length === MAX_GROUPS) break;
  }
  return chosen;
}

export function findMelodyRepeats(notes, beatsPerMeasure) {
  if (notes.length < MIN_NOTES * 2) return [];
  const boundaries = new Set([0, notes.length]);
  const longGaps = [0];
  for (let index = 1; index < notes.length; index++) {
    const gap = notes[index].startBeat - notes[index - 1].startBeat - notes[index - 1].durationBeats;
    if (gap >= 0.75) boundaries.add(index);
    longGaps[index] = longGaps[index - 1] + (gap >= beatsPerMeasure ? 1 : 0);
  }
  const phraseEnds = new Map();
  const edges = [...boundaries].sort((a, b) => a - b);
  for (let index = 1; index < edges.length; index++) phraseEnds.set(edges[index - 1], edges[index]);
  const groups = new Map();
  for (let start = 0; start < notes.length; start++) {
    const sizes = new Set([6, 8, 12, 16, 24, 32]);
    const phraseSize = (phraseEnds.get(start) ?? start) - start;
    if (phraseSize >= MIN_NOTES && phraseSize <= 64) sizes.add(phraseSize);
    for (const size of sizes) {
      const end = start + size - 1;
      if (end >= notes.length || longGaps[end] !== longGaps[start]) continue;
      const first = notes[start];
      const sequence = notes.slice(start, end + 1);
      // Repeated single tones and two-tone accompaniment figures are weak
      // evidence; do not spend prompt space presenting them as melody anchors.
      if (new Set(sequence.map(note => note.midi)).size < 3) continue;
      const signature = sequence.map(note => [note.midi - first.midi,
        Math.round((note.startBeat - first.startBeat) * GRID), Math.round(note.durationBeats * GRID)].join(',')).join(';');
      const key = `${size}:${signature}`;
      const group = groups.get(key) ?? { size, ranges: [] };
      // An occurrence must contain different notes from the preceding one.
      if (!group.ranges.length || start > group.ranges.at(-1)[1]) group.ranges.push([start, end]);
      groups.set(key, group);
    }
  }
  const candidates = [...groups.values()].filter(group => group.ranges.length > 1).map(group => {
    const phraseAligned = group.ranges.every(([start, end]) => boundaries.has(start) && boundaries.has(end + 1));
    return { ...group, phraseAligned, score: group.size * Math.min(4, group.ranges.length - 1) * (phraseAligned ? 1.25 : 1) };
  });
  return distinctGroups(candidates).map((group, index) => {
    const referencePitch = notes[group.ranges[0][0]].midi;
    return { id: `melody-${index + 1}`, noteCount: group.size, totalOccurrences: group.ranges.length,
      phraseAligned: group.phraseAligned,
      match: group.ranges.some(([start]) => notes[start].midi !== referencePitch) ? 'includes-transposition' : 'same-pitches',
      occurrences: sample(group.ranges).map(([start, end]) => [start, end, roundBeat(notes[start].startBeat),
        roundBeat(notes[end].startBeat + notes[end].durationBeats), notes[start].midi - referencePitch]) };
  });
}

const normalizeWord = text => text.normalize('NFKC').toLowerCase().replace(/[-‐‑]/gu, '').replace(/[’‘]/gu, "'")
  .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

export function findLyricRepeats(tokens) {
  const rows = [];
  tokens.forEach((token, index) => {
    if (rows.at(-1)?.line !== token.line) rows.push({ line: token.line, start: index, end: index, words: [] });
    const row = rows.at(-1); row.end = index; row.words.push(normalizeWord(token.text));
  });
  const groups = new Map();
  for (let start = 0; start < rows.length; start++) {
    for (let count = 1; count <= 4 && start + count <= rows.length; count++) {
      const selected = rows.slice(start, start + count);
      // Blank lines separate blocks. Preserve original line/token indices.
      if (selected.some((row, index) => row.line !== selected[0].line + index)) break;
      const signature = selected.map(row => row.words.join(' ')).join('\n');
      if (signature.replace(/\s/gu, '').length < 8) continue;
      const group = groups.get(signature) ?? { count, ranges: [], rows: [] };
      const first = selected[0], last = selected.at(-1);
      if (!group.ranges.length || first.start > group.ranges.at(-1)[1]) {
        group.ranges.push([first.start, last.end]); group.rows.push([first.line, last.line]);
      }
      groups.set(signature, group);
    }
  }
  const candidates = [...groups.values()].filter(group => group.ranges.length > 1).map(group => ({ ...group,
    score: (group.ranges[0][1] - group.ranges[0][0] + 1) * Math.min(4, group.ranges.length - 1) }));
  return distinctGroups(candidates).map((group, index) => ({ id: `lyrics-${index + 1}`, lineCount: group.count,
    totalOccurrences: group.ranges.length,
    occurrences: sample(group.ranges.map(([start, end], occurrence) => [...group.rows[occurrence], start, end])) }));
}

export function buildRepetitionHints(notes, tokens, beatsPerMeasure) {
  return {
    kind: 'candidate-evidence-not-confirmed-anchors',
    melodyBasis: 'Matching relative MIDI pitches, relative onset beats and durations rounded to 1/24 beat. At least 6 notes and 3 distinct pitches; exact-length, non-overlapping occurrences. Not a complete repeat or chorus detector.',
    melodyOccurrenceColumns: ['startNote', 'endNote', 'startBeat', 'endBeat', 'transposeSemitones'],
    melodicPatterns: findMelodyRepeats(notes, beatsPerMeasure),
    lyricBasis: 'Matching consecutive text rows after case, edge punctuation and written syllable hyphen normalization. Original tokens remain unchanged.',
    lyricOccurrenceColumns: ['startLine', 'endLine', 'startToken', 'endToken'],
    lyricBlocks: findLyricRepeats(tokens),
    limits: 'Up to 8 groups of each type and 12 representative occurrences per group, including first/last. totalOccurrences is the full detected count. All indices are zero-based and range ends inclusive; endBeat is the note-off beat.',
  };
}
