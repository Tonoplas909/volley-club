import { describe, expect, it } from 'vitest';
import { soundsFor } from '../../src/audio/sounds';
import type { SoundKind } from '../../src/audio/sounds';
import type { GameEvent, Gesture, TeamId } from '../../src/sim/types';

const BREAKDOWN = { placement: 1, timing: 1, distance: 0.2, deltaTicks: 0 };

function touch(gesture: Gesture, quality: number, dive = false): GameEvent {
  return dive
    ? { type: 'touch', playerId: 0, gesture, quality, tier: 'good', dive: true }
    : { type: 'touch', playerId: 0, gesture, quality, tier: 'good' };
}

/** La seule indication produite par un événement (échoue s'il n'y en a pas exactement une). */
function single(event: GameEvent, humanTeam: TeamId | null = 0) {
  const cues = soundsFor([event], humanTeam);
  expect(cues).toHaveLength(1);
  return cues[0]!;
}

describe('soundsFor : cas vides', () => {
  it('une liste vide ne donne aucun son', () => {
    expect(soundsFor([], 0)).toEqual([]);
    expect(soundsFor([], null)).toEqual([]);
  });

  it('un événement press seul ne donne aucun son', () => {
    const press: GameEvent = { type: 'press', playerId: 0, gesture: 'attack', quality: 0.7, breakdown: BREAKDOWN };
    expect(soundsFor([press], 0)).toEqual([]);
  });

  it('un press au milieu d\'autres événements est ignoré, sans décaler les autres', () => {
    const press: GameEvent = { type: 'press', playerId: 0, gesture: 'set', quality: null, breakdown: BREAKDOWN };
    const cues = soundsFor([{ type: 'dive', playerId: 1 }, press, { type: 'net', team: 0 }], 0);
    expect(cues.map((c) => c.kind)).toEqual(['dive', 'net']);
  });
});

describe('soundsFor : une ligne du tableau du § 4.2 par cas', () => {
  const cases: Array<{ name: string; event: GameEvent; kind: SoundKind; intensity: number }> = [
    { name: 'touch reception', event: touch('reception', 0.6), kind: 'bump', intensity: 0.6 },
    { name: 'touch set', event: touch('set', 0.3), kind: 'bump', intensity: 0.3 },
    { name: 'touch attack', event: touch('attack', 0.6), kind: 'spike', intensity: 0.5 + 0.5 * 0.6 },
    { name: 'touch serve', event: touch('serve', 0.9), kind: 'serve', intensity: 0.9 },
    { name: 'touch groundHit', event: touch('groundHit', 0.6), kind: 'groundHit', intensity: 0.8 * (0.5 + 0.5 * 0.6) },
    { name: 'touch block', event: touch('block', 0.4), kind: 'block', intensity: 0.4 },
    { name: 'touch avec dive (reception)', event: touch('reception', 0.5, true), kind: 'diveTouch', intensity: 0.5 },
    { name: 'whiff', event: { type: 'whiff', playerId: 0, gesture: 'attack' }, kind: 'whiff', intensity: 0.4 },
    { name: 'dive', event: { type: 'dive', playerId: 0 }, kind: 'dive', intensity: 0.6 },
    { name: 'net', event: { type: 'net', team: 1 }, kind: 'net', intensity: 0.7 },
    { name: 'setEnd', event: { type: 'setEnd', winner: 0 }, kind: 'setEnd', intensity: 1 },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const cue = single(c.event);
      expect(cue.kind).toBe(c.kind);
      expect(cue.intensity).toBeCloseTo(c.intensity, 10);
    });
  }

  it('une touche avec dive donne diveTouch quel que soit le geste', () => {
    const gestures: Gesture[] = ['serve', 'reception', 'set', 'attack', 'block', 'groundHit'];
    for (const g of gestures) {
      const cue = single(touch(g, 0.7, true));
      expect(cue.kind).toBe('diveTouch');
      expect(cue.intensity).toBeCloseTo(0.7, 10);
    }
  });

  it('la cause d\'un whiff ne change ni le son ni l\'intensité', () => {
    const plain = single({ type: 'whiff', playerId: 0, gesture: 'block' });
    const missed = single({ type: 'whiff', playerId: 0, gesture: 'block', cause: 'blockMissed' });
    const changed = single({ type: 'whiff', playerId: 0, gesture: 'attack', cause: 'ballChanged' });
    expect(missed).toEqual(plain);
    expect(changed).toEqual(plain);
  });
});

