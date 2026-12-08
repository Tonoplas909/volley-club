import type {
  Difficulty, Gesture, MatchFormat, PointReason, PressBreakdown, QualityTier, WhiffCause,
} from '../sim/types';

const REASON_TEXT: Record<PointReason, string> = {
  landedIn: 'Point !',
  out: 'Dehors',
  fourTouches: 'Faute : 4 touches',
  doubleTouch: 'Faute : double touche',
  antenna: 'Faute : antenne',
  serveFault: 'Service raté',
  serveTimeout: 'Faute : temps de service dépassé',
};

/** Raison du point, préfixée par l'équipe qui le remporte. */
export function pointReasonText(reason: PointReason, winnerIsPlayerTeam: boolean): string {
  const prefix = winnerIsPlayerTeam ? 'Votre équipe' : 'Adversaires';
  return `${prefix} — ${REASON_TEXT[reason]}`;
}

/** Sous cette note, l'indice « Un peu … » s'affiche. */
const HINT_THRESHOLD = 0.6;

const TIER_TEXT: Record<QualityTier, string> = {
  perfect: 'Parfait',
  good: 'Bien',
  ok: 'Moyen',
  miss: 'Raté',
};

export function tierText(tier: QualityTier): string {
  return TIER_TEXT[tier];
}

const GESTURE_LABELS: Record<Exclude<Gesture, 'serve'>, string> = {
  groundHit: 'FRAPPE AU SOL',
  reception: 'RÉCEPTION',
  set: 'PASSE',
  attack: 'ATTAQUE',
  block: 'CONTRE',
};

/** Nom du geste attendu ; le service se distingue par sa phase (ballon tenu, puis lancer). */
export function gestureLabel(gesture: Gesture, servePhase: 'toss' | 'strike' | null): string {
  if (gesture !== 'serve') return GESTURE_LABELS[gesture];
  return servePhase === 'strike' ? 'SERVICE — frapper !' : 'SERVICE — lancer';
}

export function deviceKeyLabel(device: 'keyboard' | 'gamepad'): string {
  return device === 'gamepad' ? 'A' : 'Espace';
}

/** Invitation à plonger du bandeau, avec la touche du périphérique. */
export function diveHintText(device: 'keyboard' | 'gamepad'): string {
  return `PLONGEON — ${device === 'gamepad' ? 'B' : 'Maj'}`;
}

/** Infobulle de la jauge de recharge. */
export const DIVE_GAUGE_LABEL = 'Recharge du plongeon';

/** Mention de la carte du geste pour une touche ou un raté en plongeon. */
export const DIVE_TAG = '(plongeon)';

const TIER_BANNER: Record<QualityTier, string> = {
  perfect: 'PARFAIT !',
  good: 'BIEN',
  ok: 'MOYEN',
  miss: 'RATÉ',
};

export function tierBanner(tier: QualityTier): string {
  return TIER_BANNER[tier];
}

/**
 * Cause d'un raté (whiff), dans l'ordre de la spec § 5.2 : ballon injouable (pas d'instant idéal), trop loin,
 * trop tôt / trop tard (selon le signe de deltaTicks), puis la cause portée par la simulation (ballon déjà
 * joué, contre manqué). Renvoie toujours une chaîne : « Ballon manqué » est le dernier recours défensif,
 * normalement inatteignable.
 */
export function missReasonText(b: PressBreakdown, cause: WhiffCause | null): string {
  if (b.deltaTicks === null) return 'Ballon injouable';
  if (b.placement === null) return 'Trop loin';
  if (b.timing === null) return b.deltaTicks < 0 ? 'Trop tôt' : 'Trop tard';
  if (cause === 'ballChanged') return 'Ballon déjà joué';
  if (cause === 'blockMissed') return 'Contre manqué';
  return 'Ballon manqué';
}

/** Indice dominant quand une des deux notes est sous 0,6 ; null sinon (un deltaTicks nul compte comme positif). */
export function hintText(b: PressBreakdown): string | null {
  if (b.placement === null || b.timing === null) return null;
  if (Math.min(b.placement, b.timing) >= HINT_THRESHOLD) return null;
  if (b.placement <= b.timing) return 'Un peu loin';
  return (b.deltaTicks ?? 0) < 0 ? 'Un peu tôt' : 'Un peu tard';
}

/**
 * Texte de la carte du geste (Ruling 6) : il dépend du résultat, pas du palier. Un raté (whiff) donne toujours
 * sa cause. Une touche, y compris de palier « miss » (notée sous 0,3), donne l'indice dominant, ou rien si ses
 * deux notes sont bonnes.
 */
export function pressCauseText(
  view: { whiff: boolean; whiffCause: WhiffCause | null; breakdown: PressBreakdown },
): string | null {
  return view.whiff ? missReasonText(view.breakdown, view.whiffCause) : hintText(view.breakdown);
}

export function setEndText(winnerIsPlayerTeam: boolean): string {
  return winnerIsPlayerTeam ? 'Set pour votre équipe' : 'Set pour les adversaires';
}

export function matchEndText(playerWon: boolean): string {
  return playerWon ? 'Victoire !' : 'Défaite';
}

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Facile',
  normal: 'Normal',
  hard: 'Difficile',
};

export const FORMAT_LABELS: Record<MatchFormat, string> = {
  standard: 'Match standard (2 sets gagnants)',
  quick: 'Match rapide (1 set de 15)',
};

export const TEAM_SIZE_LABELS: Record<2 | 3, string> = {
  2: '2 contre 2',
  3: '3 contre 3',
};

/** Libellé du niveau des coéquipiers du menu : un coéquipier en 2 contre 2, deux en 3 contre 3. */
export function teammateLevelLabel(playersPerTeam: number): string {
  return playersPerTeam >= 3 ? 'Niveau des coéquipiers' : 'Niveau du coéquipier';
}

/** Menu : libellés du choix des équipes, du curseur de volume et de la mention de coupure (touche M). */
export const VOLUME_LABEL = 'Volume';
export const MUTED_LABEL = 'Coupé';
export const TEAMS_LABEL = 'Équipes';
