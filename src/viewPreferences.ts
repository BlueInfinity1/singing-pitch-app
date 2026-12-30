export const VIEW_PREFERENCES_KEY = 'capella-visible-tools';

export const VIEW_CATEGORIES = [
  { id: 'practice', label: 'Harjoittelu' },
  { id: 'audio', label: 'Ääni ja mikrofoni' },
  { id: 'feedback', label: 'Tallennus ja palaute' },
  { id: 'score', label: 'Sävelnäkymä' },
] as const;

export type ViewCategory = typeof VIEW_CATEGORIES[number]['id'];

export const VIEW_FEATURES = [
  { id: 'loopControls', category: 'practice', label: 'Loopin tarkat asetukset', description: 'Alku, loppu, aikayksikkö ja biittinapsautus.' },
  { id: 'vocalShift', category: 'audio', label: 'Lauluviivan siirto', description: 'Puolisävelaskeleet ja oktaavit.' },
  { id: 'micSensitivity', category: 'audio', label: 'Mikrofonin herkkyys', description: 'Säädä hiljaisten äänten tunnistusta.' },
  { id: 'transpose', category: 'practice', label: 'Kappaleen transponointi', description: 'Siirrä MIDI-säestyksen sävellajia.' },
  { id: 'timing', category: 'practice', label: 'Metronomi ja alkulaskenta', description: 'Rytmin tuki harjoitteluun.' },
  { id: 'recordings', category: 'feedback', label: 'Otot ja vertailu', description: 'Äänitys, kuuntelu ja nuottikohtainen palaute.' },
  { id: 'feedback', category: 'feedback', label: 'Palautteen asetukset', description: 'Palautteen ajankohta ja toleranssit.' },
  { id: 'namedRegions', category: 'practice', label: 'Nimetyt harjoitusalueet', description: 'Tallenna, etsi, valitse, muokkaa ja poista kappaleen osia. Järjestä alueita vetämällä.' },
  { id: 'repetition', category: 'practice', label: 'Kierrokset ja nopeutus', description: 'Kierrostauot ja onnistumisiin perustuva nopeutus.' },
  { id: 'suggestions', category: 'feedback', label: 'Vaikeiden kohtien ehdotukset', description: 'Harjoitusalueita äänitetyn otoksen perusteella.' },
  { id: 'progress', category: 'feedback', label: 'Edistyminen', description: 'Tulokset eri päiviltä ja tempoista.' },
  { id: 'calibration', category: 'audio', label: 'Viivekorjaus ja kalibrointi', description: 'Mikrofonin ajoituksen hienosäätö.' },
  { id: 'viewTools', category: 'score', label: 'Lauluviivan ja seurannan työkalut', description: 'Viivan tyhjennys ja toistokohdan seuranta.' },
  { id: 'noteInspector', category: 'score', label: 'Nuotin lähitarkastelu', description: 'Tutki ja kuuntele yksittäistä nuottia.' },
] as const satisfies ReadonlyArray<{ id: string; category: ViewCategory; label: string; description: string }>;

export type ViewFeature = typeof VIEW_FEATURES[number]['id'];
export type ViewPreferences = Record<ViewFeature, boolean>;
export const DEFAULT_VIEW_PREFERENCES = Object.fromEntries(VIEW_FEATURES.map(feature => [feature.id, feature.id === 'loopControls'])) as ViewPreferences;
export const ALL_VIEW_PREFERENCES = Object.fromEntries(VIEW_FEATURES.map(feature => [feature.id, true])) as ViewPreferences;

export function searchViewFeatures(query: string) {
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fi');
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  return VIEW_FEATURES.filter(feature => {
    const text = normalize(`${feature.label} ${feature.description}`);
    return terms.every(term => text.includes(term));
  });
}

export function parseViewPreferences(contents: string | null): ViewPreferences {
  const result = { ...DEFAULT_VIEW_PREFERENCES };
  try {
    const stored: unknown = JSON.parse(contents ?? '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return result;
    for (const { id } of VIEW_FEATURES) {
      const value = (stored as Record<string, unknown>)[id];
      if (typeof value === 'boolean') result[id] = value;
    }
  } catch { /* Invalid preferences fall back to the basic view. */ }
  return result;
}
