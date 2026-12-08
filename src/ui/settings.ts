import type { Difficulty, MatchFormat } from '../sim/types';

/** Réglages du menu et du son, conservés d'une visite à l'autre (spec § 6.1). */
export type Settings = {
  format: MatchFormat;
  playersPerTeam: 2 | 3;
  /** Niveau des coéquipiers de l'humain (un ou deux selon `playersPerTeam`). */
  teammate: Difficulty;
  opponents: Difficulty;
  assistZone: boolean;
  magnet: boolean;
  /** Volume principal, de 0 à 1. */
  volume: number;
  muted: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  format: 'standard',
  playersPerTeam: 2,
  teammate: 'normal',
  opponents: 'normal',
  assistZone: false,
  magnet: true,
  volume: 0.6,
  muted: false,
};

/** Clé de stockage ; le suffixe de version permet de changer le format sans lire d'anciennes données. */
export const SETTINGS_KEY = 'volley-club:settings:v1';

const FORMATS: readonly MatchFormat[] = ['standard', 'quick'];
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

function oneOf<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find((candidate) => candidate === value) ?? fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function teamSize(value: unknown, fallback: 2 | 3): 2 | 3 {
  return value === 2 || value === 3 ? value : fallback;
}

function volume(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
}

/**
 * Relit les réglages. Chaque champ est validé seul : une valeur absente ou invalide prend la valeur par défaut
 * de ce champ, sans toucher aux autres. Sans stockage, avec un `getItem` qui lève (navigation privée, accès
 * refusé) ou avec un JSON illisible, on renvoie les valeurs par défaut. Ne lève jamais.
 */
export function loadSettings(storage: Pick<Storage, 'getItem'> | null): Settings {
  let parsed: unknown = null;
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const saved: Record<string, unknown> =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    format: oneOf(FORMATS, saved.format, d.format),
    playersPerTeam: teamSize(saved.playersPerTeam, d.playersPerTeam),
    teammate: oneOf(DIFFICULTIES, saved.teammate, d.teammate),
    opponents: oneOf(DIFFICULTIES, saved.opponents, d.opponents),
    assistZone: bool(saved.assistZone, d.assistZone),
    magnet: bool(saved.magnet, d.magnet),
    volume: volume(saved.volume, d.volume),
    muted: bool(saved.muted, d.muted),
  };
}

/** Enregistre les réglages. Un stockage absent, plein ou refusé n'empêche pas de jouer : ne lève jamais. */
export function saveSettings(storage: Pick<Storage, 'setItem'> | null, settings: Settings): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Quota plein, navigation privée : on continue avec les réglages en mémoire.
  }
}
