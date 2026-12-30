/// <reference types="vite/client" />

declare const __FEATHERSING_ENABLE_AI__: boolean;

interface Window {
  desktop?: {
    readonly features?: { readonly ai: boolean };
    platform: string;
    versions: Record<string, string>;
    lyricAiStatus?: () => Promise<import('../shared/lyricAi.mjs').AiStatus>;
    setLyricAiKey?: (key: string) => Promise<import('../shared/lyricAi.mjs').AiStatus>;
    runLyricAi?: (id: string, request: import('../shared/lyricAi.mjs').AiRequest) => Promise<import('../shared/lyricAi.mjs').AiReply>;
    cancelLyricAi?: (id: string) => Promise<void>;
    copyLyricAiDebug?: (context: Record<string, unknown>) => Promise<{ bytes: number; hasDiagnostic: boolean }>;
    listMidiFiles: () => Promise<{
      library: MidiFileEntry[];
      recent: MidiFileEntry[];
    }>;
    openMidiFile: () => Promise<MidiFilePayload | null>;
    openKnownMidiFile: (filePath: string) => Promise<PracticeFilePayload>;
    openProject: () => Promise<ProjectFilePayload | null>;
    saveProject: (contents: string, name: string, existingPath?: string) => Promise<string | null>;
    acceptFile: (filePath: string) => Promise<{ library: MidiFileEntry[]; recent: MidiFileEntry[] }>;
    pickQuickFile: () => Promise<PracticeFilePayload | null>;
    pinFile: (filePath: string) => Promise<{ library: MidiFileEntry[]; recent: MidiFileEntry[] }>;
    removeQuickFile: (filePath: string) => Promise<{ library: MidiFileEntry[]; recent: MidiFileEntry[] }>;
  };
}

interface MidiFileEntry {
  name: string;
  path: string;
  source: 'library' | 'recent';
  kind?: 'midi' | 'project';
  lastOpened?: string;
}

interface MidiFilePayload {
  kind: 'midi';
  name: string;
  path: string;
  data: Uint8Array;
}

interface ProjectFilePayload { name: string; path: string; kind: 'project'; contents: string; }
type PracticeFilePayload = MidiFilePayload | ProjectFilePayload;
