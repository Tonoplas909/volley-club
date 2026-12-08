import { describe, expect, it } from 'vitest';
import type { PointReason, PressBreakdown } from '../../src/sim/types';
import {
  deviceKeyLabel, diveHintText, gestureLabel, hintText, matchEndText, missReasonText, pointReasonText,
  pressCauseText, setEndText, TEAM_SIZE_LABELS, teammateLevelLabel, tierBanner, tierText,
} from '../../src/ui/texts';

describe('pointReasonText', () => {
  it('contient le texte de la raison', () => {
    expect(pointReasonText('fourTouches', false)).toContain('Faute : 4 touches');
  });

  it('préfixe selon le vainqueur', () => {
    expect(pointReasonText('landedIn', true)).toBe('Votre équipe — Point !');
    expect(pointReasonText('landedIn', false)).toBe('Adversaires — Point !');
  });

  it('couvre toutes les raisons avec les textes du brief', () => {
    const expected: Record<PointReason, string> = {
      landedIn: 'Point !',
      out: 'Dehors',
      fourTouches: 'Faute : 4 touches',
      doubleTouch: 'Faute : double touche',
      antenna: 'Faute : antenne',
      serveFault: 'Service raté',
      serveTimeout: 'Faute : temps de service dépassé',
    };
    for (const [reason, text] of Object.entries(expected) as [PointReason, string][]) {
      expect(pointReasonText(reason, true)).toBe(`Votre équipe — ${text}`);
      expect(pointReasonText(reason, false)).toBe(`Adversaires — ${text}`);
    }
  });
});

describe('tierText', () => {
  it('traduit les quatre paliers', () => {
    expect(tierText('perfect')).toBe('Parfait');
    expect(tierText('good')).toBe('Bien');
    expect(tierText('ok')).toBe('Moyen');
    expect(tierText('miss')).toBe('Raté');
  });
});

describe('setEndText / matchEndText', () => {
  it('annonce le vainqueur du set', () => {
    expect(setEndText(true)).toBe('Set pour votre équipe');
    expect(setEndText(false)).toBe('Set pour les adversaires');
  });

  it('annonce victoire ou défaite', () => {
    expect(matchEndText(true)).toBe('Victoire !');
    expect(matchEndText(false)).toBe('Défaite');
  });
});

const bd = (b: Partial<PressBreakdown>): PressBreakdown => ({
  placement: 1, timing: 1, distance: 0, deltaTicks: 0, ...b,
});

describe('gestureLabel', () => {
  it('nomme chaque geste en majuscules', () => {
    expect(gestureLabel('reception', null)).toBe('RÉCEPTION');
    expect(gestureLabel('set', null)).toBe('PASSE');
    expect(gestureLabel('attack', null)).toBe('ATTAQUE');
    expect(gestureLabel('block', null)).toBe('CONTRE');
    expect(gestureLabel('groundHit', null)).toBe('FRAPPE AU SOL');
  });

  it('distingue les deux temps du service', () => {
    expect(gestureLabel('serve', 'toss')).toBe('SERVICE — lancer');
    expect(gestureLabel('serve', null)).toBe('SERVICE — lancer');
    expect(gestureLabel('serve', 'strike')).toBe('SERVICE — frapper !');
  });
});

describe('deviceKeyLabel', () => {
  it('donne la touche du périphérique', () => {
    expect(deviceKeyLabel('keyboard')).toBe('Espace');
    expect(deviceKeyLabel('gamepad')).toBe('A');
  });
});

describe('tierBanner', () => {
  it('donne le bandeau de chaque palier', () => {
    expect(tierBanner('perfect')).toBe('PARFAIT !');
    expect(tierBanner('good')).toBe('BIEN');
    expect(tierBanner('ok')).toBe('MOYEN');
    expect(tierBanner('miss')).toBe('RATÉ');
  });
});