describe('soundsFor : intensités', () => {
  it('l\'intensité de spike vaut 0,5 à q = 0, 1 à q = 1, et croît strictement entre les deux', () => {
    const at = (q: number) => single(touch('attack', q)).intensity;
    expect(at(0)).toBeCloseTo(0.5, 10);
    expect(at(1)).toBeCloseTo(1, 10);
    const qs = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];
    for (let i = 1; i < qs.length; i += 1) {
      expect(at(qs[i]!)).toBeGreaterThan(at(qs[i - 1]!));
    }
  });

  it('l\'intensité de groundHit vaut 0,8 · (0,5 + 0,5 · q)', () => {
    for (const q of [0, 0.2, 0.5, 0.8, 1]) {
      expect(single(touch('groundHit', q)).intensity).toBeCloseTo(0.8 * (0.5 + 0.5 * q), 10);
    }
  });

  it('une frappe au sol est un peu plus douce qu\'une attaque de même qualité', () => {
    for (const q of [0, 0.5, 1]) {
      expect(single(touch('groundHit', q)).intensity).toBeLessThan(single(touch('attack', q)).intensity);
    }
  });

  it('les intensités sont toujours bornées à [0, 1], même pour une qualité hors bornes', () => {
    const gestures: Gesture[] = ['serve', 'reception', 'set', 'attack', 'block', 'groundHit'];
    for (const g of gestures) {
      for (const q of [-2, -0.1, 0, 1, 1.5, 7, Number.NaN, Number.POSITIVE_INFINITY]) {
        for (const dive of [false, true]) {
          const { intensity } = single(touch(g, q, dive));
          expect(intensity).toBeGreaterThanOrEqual(0);
          expect(intensity).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('soundsFor : point, fin de set et fin de match', () => {
  const point = (winner: TeamId): GameEvent => ({ type: 'point', winner, reason: 'landedIn' });
  const matchEnd = (winner: TeamId): GameEvent => ({ type: 'matchEnd', winner });

  it('un point gagné par l\'équipe de l\'humain donne pointWon (intensité 1)', () => {
    expect(single(point(0), 0)).toEqual({ kind: 'pointWon', intensity: 1 });
    expect(single(point(1), 1)).toEqual({ kind: 'pointWon', intensity: 1 });
  });

  it('un point perdu par l\'équipe de l\'humain donne pointLost (intensité 0,6)', () => {
    expect(single(point(1), 0)).toEqual({ kind: 'pointLost', intensity: 0.6 });
    expect(single(point(0), 1)).toEqual({ kind: 'pointLost', intensity: 0.6 });
  });

  it('sans humain (IA contre IA), un point donne pointLost', () => {
    expect(single(point(0), null).kind).toBe('pointLost');
    expect(single(point(1), null).kind).toBe('pointLost');
  });

  it('le motif du point ne change pas le son', () => {
    const reasons = ['landedIn', 'out', 'fourTouches', 'doubleTouch', 'antenna', 'serveFault', 'serveTimeout'] as const;
    for (const reason of reasons) {
      expect(single({ type: 'point', winner: 0, reason }, 0).kind).toBe('pointWon');
    }
  });

  it('une fin de match gagnée donne matchWon, perdue donne matchLost (intensité 1)', () => {
    expect(single(matchEnd(0), 0)).toEqual({ kind: 'matchWon', intensity: 1 });
    expect(single(matchEnd(1), 0)).toEqual({ kind: 'matchLost', intensity: 1 });
    expect(single(matchEnd(1), 1)).toEqual({ kind: 'matchWon', intensity: 1 });
  });

  it('sans humain (IA contre IA), une fin de match donne matchLost', () => {
    expect(single(matchEnd(0), null).kind).toBe('matchLost');
    expect(single(matchEnd(1), null).kind).toBe('matchLost');
  });

  it('la fin de set ne dépend pas de humanTeam', () => {
    for (const humanTeam of [0, 1, null] as const) {
      expect(single({ type: 'setEnd', winner: 1 }, humanTeam)).toEqual({ kind: 'setEnd', intensity: 1 });
    }
  });
});

describe('soundsFor : ordre et nombre', () => {
  it('un événement donne au plus une indication, dans l\'ordre des événements', () => {
    const events: GameEvent[] = [
      touch('serve', 0.8),
      { type: 'net', team: 0 },
      touch('reception', 0.5),
      { type: 'whiff', playerId: 2, gesture: 'attack' },
      { type: 'point', winner: 0, reason: 'landedIn' },
      { type: 'setEnd', winner: 0 },
      { type: 'matchEnd', winner: 0 },
    ];
    const cues = soundsFor(events, 0);
    expect(cues.map((c) => c.kind)).toEqual([
      'serve', 'net', 'bump', 'whiff', 'pointWon', 'setEnd', 'matchWon',
    ]);
  });

  it('ne modifie pas la liste reçue', () => {
    const events: GameEvent[] = [touch('attack', 0.5), { type: 'dive', playerId: 1 }];
    const copy = structuredClone(events);
    soundsFor(events, 0);
    expect(events).toEqual(copy);
  });
});
