import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { createFileLibrary } from '../../electron/fileLibrary.cjs';

function fixture(hasBundledFiles = true) {
  const directory = path.resolve('.verification', 'library');
  const profile = path.resolve('.verification', 'profile');
  const disk = new Map();
  const fs = {
    readFileSync: name => { if (!disk.has(name)) throw new Error('Missing'); return disk.get(name); },
    writeFileSync: (name, value) => disk.set(name, value),
    renameSync: (from, to) => { disk.set(to, disk.get(from)); disk.delete(from); },
    existsSync: name => (hasBundledFiles && name === directory) || disk.has(name),
    readdirSync: () => ['Bundled.mid'],
  };
  const bundled = path.join(directory, 'Bundled.mid'); disk.set(bundled, 'MIDI');
  return { disk, bundled, profile, create: () => createFileLibrary(fs, path, () => directory, () => profile) };
}
describe('persistent quick picks and accepted-file history', () => {
  it('opens and remembers personal MIDI files with no bundled directory', () => {
    const f = fixture(false), library = f.create();
    expect(library.list()).toEqual({ library: [], recent: [] });
    const file = path.resolve('.verification', 'practice.midi');
    f.disk.set(file, 'data');
    library.authorize(file);
    library.record(file);
    library.pin(file);
    const restored = f.create().list();
    expect(restored.library[0].path).toBe(file);
    expect(restored.recent[0].path).toBe(file);
  });
  it('pins MIDI and projects, deduplicates them and preserves selections after restart', () => {
    const f = fixture(), library = f.create();
    for (const name of ['New.mid', 'Practice.pitchproject']) {
      const file = path.resolve('.verification', name); f.disk.set(file, 'data'); library.authorize(file); library.pin(file); library.pin(file);
    }
    expect(f.create().list().library).toHaveLength(3);
    expect(f.create().list().library.some(file => file.kind === 'project')).toBe(true);
  });
  it('removes shortcuts without deleting originals, including bundled songs', () => {
    const f = fixture(), library = f.create();
    library.remove(f.bundled);
    expect(f.create().list().library).toHaveLength(0);
    expect(f.disk.has(f.bundled)).toBe(true);
    library.authorize(f.bundled); library.pin(f.bundled);
    expect(f.create().list().library).toHaveLength(1);
  });
  it('lists eight accepted files including projects and quick picks in recency order', () => {
    const f = fixture(), library = f.create();
    for (let index = 0; index < 9; index++) {
      const file = path.resolve('.verification', `Take${index}.pitchproject`); f.disk.set(file, 'data'); library.authorize(file);
      expect(library.list().recent.some(item => item.path === file)).toBe(false);
      library.record(file);
    }
    library.record(f.bundled);
    const recent = f.create().list().recent;
    expect(recent).toHaveLength(8);
    expect(recent[0].path).toBe(f.bundled);
    expect(recent[1].name).toBe('Take8.pitchproject');
    library.record(f.bundled); expect(library.list().recent).toHaveLength(8);
    f.disk.delete(f.bundled); expect(library.list().recent.some(item => item.path === f.bundled)).toBe(false);
  });
  it('migrates the old history and rejects files never selected by the user', () => {
    const f = fixture();
    f.disk.set(path.join(f.profile, 'recent-midi.json'), JSON.stringify([{ path: f.bundled }]));
    expect(f.create().list().recent[0].name).toBe('Bundled.mid');
    expect(() => f.create().pin(path.resolve('.verification', 'unknown.mid'))).toThrow('ei ole valittu');
  });
});