describe('missReasonText', () => {
  it('ballon injouable en premier : deltaTicks nul, quoi que disent les autres champs', () => {
    expect(missReasonText(bd({ deltaTicks: null, placement: null, timing: null, distance: null }), null))
      .toBe('Ballon injouable');
    expect(missReasonText(bd({ deltaTicks: null }), 'ballChanged')).toBe('Ballon injouable');
  });

  it('trop loin quand le placement est nul, avant le timing et la cause', () => {
    expect(missReasonText(bd({ placement: null, timing: null, deltaTicks: -30 }), null)).toBe('Trop loin');
    expect(missReasonText(bd({ placement: null }), 'blockMissed')).toBe('Trop loin');
  });

  it('trop tôt / trop tard quand le timing est nul, selon le signe', () => {
    expect(missReasonText(bd({ placement: 0.8, timing: null, deltaTicks: 15 }), null)).toBe('Trop tard');
    expect(missReasonText(bd({ placement: 0.8, timing: null, deltaTicks: -15 }), null)).toBe('Trop tôt');
    expect(missReasonText(bd({ placement: 0.8, timing: null, deltaTicks: -15 }), 'ballChanged')).toBe('Trop tôt');
  });

  it('ballon déjà joué : tout est non nul et la simulation donne la cause ballChanged', () => {
    expect(missReasonText(bd({}), 'ballChanged')).toBe('Ballon déjà joué');
  });

  it('contre manqué : tout est non nul et la simulation donne la cause blockMissed', () => {
    expect(missReasonText(bd({}), 'blockMissed')).toBe('Contre manqué');
  });

  it('dernier recours défensif : tout est non nul et aucune cause, la chaîne n’est jamais vide', () => {
    expect(missReasonText(bd({}), null)).toBe('Ballon manqué');
  });
});

describe('hintText', () => {
  it('trop tôt / trop tard quand le timing est la note la plus basse', () => {
    expect(hintText(bd({ placement: 0.9, timing: 0.4, deltaTicks: -8 }))).toBe('Un peu tôt');
    expect(hintText(bd({ placement: 0.9, timing: 0.4, deltaTicks: 8 }))).toBe('Un peu tard');
  });

  it('un deltaTicks nul compte comme positif (un peu tard)', () => {
    expect(hintText(bd({ placement: 0.9, timing: 0.4, deltaTicks: null }))).toBe('Un peu tard');
  });

  it('un peu loin quand le placement est la note la plus basse (égalité comprise)', () => {
    expect(hintText(bd({ placement: 0.3, timing: 0.9, deltaTicks: 2 }))).toBe('Un peu loin');
    expect(hintText(bd({ placement: 0.4, timing: 0.4, deltaTicks: 2 }))).toBe('Un peu loin');
  });

  it('null si les deux notes sont à 0,6 ou plus, ou si une note est nulle', () => {
    expect(hintText(bd({ placement: 0.6, timing: 0.7 }))).toBeNull();
    expect(hintText(bd({ placement: null }))).toBeNull();
    expect(hintText(bd({ timing: null }))).toBeNull();
  });
});

describe('pressCauseText (le texte dépend du résultat, pas du palier)', () => {
  it('un raté (whiff) affiche toujours une cause', () => {
    expect(pressCauseText({ whiff: true, whiffCause: 'blockMissed', breakdown: bd({}) })).toBe('Contre manqué');
    expect(pressCauseText({ whiff: true, whiffCause: null, breakdown: bd({ placement: null }) })).toBe('Trop loin');
  });

  it('une touche affiche l’indice, y compris au palier miss (note sous 0,3)', () => {
    expect(pressCauseText({ whiff: false, whiffCause: null, breakdown: bd({ placement: 0.2, timing: 0.9, deltaTicks: 1 }) }))
      .toBe('Un peu loin');
    expect(pressCauseText({ whiff: false, whiffCause: null, breakdown: bd({}) })).toBeNull();
  });
});

describe('diveHintText', () => {
  it('donne la touche selon le périphérique', () => {
    expect(diveHintText('keyboard')).toBe('PLONGEON — Maj');
    expect(diveHintText('gamepad')).toBe('PLONGEON — B');
  });
});

describe('TEAM_SIZE_LABELS / teammateLevelLabel (menu, spec § 3.6)', () => {
  it('nomme les deux tailles d’équipe', () => {
    expect(TEAM_SIZE_LABELS[2]).toBe('2 contre 2');
    expect(TEAM_SIZE_LABELS[3]).toBe('3 contre 3');
  });

  it('le libellé du niveau des coéquipiers suit la taille de l’équipe', () => {
    expect(teammateLevelLabel(2)).toBe('Niveau du coéquipier');
    expect(teammateLevelLabel(3)).toBe('Niveau des coéquipiers');
  });
});
