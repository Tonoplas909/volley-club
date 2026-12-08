import { TUNING } from '../sim/tuning';
import type { PressBreakdown, QualityTier, WhiffCause } from '../sim/types';
import { DIVE_TAG, pressCauseText, tierBanner } from './texts';

export type LastPressView = {
  /** Palier de l'événement `touch` (ou `miss` pour un `whiff`). */
  tier: QualityTier;
  /** Détail du jugement, tel que la simulation l'a émis dans l'événement `press` ; champs nuls pour un plongeon. */
  breakdown: PressBreakdown;
  /** Le résultat est un raté (`whiff`) : le texte de la cause en dépend, pas du palier (Ruling 6). */
  whiff: boolean;
  /** Cause portée par le `whiff` de la simulation (ballon déjà joué, contre manqué), sinon null. */
  whiffCause: WhiffCause | null;
  /** Touche ou raté en plongeon : pas de barres ni de cause (la réception d'urgence n'a pas de `press`). */
  dive: boolean;
  /** Temps de jeu de la carte, en secondes (`Session.gameTime`) : il n'avance pas pendant la pause. */
  at: number;
};

export interface PressCard {
  update(lastPress: LastPressView | null, now: number): void;
  dispose(): void;
}

const TIERS: readonly QualityTier[] = ['perfect', 'good', 'ok', 'miss'];

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function percent(score: number | null): number {
  return score === null ? 0 : Math.round(Math.max(0, Math.min(1, score)) * 100);
}

function bar(name: string): { row: HTMLElement; fill: HTMLElement; value: HTMLElement } {
  const row = document.createElement('div');
  row.className = 'bar-row';
  const label = document.createElement('span');
  label.className = 'bar-name';
  label.textContent = name;
  const track = document.createElement('div');
  track.className = 'bar-track';
  const fill = document.createElement('div');
  fill.className = 'bar-fill';
  track.append(fill);
  const value = document.createElement('span');
  value.className = 'bar-value';
  row.append(label, track, value);
  return { row, fill, value };
}

/**
 * Carte du dernier geste (spec § 3.2), visible `feedbackSeconds` après l'appui, en temps de jeu : `now` et
 * `lastPress.at` sont des `Session.gameTime`, donc la carte ne s'efface pas pendant la pause.
 */
export function createPressCard(root: HTMLElement): PressCard {
  const card = document.createElement('div');
  card.className = 'press-card';
  card.hidden = true;
  const tierEl = document.createElement('div');
  tierEl.className = 'press-tier';
  const diveTag = document.createElement('div');
  diveTag.className = 'press-dive';
  diveTag.textContent = DIVE_TAG;
  diveTag.hidden = true;
  const placement = bar('Placement');
  const timing = bar('Timing');
  const cause = document.createElement('div');
  cause.className = 'press-cause';
  card.append(tierEl, diveTag, placement.row, timing.row, cause);
  root.append(card);

  let shownAt: number | null = null;

  return {
    update(lastPress, now): void {
      if (lastPress === null || now - lastPress.at >= TUNING.fx.feedbackSeconds) {
        card.hidden = true;
        shownAt = null;
        return;
      }
      card.hidden = false;
      const { tier, breakdown, dive } = lastPress;
      setText(tierEl, tierBanner(tier));
      for (const t of TIERS) card.classList.toggle(`tier-${t}`, t === tier);
      diveTag.hidden = !dive;
      placement.row.hidden = dive;
      timing.row.hidden = dive;
      if (dive) {
        cause.hidden = true;
      } else {
        const p = percent(breakdown.placement);
        const t = percent(breakdown.timing);
        placement.fill.style.width = `${p}%`;
        timing.fill.style.width = `${t}%`;
        setText(placement.value, `${p} %`);
        setText(timing.value, `${t} %`);
        const text = pressCauseText(lastPress);
        cause.hidden = text === null;
        setText(cause, text ?? '');
      }
      // Rejoue l'animation d'entrée à chaque nouvel appui.
      if (shownAt !== lastPress.at) {
        shownAt = lastPress.at;
        card.classList.remove('pop');
        void card.offsetWidth;
        card.classList.add('pop');
      }
    },
    dispose(): void {
      card.remove();
    },
  };
}
