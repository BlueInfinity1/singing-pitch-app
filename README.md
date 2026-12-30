# FeatherSing

[![Windows checks](https://github.com/BlueInfinity1/singing-pitch-app/actions/workflows/ci.yml/badge.svg)](https://github.com/BlueInfinity1/singing-pitch-app/actions/workflows/ci.yml)

FeatherSing is a Windows singing practice app. Open a MIDI file, choose the vocal track and sing along. The piano roll overlays your measured pitch on the target notes so you can see exactly where a phrase drifts sharp, flat or off time.

The interface is in Finnish. The built-in warm-up works without a microphone, an account or a song library.

![FeatherSing showing a three-track practice exercise, syllables, a loop and the microphone panel](docs/screenshots/practice.png)

**React 19 · TypeScript 6 · Electron 45 · Vite 8 · Web Audio**

## Try it locally

Use Node.js 24 LTS and npm 11 on Windows. The first launch downloads Electron if the runtime is missing.

```sh
npm ci
npm run dev
```

1. Press **Toista** (Play) to hear the warm-up. Drag across a phrase on the piano roll to loop it.
2. Select **Käynnistä mikrofoni** (Start microphone) when you want live feedback. Headphones help keep the backing track out of the pitch detector.
3. Choose **Avaa MIDI-tiedosto** (Open MIDI) to import your own `.mid` or `.midi` file. Select the melody under **Raidat** (Tracks) and adjust the tempo or transpose it.
4. Save a session with **Tallenna projekti** (Save project) or Ctrl+S. A `.pitchproject` file stores the score, settings, lyric alignment and recorded takes.

For a browser-only preview, run `npx vite --host 127.0.0.1` and open the renderer at [127.0.0.1:5173](http://127.0.0.1:5173). The browser labels the import button **Tuo MIDI-tiedosto**. Desktop shortcuts, native file dialogs and optional AI assistance use the Electron bridge.

## Engineering details

| Area | How it works |
| --- | --- |
| [Pitch tracking](src/pitch.ts) | Estimates a fundamental frequency from microphone frames, checks confidence and reports deviations in cents. |
| [Playback](src/playback.ts) | Schedules MIDI onsets in Tone.js transport ticks and restores sustained notes when a loop starts partway through them. |
| [Recording](src/recording.ts) | Separates live capture from audio encoding. A new take can begin while the previous take's last audio chunk is still arriving. |
| [Feedback](src/feedback.ts) | Compares the recorded trace with notes using each take's timing and transposition settings. |
| [Lyrics](src/lyrics.ts) | Anchors syllables to note IDs so changing the tempo preserves alignment. |
| [Desktop bridge](electron/preload.cjs) | Exposes specific file and practice controls to the React renderer through Electron's isolated preload. |

## Development

| Command | Result |
| --- | --- |
| `npm run verify` | Lint with zero warnings, run Vitest, type-check TypeScript and build the Vite renderer. |
| `npm test` | Run the offline test suite with generated MIDI exercises, synthetic tones, mocked devices and in-memory file dialogs. |
| `npm run build` | Produce the renderer in `dist/`. |
| `npm run pack:dir` | Create the unpacked desktop app in `release/win-unpacked/` on 64-bit Windows. |
| `npm run dist` | Build a local Windows NSIS installer in `release/`. |

React 19 and Electron 45 run the interface. Vite 8 builds the renderer, and Vitest 5 tests the practice logic. The lockfile uses TypeScript 6.0 because the current TypeScript ESLint parser accepts versions below 6.1. The npm overrides keep the packaging tools on patched versions of their transitive dependencies.

CI runs the checks and validates the unpacked app. Packaging commands never upload an installer.

## Local data and optional features

Practice works locally. The app remembers file shortcuts and recent paths in the desktop profile. Removing a shortcut leaves the source file untouched. Saved projects can contain your voice and lyrics. Share those files only when intended.

The experimental lyric assistant is disabled by default. To test it, launch the desktop app with `FEATHERSING_ENABLE_AI=1` and provide an API key in the session or through `OPENAI_API_KEY`. An explicit request sends the relevant text, instructions and score metadata to the OpenAI API and can incur charges. The assistant does not upload recorded audio. Automated tests use mocked responses.

The public build includes a short original warm-up. Bring your own MIDI and text files for other material. The bundled Manrope font is distributed under the [SIL Open Font License](assets/brand/feathersing/fonts/OFL-Manrope.txt).
