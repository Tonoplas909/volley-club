import type { GameEvent, TeamId } from '../sim/types';

/** Les sons du jeu. Chacun est synthétisé par `synth.ts` (aucun fichier audio). */
export type SoundKind =
  | 'bump' | 'spike' | 'serve' | 'groundHit' | 'block' | 'diveTouch'
  | 'whiff' | 'dive' | 'net'
  | 'pointWon' | 'pointLost' | 'setEnd' | 'matchWon' | 'matchLost';

/**
 * Une indication de son : quoi jouer et avec quelle force (0..1).
 * La variation (hauteur, filtre) est un compteur interne du moteur, pas un champ ici.
 */
export type SoundCue = { kind: SoundKind; intensity: number };

/** Borne à [0, 1]. Une valeur non numérique (NaN) donne 0 : le son reste le plus doux. */
function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function cue(kind: SoundKind, intensity: number): SoundCue {
  return { kind, intensity: clamp01(intensity) };
}

/** Indication d'une touche. Un plongeon prime sur le geste. */
function touchCue(event: Extract<GameEvent, { type: 'touch' }>): SoundCue {
  const q = clamp01(event.quality);
  if (event.dive) return cue('diveTouch', q);
  switch (event.gesture) {
    case 'reception':
    case 'set':
      return cue('bump', q);
    case 'attack':
      return cue('spike', 0.5 + 0.5 * q);
    case 'serve':
      return cue('serve', q);
    case 'groundHit':
      return cue('groundHit', 0.8 * (0.5 + 0.5 * q));
    case 'block':
      return cue('block', q);
  }
}

/**
 * Traduit les événements de jeu en indications de son (spec § 4.2).
 *
 * Un événement donne au plus une indication, dans l'ordre des événements ; `press` n'en donne aucune.
 * `humanTeam` vaut `null` en IA contre IA : un point ou un match est alors traité comme « perdu »
 * (sons les plus discrets).
 */
export function soundsFor(events: readonly GameEvent[], humanTeam: TeamId | null): SoundCue[] {
  const cues: SoundCue[] = [];
  for (const event of events) {
    switch (event.type) {
      case 'touch':
        cues.push(touchCue(event));
        break;
      case 'whiff':
        cues.push(cue('whiff', 0.4));
        break;
      case 'dive':
        cues.push(cue('dive', 0.6));
        break;
      case 'net':
        cues.push(cue('net', 0.7));
        break;
      case 'point':
        cues.push(humanTeam !== null && event.winner === humanTeam ? cue('pointWon', 1) : cue('pointLost', 0.6));
        break;
      case 'setEnd':
        cues.push(cue('setEnd', 1));
        break;
      case 'matchEnd':
        cues.push(humanTeam !== null && event.winner === humanTeam ? cue('matchWon', 1) : cue('matchLost', 1));
        break;
      case 'press':
        break;
    }
  }
  return cues;
}
