import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, SETTINGS_KEY, type Settings } from '../../src/ui/settings';

/** Faux stockage en mémoire : seul ce que `loadSettings` et `saveSettings` utilisent. */
function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value);
    },
  };
}

const CUSTOM: Settings = {
  format: 'quick',
  playersPerTeam: 3,
  teammate: 'hard',
  opponents: 'easy',
  assistZone: true,
  magnet: false,
  volume: 0.25,
  muted: true,
};

describe('DEFAULT_SETTINGS (spec § 6.1)', () => {
  it('reprend les valeurs par défaut de la spec', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      format: 'standard',
      playersPerTeam: 2,
      teammate: 'normal',
      opponents: 'normal',
      assistZone: false,
      magnet: true,
      volume: 0.6,
      muted: false,
    });
  });

  it('la clé de stockage est versionnée', () => {
    expect(SETTINGS_KEY).toBe('volley-club:settings:v1');
  });
});

describe('loadSettings / saveSettings', () => {
  it('aller-retour complet : ce qui est enregistré est retrouvé', () => {
    const storage = fakeStorage();
    saveSettings(storage, CUSTOM);
    expect(storage.data.has(SETTINGS_KEY)).toBe(true);
    expect(loadSettings(storage)).toEqual(CUSTOM);
  });

  it('un stockage vide donne les valeurs par défaut', () => {
    expect(loadSettings(fakeStorage())).toEqual(DEFAULT_SETTINGS);
  });

  it('un JSON corrompu donne les valeurs par défaut', () => {
    expect(loadSettings(fakeStorage({ [SETTINGS_KEY]: '{pas du json' }))).toEqual(DEFAULT_SETTINGS);
  });

  it('un JSON qui n’est pas un objet donne les valeurs par défaut', () => {
    for (const raw of ['null', '42', '"texte"', '[1,2]', 'true']) {
      expect(loadSettings(fakeStorage({ [SETTINGS_KEY]: raw }))).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('playersPerTeam: 4 : défaut pour ce champ seulement', () => {
    const storage = fakeStorage({ [SETTINGS_KEY]: JSON.stringify({ ...CUSTOM, playersPerTeam: 4 }) });
    expect(loadSettings(storage)).toEqual({ ...CUSTOM, playersPerTeam: DEFAULT_SETTINGS.playersPerTeam });
  });

  it('volume: 2 : défaut pour ce champ seulement', () => {
    const storage = fakeStorage({ [SETTINGS_KEY]: JSON.stringify({ ...CUSTOM, volume: 2 }) });
    expect(loadSettings(storage)).toEqual({ ...CUSTOM, volume: DEFAULT_SETTINGS.volume });
  });

  it('un volume négatif, non fini ou d’un mauvais type prend le défaut ; 0 et 1 sont valides', () => {
    for (const volume of [-0.1, 1.01, '0.5', null, true]) {
      const storage = fakeStorage({ [SETTINGS_KEY]: JSON.stringify({ ...CUSTOM, volume }) });
      expect(loadSettings(storage).volume).toBe(DEFAULT_SETTINGS.volume);
    }
    // JSON ne représente ni NaN ni Infinity (ils deviennent null) : le cas est couvert par null ci-dessus.
    expect(loadSettings(fakeStorage({ [SETTINGS_KEY]: JSON.stringify({ ...CUSTOM, volume: 0 }) })).volume).toBe(0);
    expect(loadSettings(fakeStorage({ [SETTINGS_KEY]: JSON.stringify({ ...CUSTOM, volume: 1 }) })).volume).toBe(1);
  });

  it('chaque champ est validé seul : les autres champs valides sont conservés', () => {
    const storage = fakeStorage({
      [SETTINGS_KEY]: JSON.stringify({
        format: 'blitz', playersPerTeam: 3, teammate: 'hard', opponents: 'nul', assistZone: 'oui', magnet: false,
        volume: 0.9, muted: 1,
      }),
    });
    expect(loadSettings(storage)).toEqual({
      format: DEFAULT_SETTINGS.format,
      playersPerTeam: 3,
      teammate: 'hard',
      opponents: DEFAULT_SETTINGS.opponents,
      assistZone: DEFAULT_SETTINGS.assistZone,
      magnet: false,
      volume: 0.9,
      muted: DEFAULT_SETTINGS.muted,
    });
  });

  it('un champ absent prend sa valeur par défaut', () => {
    const storage = fakeStorage({ [SETTINGS_KEY]: JSON.stringify({ playersPerTeam: 3 }) });
    expect(loadSettings(storage)).toEqual({ ...DEFAULT_SETTINGS, playersPerTeam: 3 });
  });

  it('storage nul : valeurs par défaut, sans exception', () => {
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(null, CUSTOM)).not.toThrow();
  });

  it('un getItem qui lève (navigation privée, accès refusé) donne les valeurs par défaut', () => {
    const storage = {
      getItem: (): string | null => {
        throw new Error('SecurityError');
      },
    };
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it('un setItem qui lève (quota plein) ne lève pas', () => {
    const storage = {
      setItem: (): void => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => saveSettings(storage, CUSTOM)).not.toThrow();
  });

  it('renvoie un nouvel objet : modifier le résultat ne touche pas les valeurs par défaut', () => {
    const loaded = loadSettings(null);
    loaded.volume = 0.1;
    expect(DEFAULT_SETTINGS.volume).toBe(0.6);
  });
});
