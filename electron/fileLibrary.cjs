// User selections are stored separately from the bundled songs, so app updates
// preserve them. Removing a shortcut never removes the user's original file.
function createFileLibrary(fs, path, libraryDirectory, userDirectory) {
  const extensions = new Set(['.mid', '.midi', '.pitchproject']);
  const key = value => path.resolve(value).toLowerCase();
  const stateFile = () => path.join(userDirectory(), 'practice-library.json');
  const allowed = new Set();
  const entry = filePath => ({ name: path.basename(filePath), path: filePath, kind: path.extname(filePath).toLowerCase() === '.pitchproject' ? 'project' : 'midi' });
  const valid = item => item && typeof item.path === 'string' && extensions.has(path.extname(item.path).toLowerCase());
  function read() {
    try {
      const saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
      return {
        favorites: Array.isArray(saved.favorites) ? saved.favorites.filter(valid) : [],
        hidden: Array.isArray(saved.hidden) ? saved.hidden.filter(name => typeof name === 'string') : [],
        recent: Array.isArray(saved.recent) ? saved.recent.filter(valid).slice(0, 8) : [],
      };
    } catch {
      let recent = [];
      try { const old = JSON.parse(fs.readFileSync(path.join(userDirectory(), 'recent-midi.json'), 'utf8')); if (Array.isArray(old)) recent = old.filter(valid).slice(0, 8); } catch { /* First launch. */ }
      return { favorites: [], hidden: [], recent };
    }
  }
  function write(state) {
    const destination = stateFile();
    const temporary = `${destination}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(temporary, destination);
  }
  function bundled() {
    const directory = libraryDirectory();
    return fs.existsSync(directory) ? fs.readdirSync(directory)
      .filter(name => /\.midi?$/i.test(name)).map(name => entry(path.join(directory, name))) : [];
  }
  function list() {
    const state = read();
    const seen = new Set();
    const library = [...bundled().filter(item => !state.hidden.includes(item.name.toLowerCase())), ...state.favorites]
      .filter(item => {
        if (!fs.existsSync(item.path) || seen.has(key(item.path))) return false;
        seen.add(key(item.path)); return true;
      }).map(item => ({ ...entry(item.path), source: 'library' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const recent = state.recent.filter(item => fs.existsSync(item.path))
      .map(item => ({ ...entry(item.path), source: 'recent', lastOpened: item.lastOpened }));
    return { library, recent };
  }
  function authorize(filePath) {
    if (typeof filePath !== 'string' || !extensions.has(path.extname(filePath).toLowerCase())) throw new Error('Valitse MIDI- tai projektitiedosto.');
    allowed.add(key(filePath)); return filePath;
  }
  function check(filePath) {
    if (typeof filePath !== 'string') throw new Error('Virheellinen tiedostopolku.');
    const files = list();
    if (!allowed.has(key(filePath)) && ![...files.library, ...files.recent].some(item => key(item.path) === key(filePath))) throw new Error('Tiedostoa ei ole valittu sovelluksessa.');
    return filePath;
  }
  function record(filePath) {
    check(filePath);
    const state = read();
    state.recent = [{ ...entry(filePath), lastOpened: new Date().toISOString() }, ...state.recent.filter(item => key(item.path) !== key(filePath))].slice(0, 8);
    write(state);
    return list();
  }
  function pin(filePath) {
    check(filePath);
    const state = read();
    const builtIn = bundled().find(item => key(item.path) === key(filePath));
    if (builtIn) state.hidden = state.hidden.filter(name => name !== builtIn.name.toLowerCase());
    else if (!state.favorites.some(item => key(item.path) === key(filePath))) state.favorites.push(entry(filePath));
    write(state); return list();
  }
  function remove(filePath) {
    check(filePath);
    const state = read();
    state.favorites = state.favorites.filter(item => key(item.path) !== key(filePath));
    const builtIn = bundled().find(item => key(item.path) === key(filePath));
    if (builtIn && !state.hidden.includes(builtIn.name.toLowerCase())) state.hidden.push(builtIn.name.toLowerCase());
    write(state); return list();
  }
  return { list, authorize, check, record, pin, remove };
}
module.exports = { createFileLibrary };
