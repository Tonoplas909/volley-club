import { afterEach, describe, expect, it, vi } from 'vitest';
import { aimPointFromView, initialView, NO_LOOK, screenToWorld, type LookInput } from '../src/camera/view';
import {
  advanceFrame, DIVE_BREAKDOWN, forwardAim, NEUTRAL_FX, newSession, type FrameOutput, type Session,
} from '../src/frame';
import type { InputFrame } from '../src/input/input';
import { MAX_FRAME_DT, STEP_DT } from '../src/loop';
import { launchTo, positionAt, secondsSince } from '../src/sim/ball';
import { currentServerId } from '../src/sim/court';
import { createInitialState, NEUTRAL_COMMAND, step } from '../src/sim/simulation';
import { jumpHeightFor } from '../src/sim/player';
import {
  attackContactHeight, attackFlightTime, contactPoint, evaluatePress, gestureFor, idealPressTick, netClearingDepth,
} from '../src/sim/touch';
import { TUNING } from '../src/sim/tuning';
import type {
  Command, GameEvent, GameState, Gesture, MatchConfig, MatchPhase, PressBreakdown, Vec2,
} from '../src/sim/types';
import { applyMagnetism } from '../src/ui/assist';
import { humansBallGesture } from '../src/ui/overlay';
import { hintText, missReasonText, pressCauseText } from '../src/ui/texts';

// step enveloppé (appelle l'original) pour relever les commandes que frame.ts lui transmet.
vi.mock('../src/sim/simulation', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/sim/simulation')>();
  return { ...original, step: vi.fn(original.step) };
});

const HUMAN = 0;

function config(seed: number): MatchConfig {
  return {
    format: 'standard', playersPerTeam: 2, humanPlayerId: HUMAN,
    difficulty: { teammate: 'normal', opponents: 'normal' }, assistZone: false, seed,
  };
}

/** Premier seed où l'humain sert le premier point. */
function humanServesSeed(): number {
  for (let seed = 1; seed < 100; seed++) {
    const s = createInitialState(config(seed));
    if (s.score.servingTeam === 0 && currentServerId(s) === HUMAN) return seed;
  }
  throw new Error('aucun seed où l’humain sert');
}

function input(command: Partial<Command> = {}, extra: Partial<InputFrame> = {}): InputFrame {
  return {
    command: { ...NEUTRAL_COMMAND, ...command },
    pausePressed: false, debugPressed: false, device: 'keyboard', look: NO_LOOK, actionHeld: false, ...extra,
  };
}
const press = (): InputFrame => input({ actionPressed: true });

const OPTIONS = { magnet: true, reducedMotion: false };

/** Session arrivée au service de l'humain, ballon tenu. */
function atHumanServe(): { s: Session; now: number } {
  const s = newSession(config(humanServesSeed()), OPTIONS);
  let now = 0;
  while (s.curr.phase !== 'serve') {
    now += 0.25;
    advanceFrame(s, input(), 0.25, now);
  }
  expect(s.curr.ball.mode).toBe('held');
  return { s, now };
}

/** Lance le ballon (1er appui du service), en une frame d'un step. */
function toss(s: Session, now: number): number {
  advanceFrame(s, press(), STEP_DT * 1.5, now + STEP_DT * 1.5);
  expect(s.curr.ball.mode).toBe('flying');
  return now + STEP_DT * 1.5;
}

const R = TUNING.ball.radius;

/**
 * Échange en cours : passe du coéquipier (3e touche à venir, ballon de l'humain), humain immobile
 * sous le point de frappe. `flight` : durée du vol de la passe (s), pour garder l'attaque attendue longtemps.
 */
function attackSession(flight = 3.5, tick = 10): Session {
  const s = newSession(config(1), { magnet: false, reducedMotion: false });
  const traj = launchTo({ x: 1, y: 2, z: -3 }, { x: -1, y: R, z: -1 }, flight, 0);
  const base: GameState = {
    ...s.curr, tick, phase: 'rally', phaseStartTick: 0,
    ball: {
      mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, tick)),
      lastTouch: { playerId: 1, team: 0, gesture: 'set', tick: 0 },
    },
    rally: { touchingTeam: 0, touches: 2, lastToucherId: 1, firstToucherId: null },
    events: [],
  };
  const hit = contactPoint(base, HUMAN, 'attack')!;
  const placed: GameState = {
    ...base,
    players: base.players.map((p) => (p.id === HUMAN
      ? { ...p, pos: { x: hit.x, y: 0, z: hit.z }, vel: { x: 0, z: 0 } }
      : p)),
  };
  s.curr = placed;
  s.prev = placed;
  expect(humansBallGesture(placed, HUMAN, NEUTRAL_COMMAND)).toBe('attack');
  return s;
}

/** Échange en cours : attaque adverse qui descend sur l'humain (réception attendue). */
function receptionSession(): Session {
  const s = newSession(config(1), { magnet: false, reducedMotion: false });
  const traj = launchTo({ x: 1, y: 3, z: 1 }, { x: -2, y: R, z: -5 }, 1.2, 0);
  const base: GameState = {
    ...s.curr, tick: 10, phase: 'rally', phaseStartTick: 0,
    ball: {
      mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, 10)),
      lastTouch: { playerId: 3, team: 1, gesture: 'attack', tick: 0 },
    },
    rally: { touchingTeam: 1, touches: 3, lastToucherId: 3, firstToucherId: null },
    events: [],
  };
  const contact = contactPoint(base, HUMAN, 'reception')!;
  const placed: GameState = {
    ...base,
    players: base.players.map((p) => (p.id === HUMAN
      ? { ...p, pos: { x: contact.x, y: 0, z: contact.z - 1 }, vel: { x: 0, z: 0 } }
      : p)),
  };
  s.curr = placed;
  s.prev = placed;
  expect(humansBallGesture(placed, HUMAN, NEUTRAL_COMMAND)).toBe('reception');
  return s;
}

/**
 * Échange en cours : le coéquipier adverse a joué sa 2e touche, le joueur 3 va attaquer, l'humain attend au
 * filet (contre attendu). Les IA sont inertes : personne n'attaque, le ballon retombe dans le camp adverse.
 */
function blockSession(): Session {
  const s = newSession(config(1), { magnet: false, reducedMotion: false });
  s.brains = s.brains.map(() => null);
  const traj = launchTo({ x: -2, y: 0.8, z: 5 }, { x: 0.5, y: R, z: 1 }, 2.0, 0);
  const base: GameState = {
    ...s.curr, tick: 10, phase: 'rally', phaseStartTick: 0,
    ball: {
      mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, 10)),
      lastTouch: { playerId: 2, team: 1, gesture: 'set', tick: 0 },
    },
    rally: { touchingTeam: 1, touches: 2, lastToucherId: 2, firstToucherId: 2 },
    events: [],
  };
  const placed: GameState = {
    ...base,
    players: base.players.map((p) => {
      if (p.id === HUMAN) return { ...p, pos: { x: 0.5, y: 0, z: -1 }, vel: { x: 0, z: 0 } };
      return p.id === 3 ? { ...p, pos: { x: 0.5, y: 0, z: 1 }, vel: { x: 0, z: 0 } } : p;
    }),
  };
  s.curr = placed;
  s.prev = placed;
  expect(gestureFor(placed, HUMAN, { ...NEUTRAL_COMMAND, actionPressed: true })).toBe('block');
  return s;
}

const attackTouch: GameEvent = { type: 'touch', playerId: 3, gesture: 'attack', quality: 0.5, tier: 'good' };
const perfectAttack: GameEvent = { type: 'touch', playerId: 3, gesture: 'attack', quality: 1, tier: 'perfect' };

const humanEvents = (events: readonly GameEvent[]) =>
  events.filter((e) => (e.type === 'touch' || e.type === 'whiff') && e.playerId === HUMAN);

describe('advanceFrame : gel et pause (point de vigilance 1)', () => {
  it('pause de 10 frames de 1 s pendant un gel : aucun step, le gel reprend avec son reste', () => {
    const { s, now: t0 } = atHumanServe();
    let now = t0;
    s.fx.onEvents([attackTouch], s.curr); // gel de 140 ms
    const tick0 = s.curr.tick;

    now += 0.05;
    expect(advanceFrame(s, input(), 0.05, now).overlay.fx.timeScale).toBe(0); // reste 90 ms

    now += 0.016;
    let out = advanceFrame(s, input({}, { pausePressed: true }), 0.016, now);
    expect(s.paused).toBe(true);
    for (let i = 0; i < 10; i++) {
      now += 1;
      out = advanceFrame(s, input(), 1, now);
      expect(out.overlay.fx).toEqual({ timeScale: 0, shake: { x: 0, y: 0 }, flash: 0, shockwaves: [] });
      expect(out.hud.paused).toBe(true);
    }
    expect(s.curr.tick).toBe(tick0);

    now += 0.016;
    out = advanceFrame(s, input({}, { pausePressed: true }), 0.016, now);
    expect(s.paused).toBe(false);
    // La frame de reprise consomme 16 ms : il reste du gel, donc toujours aucun step.
    expect(out.overlay.fx.timeScale).toBe(0);
    expect(s.curr.tick).toBe(tick0);
    now += 0.05;
    out = advanceFrame(s, input(), 0.05, now);
    expect(out.overlay.fx.timeScale).toBe(0);
    expect(s.curr.tick).toBe(tick0);
    // 90 − 16 − 50 = 24 ms de gel restant : la frame suivante de 50 ms finit le gel.
    now += 0.05;
    out = advanceFrame(s, input(), 0.05, now);
    expect(out.overlay.fx.timeScale).toBe(1);
    now += 0.05;
    advanceFrame(s, input(), 0.05, now);
    expect(s.curr.tick).toBeGreaterThan(tick0);
  });
});

describe('advanceFrame : ralenti debug', () => {
  it('le facteur 0,25 de F1 est transmis au rendu via overlay.fx.timeScale', () => {
    const s = newSession(config(1), OPTIONS);
    expect(advanceFrame(s, input(), 0.016, 0.016).overlay.fx.timeScale).toBe(1);
    const out = advanceFrame(s, input({}, { debugPressed: true }), 0.016, 0.032);
    expect(out.overlay.fx.timeScale).toBeCloseTo(0.25);
    expect(advanceFrame(s, input({}, { debugPressed: true }), 0.016, 0.048).overlay.fx.timeScale).toBe(1);
  });
});

describe('advanceFrame : nouveau match (point de vigilance 2)', () => {
  it('« Rejouer » pendant un ralenti : la première frame est à vitesse normale, sans vibration', () => {
    const { s, now } = atHumanServe();
    s.fx.onEvents([perfectAttack], s.curr);
    advanceFrame(s, input(), 0.2, now + 0.2); // gel fini, ralenti et vibration en cours
    const during = advanceFrame(s, input(), 0.016, now + 0.216).overlay.fx;
    expect(during.timeScale).toBeLessThan(1);

    const replay = newSession({ ...s.config, seed: s.config.seed + 1 }, OPTIONS);
    const first = advanceFrame(replay, input(), 0.016, now + 0.232);
    expect(first.overlay.fx.timeScale).toBe(1);
    expect(first.overlay.fx.shake).toEqual({ x: 0, y: 0 });
    expect(first.hud.lastPress).toBeNull();
  });
});

describe('advanceFrame : appuis pendant un gel (spec § 8 point 2)', () => {
  it('un appui pendant le gel est joué une seule fois, au premier step qui suit', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    s.fx.onEvents([attackTouch], s.curr); // gel de 140 ms

    now += 0.01;
    let out = advanceFrame(s, press(), 0.01, now);
    expect(out.overlay.fx.timeScale).toBe(0);
    const tickAtPress = s.curr.tick;

    const seen: { tick: number; events: GameEvent[] }[] = [];
    for (let i = 0; i < 20; i++) {
      now += 0.02;
      const before = s.curr.tick;
      out = advanceFrame(s, input(), 0.02, now);
      const mine = humanEvents(out.overlay.events);
      if (mine.length > 0) seen.push({ tick: before, events: mine });
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]!.events).toHaveLength(1);
    // Joué au premier step après le gel : aucun step n'avait eu lieu depuis l'appui.
    expect(seen[0]!.tick).toBe(tickAtPress);
  });
});

describe('advanceFrame : verrou du plongeon', () => {
  /** Commandes de l'humain reçues par step, dans l'ordre des steps joués. */
  function humanDiveFlags(from: number): boolean[] {
    return vi.mocked(step).mock.calls.slice(from).map(([, commands]) => commands[HUMAN]!.divePressed);
  }

  it('un appui Plongeon pendant le gel est transmis à step exactement une fois, au premier step après le gel', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    s.fx.onEvents([attackTouch], s.curr); // gel de 140 ms
    const calls = vi.mocked(step).mock.calls.length;

    now += 0.01;
    const out = advanceFrame(s, input({ divePressed: true }), 0.01, now);
    expect(out.overlay.fx.timeScale).toBe(0);
    expect(humanDiveFlags(calls)).toEqual([]); // gel : aucun step

    for (let i = 0; i < 20; i++) {
      now += 0.02;
      advanceFrame(s, input(), 0.02, now);
    }
    const flags = humanDiveFlags(calls);
    expect(flags.length).toBeGreaterThan(1);
    expect(flags[0]).toBe(true);
    expect(flags.slice(1).every((f) => !f)).toBe(true);
  });

  it('un appui maintenu à chaque frame sans front n’est joué qu’une fois par appui reçu', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    const calls = vi.mocked(step).mock.calls.length;
    now += STEP_DT * 1.5;
    advanceFrame(s, input({ divePressed: true }), STEP_DT * 1.5, now);
    now += STEP_DT * 1.5;
    advanceFrame(s, input(), STEP_DT * 1.5, now);
    expect(humanDiveFlags(calls).filter(Boolean)).toHaveLength(1);
  });

  it('en pause, le verrou est remis à false', () => {
    const { s, now } = atHumanServe();
    s.diveLatch = true;
    advanceFrame(s, input({}, { pausePressed: true }), 0.016, now + 0.016);
    expect(s.paused).toBe(true);
    expect(s.diveLatch).toBe(false);
  });
});

describe('advanceFrame : aimantation', () => {
  const R = TUNING.ball.radius;
  /** Attaque adverse qui descend vers l'humain, en échange ; l'humain à 1 m derrière le contact. */
  function rallyFixture(s: Session): GameState {
    const traj = launchTo({ x: 1, y: 3, z: 1 }, { x: -2, y: R, z: -5 }, 1.2, 0);
    const tick = 10;
    const base: GameState = {
      ...s.curr,
      tick,
      phase: 'rally',
      phaseStartTick: 0,
      ball: {
        mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, tick)),
        lastTouch: { playerId: 3, team: 1, gesture: 'attack', tick: 0 },
      },
      rally: { touchingTeam: 1, touches: 3, lastToucherId: 3, firstToucherId: null },
      events: [],
    };
    const contact = contactPoint(base, HUMAN, 'reception')!;
    return {
      ...base,
      players: base.players.map((p) => (p.id === HUMAN
        ? { ...p, pos: { x: contact.x, y: 0, z: contact.z - 1 }, vel: { x: 0, z: 0 } }
        : p)),
    };
  }
  const move: Vec2 = { x: 0.3, z: 0 };

  function humanAfterOneStep(magnet: boolean): { pos: Vec2; fixture: GameState } {
    const s = newSession(config(1), { magnet, reducedMotion: false });
    const fixture = rallyFixture(s);
    s.curr = fixture;
    s.prev = fixture;
    advanceFrame(s, input({ move }), STEP_DT * 1.5, 1);
    const h = s.curr.players.find((p) => p.id === HUMAN)!;
    return { pos: { x: h.pos.x, z: h.pos.z }, fixture };
  }

  it('aimantation désactivée : la commande de l’humain passée à step est identique à l’entrée', () => {
    const { pos, fixture } = humanAfterOneStep(false);
    const raw: Command = { ...NEUTRAL_COMMAND, move };
    // Le cas de test est bien un cas où l'aimantation modifierait la commande.
    expect(applyMagnetism(fixture, HUMAN, raw)).not.toEqual(raw);
    const expected = step(fixture, fixture.players.map((p) => (p.id === HUMAN ? raw : NEUTRAL_COMMAND)))
      .players.find((p) => p.id === HUMAN)!;
    expect(pos.x).toBeCloseTo(expected.pos.x, 12);
    expect(pos.z).toBeCloseTo(expected.pos.z, 12);
  });

  it('aimantation activée : la commande de l’humain est aimantée', () => {
    const { pos, fixture } = humanAfterOneStep(true);
    const magnetized = applyMagnetism(fixture, HUMAN, { ...NEUTRAL_COMMAND, move });
    const expected = step(fixture, fixture.players.map((p) => (p.id === HUMAN ? magnetized : NEUTRAL_COMMAND)))
      .players.find((p) => p.id === HUMAN)!;
    expect(pos.x).toBeCloseTo(expected.pos.x, 12);
    expect(pos.z).toBeCloseTo(expected.pos.z, 12);
  });
});

describe('advanceFrame : lastPress', () => {
  it('un raté trop tôt de l’humain donne le palier miss et la cause « Trop tôt »', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    now += STEP_DT * 1.5;
    const out = advanceFrame(s, press(), STEP_DT * 1.5, now); // frappe juste après le lancer
    expect(humanEvents(out.overlay.events)).toEqual([{ type: 'whiff', playerId: HUMAN, gesture: 'serve' }]);
    const last = out.hud.lastPress;
    expect(last).not.toBeNull();
    expect(last!.tier).toBe('miss');
    expect(last!.whiff).toBe(true);
    expect(last!.whiffCause).toBeNull();
    expect(missReasonText(last!.breakdown, last!.whiffCause)).toBe('Trop tôt');
    expect(last!.at).toBe(s.gameTime);
    expect(out.hud.now).toBe(s.gameTime);
  });

  it('le geste attendu du service passe de « lancer » à « frapper »', () => {
    const { s, now: t0 } = atHumanServe();
    expect(advanceFrame(s, input(), 0.001, t0 + 0.001).hud.expected)
      .toEqual({ gesture: 'serve', inReach: true, servePhase: 'toss' });
    const now = toss(s, t0 + 0.001);
    expect(advanceFrame(s, input(), 0.001, now + 0.001).hud.expected)
      .toEqual({ gesture: 'serve', inReach: true, servePhase: 'strike' });
  });
});

describe('advanceFrame : plongeon (carte du geste, jauge, invitation)', () => {
  const R = TUNING.ball.radius;

  /** Attaque adverse dans le couloir de l'humain, `lead` ticks avant l'instant idéal, humain à `d` m derrière le contact. */
  function diveFixture(s: Session, d: number, lead: number): GameState {
    const traj = launchTo({ x: 1, y: 3, z: 1 }, { x: -2, y: R, z: -5 }, 1.2, 0);
    const base: GameState = {
      ...s.curr,
      tick: 10,
      phase: 'rally',
      phaseStartTick: 0,
      ball: {
        mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, 10)),
        lastTouch: { playerId: 3, team: 1, gesture: 'attack', tick: 0 },
      },
      rally: { touchingTeam: 1, touches: 3, lastToucherId: 3, firstToucherId: null },
      events: [],
    };
    const contact = contactPoint(base, HUMAN, 'reception')!;
    const ideal = idealPressTick(base, HUMAN, 'reception')!;
    const at = ideal - lead;
    return {
      ...base,
      tick: at,
      ball: { ...base.ball, pos: positionAt(traj, secondsSince(traj, at)) },
      players: base.players.map((p) => (p.id === HUMAN
        ? { ...p, pos: { x: contact.x, y: 0, z: contact.z - d }, vel: { x: 0, z: 0 } }
        : p)),
    };
  }

  /** Joue des frames d'un step ; Plongeon appuyé à la première. Renvoie la dernière sortie. */
  function diveAndPlay(d: number) {
    const s = newSession(config(1), { magnet: false, reducedMotion: false });
    const fixture = diveFixture(s, d, 20);
    s.curr = fixture;
    s.prev = fixture;
    const before = advanceFrame(s, input({}), 0.0001, 0.5); // vue avant l'appui
    let now = 1;
    let out = advanceFrame(s, input({ divePressed: true }), STEP_DT * 1.01, now);
    for (let i = 0; i < 120 && out.hud.lastPress === null; i++) {
      now += STEP_DT * 1.01;
      out = advanceFrame(s, input(), STEP_DT * 1.01, now);
    }
    return { s, before, out };
  }

  it('invitation avant l\'appui, puis jauge vide juste après le départ', () => {
    const { before, s } = diveAndPlay(2.2);
    expect(before.hud.diveHint).toBe(true);
    expect(before.hud.diveReadiness).toBe(1);
    expect(s.curr.players[HUMAN]!.diveReadyTick).toBeGreaterThan(s.curr.tick);
  });

  it('une touche de plongeon de l\'humain donne lastPress.dive === true', () => {
    const { out } = diveAndPlay(2.2);
    const last = out.hud.lastPress;
    expect(last).not.toBeNull();
    expect(last!.dive).toBe(true);
    expect(last!.whiff).toBe(false);
    expect(last!.breakdown).toEqual(DIVE_BREAKDOWN);
    expect(last!.tier).not.toBe('miss');
    expect(out.hud.diveHint).toBe(false); // plongeon en cours : plus d'invitation
    expect(out.hud.diveReadiness).toBeLessThan(1);
  });

  it('un plongeon raté (ballon hors de portée) est aussi reconnu comme un plongeon', () => {
    const { out } = diveAndPlay(4.6);
    const last = out.hud.lastPress;
    expect(last).not.toBeNull();
    expect(last!.dive).toBe(true);
    expect(last!.whiff).toBe(true);
    expect(last!.whiffCause).toBeNull();
    expect(last!.breakdown).toEqual(DIVE_BREAKDOWN);
    expect(last!.tier).toBe('miss');
  });

  it('un appui Action ordinaire donne lastPress.dive === false', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    now += STEP_DT * 1.5;
    const out = advanceFrame(s, press(), STEP_DT * 1.5, now);
    expect(out.hud.lastPress!.dive).toBe(false);
  });
});

describe('advanceFrame : commandes relatives à la caméra', () => {
  const R = TUNING.ball.radius;
  const look = (extra: Partial<LookInput>): LookInput => ({ ...NO_LOOK, ...extra });
  /** Commandes de l'humain reçues par step depuis l'appel `from`. */
  const humanCommands = (from: number): Command[] =>
    vi.mocked(step).mock.calls.slice(from).map(([, commands]) => commands[HUMAN]!);

  /** Session au milieu d'un échange (attaque adverse qui descend), humain à 1 m du point de contact, côté −x. */
  function rallySession(yaw: number): { s: Session; contact: Vec2 } {
    const s = newSession(config(1), OPTIONS);
    const traj = launchTo({ x: 1, y: 3, z: 1 }, { x: -2, y: R, z: -5 }, 1.2, 0);
    const base: GameState = {
      ...s.curr, tick: 10, phase: 'rally', phaseStartTick: 0,
      ball: {
        mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, 10)),
        lastTouch: { playerId: 3, team: 1, gesture: 'attack', tick: 0 },
      },
      rally: { touchingTeam: 1, touches: 3, lastToucherId: 3, firstToucherId: null },
      events: [],
    };
    const contact = contactPoint(base, HUMAN, 'reception')!;
    const fixture: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === HUMAN
        ? { ...p, pos: { x: contact.x - 1, y: 0, z: contact.z }, vel: { x: 0, z: 0 } }
        : p)),
    };
    s.curr = fixture;
    s.prev = fixture;
    s.view = { yaw, pitch: 0.2 };
    return { s, contact };
  }

  it('newSession : la vue repart face au filet (initialView de l’équipe de l’humain)', () => {
    expect(newSession(config(1), OPTIONS).view).toEqual(initialView(0));
    const team1 = newSession({ ...config(1), humanPlayerId: 2 }, OPTIONS);
    expect(team1.view).toEqual(initialView(1));
    const noHuman = newSession({ ...config(1), humanPlayerId: null }, OPTIONS);
    expect(noHuman.view).toEqual(initialView(0));
  });

  it('un nouveau match remet la vue face au filet, même si l’ancienne était tournée', () => {
    const old = newSession(config(1), OPTIONS);
    old.view = { yaw: 2, pitch: 0.5 };
    expect(newSession(old.config, OPTIONS).view).toEqual(initialView(0));
  });

  it('yaw −π/2 et move (0, 1) : move et aim passés à step valent (−1, 0) (critère 2)', () => {
    const s = newSession(config(1), OPTIONS);
    s.view = { yaw: -Math.PI / 2, pitch: 0.2 };
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input({ move: { x: 0, z: 1 }, aim: { x: 0, z: 1 } }), STEP_DT * 1.5, 1);
    const [cmd] = humanCommands(calls);
    expect(cmd!.move.x).toBeCloseTo(-1, 12);
    expect(cmd!.move.z).toBeCloseTo(0, 12);
    expect(cmd!.aim.x).toBeCloseTo(-1, 12);
    expect(cmd!.aim.z).toBeCloseTo(0, 12);
  });

  it('yaw 0 : la commande passée à step est identique à l’entrée (non-régression)', () => {
    const s = newSession(config(1), { magnet: false, reducedMotion: false });
    expect(s.view.yaw).toBe(0);
    const raw = { move: { x: 0.3, z: -0.6 }, aim: { x: -0.5, z: 0.8 } };
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input(raw), STEP_DT * 1.5, 1);
    const [cmd] = humanCommands(calls);
    expect(cmd).toEqual({ ...NEUTRAL_COMMAND, ...raw });
  });

  it('l’aimantation s’applique après la conversion : move = 0, attraction vers le ballon dans le repère du terrain', () => {
    const { s } = rallySession(-Math.PI / 2);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input({}), STEP_DT * 1.5, 1);
    const [cmd] = humanCommands(calls);
    // Le point de contact est à +x de l'humain : l'attraction pointe vers +x du terrain, quelle que soit la vue.
    expect(cmd!.move.x).toBeGreaterThan(0.1);
    expect(Math.abs(cmd!.move.z)).toBeLessThan(0.05);
  });

  it('l’aimantation reçoit la commande déjà convertie (move non nul)', () => {
    const yaw = -Math.PI / 2;
    const { s } = rallySession(yaw);
    const fixture = s.curr;
    const screenMove: Vec2 = { x: 0, z: 0.3 }; // « avant » à l'écran = −x du terrain : s'éloigne du ballon
    const rightWorld = { x: 0.3, z: 0 }; // ce que donnerait une conversion absente ou en sens inverse
    expect(applyMagnetism(fixture, HUMAN, { ...NEUTRAL_COMMAND, move: rightWorld }).move).not.toEqual(rightWorld);
    const converted = { ...NEUTRAL_COMMAND, move: screenToWorld(screenMove, yaw) };
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input({ move: screenMove }), STEP_DT * 1.5, 1);
    const [cmd] = humanCommands(calls);
    const expected = applyMagnetism(fixture, HUMAN, converted);
    expect(cmd!.move.x).toBeCloseTo(expected.move.x, 12);
    expect(cmd!.move.z).toBeCloseTo(expected.move.z, 12);
  });

  it('pause : look est ignoré, avant comme après la reprise', () => {
    const s = newSession(config(1), OPTIONS);
    const before = { ...s.view };
    advanceFrame(s, input({}, { pausePressed: true, look: look({ mouseDx: 500 }) }), 0.016, 1);
    expect(s.paused).toBe(true);
    expect(s.view).toEqual(before);
    advanceFrame(s, input({}, { look: look({ mouseDx: 500, keys: 1 }) }), 0.016, 1.016);
    expect(s.view).toEqual(before);
    advanceFrame(s, input({}, { pausePressed: true }), 0.016, 1.032);
    expect(s.paused).toBe(false);
    expect(s.view).toEqual(before);
  });

  it('gel : look fait tourner la vue en temps réel, sans step', () => {
    const { s, now: t0 } = atHumanServe();
    s.fx.onEvents([attackTouch], s.curr); // gel de 140 ms
    const tick0 = s.curr.tick;
    const yaw0 = s.view.yaw;
    const out = advanceFrame(s, input({}, { look: look({ keys: 1 }) }), 0.05, t0 + 0.05);
    expect(out.overlay.fx.timeScale).toBe(0);
    expect(s.curr.tick).toBe(tick0);
    expect(s.view.yaw).toBeCloseTo(yaw0 - TUNING.camera.keySpeed * 0.05, 12);
    expect(out.overlay.view).toBe(s.view);
  });

  it('un dt de frame énorme (onglet figé) ne fait pas tourner la vue plus que MAX_FRAME_DT', () => {
    const s = newSession(config(1), OPTIONS);
    advanceFrame(s, input({}, { look: look({ keys: 1 }) }), 30, 30);
    expect(s.view.yaw).toBeCloseTo(-TUNING.camera.keySpeed * MAX_FRAME_DT, 12);
  });

  it('vigilance 3 : yaw π/4 et « avant » (0, 1) → visée ≈ (0,707, 0,707), donc 2e touche = passe et non attaque', () => {
    // Équipe 0, 2e touche : balle haute près du filet, humain sous le point de contact.
    const s = newSession(config(1), { magnet: false, reducedMotion: false });
    const traj = launchTo({ x: 0, y: 3.2, z: -2.5 }, { x: 0, y: R, z: -1 }, 1.4, 0);
    const tick = 20;
    const base: GameState = {
      ...s.curr, tick, phase: 'rally', phaseStartTick: 0,
      ball: {
        mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, tick)),
        lastTouch: { playerId: 1, team: 0, gesture: 'reception', tick: 5 },
      },
      rally: { touchingTeam: 0, touches: 1, lastToucherId: 1, firstToucherId: null },
      events: [],
    };
    const hit = contactPoint(base, HUMAN, 'attack');
    expect(hit).not.toBeNull();
    const placed: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === HUMAN
        ? { ...p, pos: { x: hit!.x, y: 0, z: hit!.z }, vel: { x: 0, z: 0 } }
        : p)),
    };
    // Sanity : visée franchement vers le filet dans le repère du terrain = attaque possible.
    expect(gestureFor(placed, HUMAN, { ...NEUTRAL_COMMAND, aim: { x: 0, z: 1 } })).toBe('attack');

    s.curr = placed;
    s.prev = placed;
    s.view = { yaw: Math.PI / 4, pitch: 0.2 };
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input({ move: { x: 0, z: 1 }, aim: { x: 0, z: 1 } }, {}), STEP_DT * 1.5, 1);
    const [cmd] = humanCommands(calls);
    expect(cmd!.aim.x).toBeCloseTo(Math.SQRT1_2, 12);
    expect(cmd!.aim.z).toBeCloseTo(Math.SQRT1_2, 12);
    expect(cmd!.aim).toEqual(screenToWorld({ x: 0, z: 1 }, Math.PI / 4));
    expect(gestureFor(placed, HUMAN, cmd!)).toBe('set');
  });
});

describe('souris capturée : pause et aide', () => {
  const free = { locked: false, lockLost: false };

  it('capture perdue : pause, et l’Échap livré en plus (même frame ou suivante) ne dépause pas', () => {
    const s = newSession(config(1), OPTIONS);
    advanceFrame(s, input({}, { pausePressed: true }), 0.016, 1, { locked: false, lockLost: true });
    expect(s.paused).toBe(true);
    advanceFrame(s, input({}, { pausePressed: true }), 0.016, 1.016, free);
    expect(s.paused).toBe(true);
    // Une fois la garde épuisée (temps réel), Échap reprend.
    advanceFrame(s, input(), 0.3, 1.4, free);
    advanceFrame(s, input({}, { pausePressed: true }), 0.016, 1.416, free);
    expect(s.paused).toBe(false);
  });

  it('capture perdue en pause : reste en pause (idempotent)', () => {
    const s = newSession(config(1), OPTIONS);
    s.paused = true;
    advanceFrame(s, input(), 0.016, 1, { locked: false, lockLost: true });
    expect(s.paused).toBe(true);
  });

  it('capture perdue à matchEnd : pas de pause', () => {
    const s = newSession(config(1), OPTIONS);
    s.curr = { ...s.curr, phase: 'matchEnd' };
    advanceFrame(s, input(), 0.016, 1, { locked: false, lockLost: true });
    expect(s.paused).toBe(false);
  });

  it('mouseHint : vrai souris libre au clavier, faux capturée, en pause ou à la manette', () => {
    const s = newSession(config(1), OPTIONS);
    expect(advanceFrame(s, input(), 0.016, 1, free).hud.mouseHint).toBe(true);
    expect(advanceFrame(s, input(), 0.016, 1.016).hud.mouseHint).toBe(true); // pointeur par défaut : non capturé
    expect(advanceFrame(s, input(), 0.016, 1.032, { locked: true, lockLost: false }).hud.mouseHint).toBe(false);
    expect(advanceFrame(s, input({}, { device: 'gamepad' }), 0.016, 1.048, free).hud.mouseHint).toBe(false);
    s.paused = true;
    expect(advanceFrame(s, input(), 0.016, 1.064, free).hud.mouseHint).toBe(false);
  });

  it('mouseHint : masquée tant qu’une demande de capture est en attente, affichée ensuite', () => {
    const s = newSession(config(1), OPTIONS);
    const pending = { locked: false, lockLost: false, requestPending: true };
    expect(advanceFrame(s, input(), 0.016, 1, pending).hud.mouseHint).toBe(false);
    expect(advanceFrame(s, input(), 0.016, 1.016, { ...pending, requestPending: false }).hud.mouseHint).toBe(true);
  });
});

describe('advanceFrame : charge du saut d’attaque (spec Attaque v2 § 5.1)', () => {
  const R = TUNING.ball.radius;
  const { chargeSeconds, chargeHoldMaxSeconds } = TUNING.attack2;
  /** Frames de 0,125 s : exactes en binaire, 16 frames font 2,0 s pile. */
  const DT = 0.125;
  const humanCommands = (from: number): Command[] =>
    vi.mocked(step).mock.calls.slice(from).map(([, commands]) => commands[HUMAN]!);
  const held = (command: Partial<Command> = {}, extra: Partial<InputFrame> = {}): InputFrame =>
    input(command, { actionHeld: true, ...extra });
  const pressHeld = (): InputFrame => held({ actionPressed: true });

  it('forwardAim : vers le camp adverse', () => {
    expect(forwardAim(0)).toEqual({ x: 0, z: 1 });
    expect(forwardAim(1)).toEqual({ x: 0, z: -1 });
  });

  it('un front Action quand l’attaque est attendue démarre une charge ; le relâchement envoie jumpCharge et la visée avant', () => {
    const s = attackSession();
    const calls = vi.mocked(step).mock.calls.length;
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    expect(s.charge).not.toBeNull();
    now += DT;
    const out = advanceFrame(s, held(), DT, now);
    expect(s.charge!.held).toBeCloseTo(0.25, 12);
    expect(s.charge!.value).toBeCloseTo(0.5, 12);
    expect(out.hud.charge).toBeCloseTo(0.5, 12);
    expect(out.overlay.charge).toBeCloseTo(0.5, 12);
    expect(out.overlay.attacking).toBe(true);
    const during = humanCommands(calls);
    expect(during.length).toBeGreaterThan(0);
    expect(during.every((c) => !c.actionPressed)).toBe(true);

    const fromRelease = vi.mocked(step).mock.calls.length;
    now += STEP_DT * 1.5;
    const released = advanceFrame(s, input(), STEP_DT * 1.5, now); // un seul step
    expect(s.charge).toBeNull();
    expect(released.overlay.attacking).toBe(true); // saut d'attaque en cours
    expect(released.hud.charge).toBeNull();
    const [sent] = humanCommands(fromRelease);
    expect(sent!.actionPressed).toBe(true);
    expect(sent!.jumpCharge).toBeCloseTo(0.5, 12);
    expect(sent!.aim).toEqual(forwardAim(0));
    expect(s.chargeLatch).toBeNull();
    // Le saut d'attaque est parti.
    expect(s.curr.players[HUMAN]!.pending?.gesture).toBe('attack');
  });

  it('charge pleine après 0,6 s ; envoi automatique à 2,0 s (vigilance 5), sans recharge tant que le bouton reste tenu', () => {
    const s = attackSession();
    const calls = vi.mocked(step).mock.calls.length;
    let now = 1;
    advanceFrame(s, pressHeld(), 0.1, now);
    for (let i = 0; i < 5; i++) {
      now += 0.1;
      advanceFrame(s, held(), 0.1, now);
    }
    expect(s.charge!.held).toBeCloseTo(0.6, 9);
    expect(s.charge!.value).toBe(1);
    expect(humanCommands(calls).every((c) => !c.actionPressed)).toBe(true);

    // Nouvelle charge, frames exactes : 16 × 0,125 = 2,0 s = chargeSeconds + chargeHoldMaxSeconds.
    expect(chargeSeconds + chargeHoldMaxSeconds).toBe(2);
    const t = attackSession();
    const from = vi.mocked(step).mock.calls.length;
    advanceFrame(t, pressHeld(), DT, now += DT);
    for (let i = 1; i < 15; i++) advanceFrame(t, held(), DT, now += DT);
    expect(t.charge!.held).toBe(1.875);
    expect(humanCommands(from).every((c) => !c.actionPressed)).toBe(true);
    advanceFrame(t, held(), DT, now += DT); // 2,0 s : envoi automatique
    expect(t.charge).toBeNull();
    const sent = humanCommands(from).filter((c) => c.actionPressed);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.jumpCharge).toBe(1);
    // Bouton toujours tenu : aucune charge ne repart.
    const after = vi.mocked(step).mock.calls.length;
    for (let i = 0; i < 8; i++) advanceFrame(t, held(), DT, now += DT);
    expect(t.charge).toBeNull();
    expect(humanCommands(after).every((c) => !c.actionPressed)).toBe(true);
  });

  it('un front Action quand une réception est attendue est transmis tout de suite, avec jumpCharge 0,5', () => {
    const s = receptionSession();
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, pressHeld(), STEP_DT * 1.5, 1);
    expect(s.charge).toBeNull();
    const [cmd] = humanCommands(calls);
    expect(cmd!.actionPressed).toBe(true);
    expect(cmd!.jumpCharge).toBe(0.5);
  });

  it('annulation (vigilance 8) : la charge cesse à la fin du point, rien n’est envoyé, ni au relâchement ni au point suivant', () => {
    const s = attackSession(2.0, 80); // le ballon touche le sol dans 40 ticks
    const calls = vi.mocked(step).mock.calls.length;
    let now = 1;
    advanceFrame(s, pressHeld(), 0.05, now);
    expect(s.charge).not.toBeNull();
    for (let i = 0; i < 40 && s.curr.phase === 'rally'; i++) advanceFrame(s, held(), 0.05, now += 0.05);
    expect(s.curr.phase).toBe('pointScored');
    advanceFrame(s, held(), 0.05, now += 0.05);
    expect(s.charge).toBeNull();
    advanceFrame(s, input(), 0.05, now += 0.05); // relâchement
    expect(s.chargeLatch).toBeNull();
    for (let i = 0; i < 200 && s.curr.phase !== 'serve'; i++) advanceFrame(s, input(), 0.05, now += 0.05);
    expect(s.curr.phase).toBe('serve');
    advanceFrame(s, input(), 0.05, now += 0.05);
    expect(humanCommands(calls).every((c) => !c.actionPressed)).toBe(true);
  });

  it('pause (vigilance 3) : la charge est gelée, puis continue à la reprise', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    advanceFrame(s, held({}, { pausePressed: true }), DT, now += DT);
    expect(s.paused).toBe(true);
    const frozen = s.charge!.value;
    const tick = s.curr.tick;
    for (let i = 0; i < 4; i++) {
      const out = advanceFrame(s, held(), 0.25, now += 0.25);
      expect(out.hud.charge).toBe(frozen);
    }
    expect(s.charge!.value).toBe(frozen);
    expect(s.curr.tick).toBe(tick);
    advanceFrame(s, held({}, { pausePressed: true }), DT, now += DT);
    expect(s.paused).toBe(false);
    expect(s.charge!.value).toBeGreaterThan(frozen);
  });

  it('pause : un front Action ne démarre pas de charge, et n’est pas joué à la reprise', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, input({}, { pausePressed: true }), DT, now);
    expect(s.paused).toBe(true);
    advanceFrame(s, pressHeld(), DT, now += DT);
    expect(s.charge).toBeNull();
    expect(s.actionLatch).toBe(false);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held({}, { pausePressed: true }), DT, now += DT);
    expect(s.paused).toBe(false);
    advanceFrame(s, held(), DT, now += DT);
    expect(s.charge).toBeNull();
    expect(humanCommands(calls).every((c) => !c.actionPressed)).toBe(true);
  });

  it('gel (vigilance 4) : la charge avance sans step, et le relâchement attend le premier step', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), STEP_DT * 1.5, now);
    s.fx.onEvents([attackTouch], s.curr); // gel de 140 ms
    const tick = s.curr.tick;
    const value = s.charge!.value;
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held(), 0.05, now += 0.05);
    expect(s.curr.tick).toBe(tick);
    expect(s.charge!.value).toBeGreaterThan(value);
    const latched = s.charge!.value;
    advanceFrame(s, input(), 0.05, now += 0.05); // relâché pendant le gel
    expect(s.curr.tick).toBe(tick);
    expect(s.charge).toBeNull();
    expect(s.chargeLatch).toBe(latched);
    expect(humanCommands(calls)).toEqual([]);
    for (let i = 0; i < 10 && s.curr.tick === tick; i++) advanceFrame(s, input(), 0.05, now += 0.05);
    const cmds = humanCommands(calls);
    expect(cmds[0]!.actionPressed).toBe(true);
    expect(cmds[0]!.jumpCharge).toBe(latched);
    expect(cmds.slice(1).every((c) => !c.actionPressed)).toBe(true);
    expect(s.chargeLatch).toBeNull();
  });

  it('feinte pendant une charge (vigilance 4 du plan) : charge annulée, feinte jouée, le relâchement n’envoie rien', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held({ tipPressed: true }), STEP_DT * 1.5, now += STEP_DT * 1.5);
    expect(s.charge).toBeNull();
    const [cmd] = humanCommands(calls);
    expect(cmd!.tipPressed).toBe(true);
    expect(cmd!.actionPressed).toBe(false);
    expect(s.tipLatch).toBe(false);
    expect(s.curr.players[HUMAN]!.pending).toMatchObject({ gesture: 'attack', tip: true });
    expect(s.pendingPress).toMatchObject({ type: 'press', playerId: HUMAN, gesture: 'attack' });
    const after = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input(), DT, now += DT); // relâchement
    advanceFrame(s, input(), DT, now += DT);
    expect(humanCommands(after).every((c) => !c.actionPressed && !c.tipPressed)).toBe(true);
  });

  it('frappe au sol pendant une charge : charge annulée, frappe au sol transmise', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held({ groundHitPressed: true }), STEP_DT * 1.5, now += STEP_DT * 1.5);
    expect(s.charge).toBeNull();
    const [cmd] = humanCommands(calls);
    expect(cmd!.groundHitPressed).toBe(true);
    expect(cmd!.actionPressed).toBe(false);
    expect(s.groundHitLatch).toBe(false);
    // Geste immédiat : la carte du dernier appui est déjà remplie (touche ou raté de frappe au sol).
    expect(s.lastPress).not.toBeNull();
    const after = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input(), DT, now += DT);
    expect(humanCommands(after).every((c) => !c.actionPressed && !c.groundHitPressed)).toBe(true);
  });

  it('maintien sans front (vigilance 3 du plan) : aucune charge', () => {
    const s = attackSession();
    const calls = vi.mocked(step).mock.calls.length;
    let now = 1;
    for (let i = 0; i < 8; i++) {
      advanceFrame(s, held(), DT, now += DT);
      expect(s.charge).toBeNull();
    }
    expect(humanCommands(calls).every((c) => !c.actionPressed)).toBe(true);
  });

  it('un clic très bref (front sans maintien) donne un saut bas, jumpCharge 0', () => {
    const s = attackSession();
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, press(), STEP_DT * 1.5, 1);
    expect(s.charge).toBeNull();
    const [cmd] = humanCommands(calls);
    expect(cmd!.actionPressed).toBe(true);
    expect(cmd!.jumpCharge).toBe(0);
  });

  it('2e touche (vigilance 1 du plan) : lâcher « avant » pendant la charge ne l’annule pas, et l’envoi vise vers l’avant', () => {
    const s = newSession(config(1), { magnet: false, reducedMotion: false });
    const traj = launchTo({ x: 0, y: 3.2, z: -2.5 }, { x: 0, y: R, z: -1 }, 1.4, 0);
    const tick = 20;
    const base: GameState = {
      ...s.curr, tick, phase: 'rally', phaseStartTick: 0,
      ball: {
        mode: 'flying', traj, pos: positionAt(traj, secondsSince(traj, tick)),
        lastTouch: { playerId: 1, team: 0, gesture: 'reception', tick: 5 },
      },
      rally: { touchingTeam: 0, touches: 1, lastToucherId: 1, firstToucherId: null },
      events: [],
    };
    const hit = contactPoint(base, HUMAN, 'attack')!;
    const placed: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === HUMAN
        ? { ...p, pos: { x: hit.x, y: 0, z: hit.z }, vel: { x: 0, z: 0 } }
        : p)),
    };
    s.curr = placed;
    s.prev = placed;
    expect(humansBallGesture(placed, HUMAN, { ...NEUTRAL_COMMAND, aim: { x: 0, z: 1 } })).toBe('attack');
    expect(humansBallGesture(placed, HUMAN, NEUTRAL_COMMAND)).toBe('set');

    let now = 1;
    // Front Action avec « avant » tenu (yaw 0 : l'avant de l'écran est +z, vers le filet).
    advanceFrame(s, held({ actionPressed: true, aim: { x: 0, z: 1 } }), STEP_DT * 1.5, now);
    expect(s.charge).not.toBeNull();
    const calls = vi.mocked(step).mock.calls.length;
    const out = advanceFrame(s, held(), STEP_DT * 1.5, now += STEP_DT * 1.5); // visée revenue à (0, 0)
    expect(s.charge).not.toBeNull();
    expect(out.hud.expected?.gesture).toBe('attack');
    advanceFrame(s, input(), STEP_DT * 1.5, now += STEP_DT * 1.5);
    const sent = humanCommands(calls).filter((c) => c.actionPressed);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.aim).toEqual(forwardAim(0));
    expect(s.curr.players[HUMAN]!.pending?.gesture).toBe('attack');
  });

  it('perte de capture (vigilance 2 du plan) : pause, charge gelée, rien n’est envoyé', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    const value = s.charge!.value;
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input(), DT, now += DT, { locked: false, lockLost: true });
    expect(s.paused).toBe(true);
    for (let i = 0; i < 4; i++) advanceFrame(s, input(), DT, now += DT, { locked: false, lockLost: false });
    expect(s.paused).toBe(true);
    expect(s.charge).toEqual({ held: DT, value });
    expect(s.chargeLatch).toBeNull();
    expect(humanCommands(calls)).toEqual([]);
  });

  it('aimPoint : rempli par la vue « en attaque » dès que l’attaque est attendue (I1), null pour une réception', () => {
    const s = attackSession();
    s.view = { yaw: 0.3, pitch: 0.25 };
    const before = s.curr.players[HUMAN]!;
    const expected = aimPointFromView({ x: before.pos.x, z: before.pos.z }, 0, s.view, true);
    const calls = vi.mocked(step).mock.calls.length;
    const out = advanceFrame(s, input(), STEP_DT * 1.5, 1);
    const [cmd] = humanCommands(calls);
    expect(cmd!.aimPoint).toEqual(expected);
    expect(out.hud.crosshair).toBe(true);
    expect(out.overlay.aimPoint).not.toBeNull();

    const r = receptionSession();
    const from = vi.mocked(step).mock.calls.length;
    const rOut = advanceFrame(r, input(), STEP_DT * 1.5, 1);
    expect(humanCommands(from)[0]!.aimPoint).toBeNull();
    expect(rOut.hud.crosshair).toBe(false);
    expect(rOut.overlay.aimPoint).toBeNull();
    expect(rOut.overlay.attacking).toBe(false);
    expect(rOut.hud.charge).toBeNull();
  });

  it('aimPoint pendant la charge : la vue « en attaque » (montée de la caméra)', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    const before = s.curr.players[HUMAN]!;
    const expected = aimPointFromView({ x: before.pos.x, z: before.pos.z }, 0, s.view, true);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held(), STEP_DT * 1.5, now += STEP_DT * 1.5);
    expect(humanCommands(calls)[0]!.aimPoint).toEqual(expected);
  });

  it('I1 : le point visé (commande et cible affichée) ne change pas quand la charge démarre, et la caméra monte dès l’attaque attendue', () => {
    const s = attackSession();
    s.view = { yaw: 0.2, pitch: TUNING.camera.pitchDefault };
    let now = 1;
    let calls = vi.mocked(step).mock.calls.length;
    const expectedFrame = advanceFrame(s, input(), STEP_DT * 1.5, now); // attaque attendue, pas d'appui
    const [cmdExpected] = humanCommands(calls);
    expect(s.charge).toBeNull();
    expect(expectedFrame.overlay.attacking).toBe(true);
    calls = vi.mocked(step).mock.calls.length;
    const charging = advanceFrame(s, pressHeld(), STEP_DT * 1.5, now += STEP_DT * 1.5); // la charge démarre
    const [cmdCharging] = humanCommands(calls);
    expect(s.charge).not.toBeNull();
    expect(charging.overlay.attacking).toBe(true);
    expect(cmdExpected!.aimPoint).not.toBeNull();
    expect(cmdCharging!.aimPoint).toEqual(cmdExpected!.aimPoint);
    expect(charging.overlay.aimPoint).toEqual(expectedFrame.overlay.aimPoint);
    const human = s.curr.players[HUMAN]!;
    expect(cmdExpected!.aimPoint).toEqual(aimPointFromView({ x: human.pos.x, z: human.pos.z }, 0, s.view, true));
  });

  it('I1 : une frappe au sol pressée pendant une charge vise avec la même vue « en attaque » que la caméra', () => {
    const s = attackSession();
    let now = 1;
    // La caméra de la charge est montée…
    expect(advanceFrame(s, pressHeld(), DT, now).overlay.attacking).toBe(true);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held({ groundHitPressed: true }), STEP_DT * 1.5, now += STEP_DT * 1.5);
    const [cmd] = humanCommands(calls);
    expect(cmd!.groundHitPressed).toBe(true);
    // … et la frappe au sol (charge annulée) vise avec la même montée.
    const human = s.prev.players[HUMAN]!;
    expect(cmd!.aimPoint).toEqual(aimPointFromView({ x: human.pos.x, z: human.pos.z }, 0, s.view, true));
  });

  it('I2 : vue baissée, la cible affichée est relevée à la profondeur qui passe le filet ; la commande garde le point de la vue', () => {
    const s = attackSession();
    s.view = { yaw: 0, pitch: TUNING.camera.pitchMax };
    const human = s.curr.players[HUMAN]!;
    const raw = aimPointFromView({ x: human.pos.x, z: human.pos.z }, 0, s.view, true);
    const h = jumpHeightFor(0.5);
    const minDepth = netClearingDepth(
      { x: human.pos.x, y: attackContactHeight(h), z: human.pos.z }, 0, attackFlightTime(h),
      TUNING.attack2.aimMinDepth, TUNING.attack2.aimMaxDepth,
    );
    expect(raw.z).toBeLessThan(minDepth);
    const calls = vi.mocked(step).mock.calls.length;
    const out = advanceFrame(s, input(), STEP_DT * 1.5, 1);
    expect(humanCommands(calls)[0]!.aimPoint).toEqual(raw);
    expect(out.overlay.aimPoint).toEqual({ x: raw.x, z: minDepth });
  });

  it('I2 : la cible affichée suit la charge courante (saut plus haut, minimum plus court)', () => {
    const s = attackSession();
    s.view = { yaw: 0, pitch: TUNING.camera.pitchMax };
    let now = 1;
    const low = advanceFrame(s, pressHeld(), STEP_DT, now).overlay.aimPoint!;
    for (let i = 0; i < 6; i++) advanceFrame(s, held(), 0.1, now += 0.1);
    expect(s.charge!.value).toBe(1);
    const human = s.curr.players[HUMAN]!;
    const h = jumpHeightFor(1);
    const minDepth = netClearingDepth(
      { x: human.pos.x, y: attackContactHeight(h), z: human.pos.z }, 0, attackFlightTime(h),
      TUNING.attack2.aimMinDepth, TUNING.attack2.aimMaxDepth,
    );
    const full = advanceFrame(s, held(), 0.1, now += 0.1).overlay.aimPoint!;
    expect(full.z).toBeCloseTo(minDepth, 12);
    expect(full.z).toBeLessThan(low.z);
  });

  it('M3 : Action et feinte dans la même frame, attaque attendue : la charge démarre, la feinte est ignorée', () => {
    const s = attackSession();
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held({ actionPressed: true, tipPressed: true }), STEP_DT * 1.5, 1);
    expect(s.charge).not.toBeNull();
    expect(s.tipLatch).toBe(false);
    expect(humanCommands(calls).every((c) => !c.tipPressed && !c.actionPressed)).toBe(true);
    expect(s.curr.players[HUMAN]!.pending).toBeNull();
  });

  it('M3 : Action (relâchement) et frappe au sol dans la même frame pendant une charge : le saut part, pas la frappe au sol', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    const value = s.charge!.value;
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, held({ actionPressed: true, groundHitPressed: true }), STEP_DT * 1.5, now += STEP_DT * 1.5);
    const sent = humanCommands(calls);
    expect(sent[0]!.actionPressed).toBe(true);
    expect(sent[0]!.jumpCharge).toBe(value);
    expect(sent.every((c) => !c.groundHitPressed)).toBe(true);
    expect(s.groundHitLatch).toBe(false);
    expect(s.curr.players[HUMAN]!.pending).toMatchObject({ gesture: 'attack', tip: false });
  });

  it('M10 : un front Action pendant une charge vaut relâchement (saut envoyé, pas de nouvelle charge)', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    advanceFrame(s, held(), DT, now += DT);
    const value = s.charge!.value;
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, pressHeld(), STEP_DT * 1.5, now += STEP_DT * 1.5);
    expect(s.charge).toBeNull();
    const sent = humanCommands(calls).filter((c) => c.actionPressed);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.jumpCharge).toBe(value);
    expect(s.curr.players[HUMAN]!.pending?.gesture).toBe('attack');
    advanceFrame(s, held(), DT, now += DT); // bouton toujours tenu : rien ne repart
    expect(s.charge).toBeNull();
  });

  it('charge relâchée pendant un gel puis pause avant le premier step : l’envoi survit à la pause et part au premier step', () => {
    const s = attackSession();
    let now = 1;
    advanceFrame(s, pressHeld(), STEP_DT * 1.5, now);
    s.fx.onEvents([attackTouch], s.curr); // gel de 140 ms
    const tick = s.curr.tick;
    advanceFrame(s, held(), 0.02, now += 0.02);
    const latched = s.charge!.value;
    advanceFrame(s, input(), 0.02, now += 0.02); // relâché pendant le gel
    expect(s.chargeLatch).toBe(latched);
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input({}, { pausePressed: true }), 0.02, now += 0.02);
    expect(s.paused).toBe(true);
    for (let i = 0; i < 4; i++) advanceFrame(s, input(), 0.25, now += 0.25);
    expect(s.chargeLatch).toBe(latched);
    expect(s.curr.tick).toBe(tick);
    advanceFrame(s, input({}, { pausePressed: true }), 0.02, now += 0.02);
    expect(s.paused).toBe(false);
    for (let i = 0; i < 20 && s.curr.tick === tick; i++) advanceFrame(s, input(), 0.05, now += 0.05);
    const cmds = humanCommands(calls);
    expect(cmds[0]!.actionPressed).toBe(true);
    expect(cmds[0]!.jumpCharge).toBe(latched);
    expect(cmds.slice(1).every((c) => !c.actionPressed)).toBe(true);
    expect(s.chargeLatch).toBeNull();
    expect(s.curr.players[HUMAN]!.pending?.gesture).toBe('attack');
  });

  it('le press d’un appui chargé est évalué par la simulation avec sa charge (carte du dernier appui)', () => {
    const s = attackSession(2.0, 10);
    let now = 1;
    advanceFrame(s, pressHeld(), DT, now);
    const before = s.curr;
    const charge = s.charge!.value;
    const calls = vi.mocked(step).mock.calls.length;
    advanceFrame(s, input(), STEP_DT * 1.5, now += STEP_DT * 1.5); // l'envoi
    // Le press en attente est celui que la simulation a émis dans ce step, pas une prédiction de l'interface.
    const emitted = vi.mocked(step).mock.results.slice(calls)
      .flatMap((r) => (r.value as GameState).events).filter((e) => e.type === 'press');
    expect(emitted).toHaveLength(1);
    expect(s.pendingPress).toEqual(emitted[0]);
    const atPress = { ...before, tick: before.tick + 1 };
    expect(s.pendingPress!.breakdown).toEqual(evaluatePress(atPress, HUMAN, 'attack', charge).breakdown);
    expect(s.pendingPress!.breakdown).not.toEqual(evaluatePress(atPress, HUMAN, 'attack').breakdown);
  });
});

describe('advanceFrame : carte du geste construite à partir du press de la simulation (spec 3v3 et finitions § 5)', () => {
  type PressEvent = Extract<GameEvent, { type: 'press' }>;
  const pressesOf = (events: readonly GameEvent[]): PressEvent[] =>
    events.filter((e): e is PressEvent => e.type === 'press' && e.playerId === HUMAN);
  /** Palier attendu de la carte : celui de la touche, ou `miss` pour un raté. */
  const tierOf = (e: GameEvent | undefined) => (e?.type === 'touch' ? e.tier : e?.type === 'whiff' ? 'miss' : null);

  // Les tests « scriptés » remplacent le step par des événements choisis : la frame ne lit que les
  // événements, la phase et le plongeon de l'état produit.
  afterEach(() => {
    vi.mocked(step).mockReset();
  });

  const SET_BREAKDOWN: PressBreakdown = { placement: 0.9, timing: 0.8, distance: 0.6, deltaTicks: 2 };
  const BLOCK_BREAKDOWN: PressBreakdown = { placement: 1, timing: 0.7, distance: 0, deltaTicks: -3 };
  const pressEvent = (gesture: Gesture, breakdown: PressBreakdown, playerId = HUMAN): GameEvent =>
    ({ type: 'press', playerId, gesture, quality: 0.72, breakdown });
  const touchEvent = (gesture: Gesture, extra: { dive?: true } = {}): GameEvent =>
    ({ type: 'touch', playerId: HUMAN, gesture, quality: 0.7, tier: 'good', ...extra });
  const whiffEvent = (gesture: Gesture, cause?: 'ballChanged' | 'blockMissed'): GameEvent =>
    ({ type: 'whiff', playerId: HUMAN, gesture, ...(cause === undefined ? {} : { cause }) });

  /** Session sans gel ni vibration : une frame d'un tick joue exactement un step. */
  function scripted(): Session {
    const s = newSession(config(1), { magnet: false, reducedMotion: true });
    s.fx = { onEvents: () => {}, advance: () => NEUTRAL_FX };
    return s;
  }

  /** Joue un step dont la simulation renvoie ces événements, avec les champs d'état donnés en plus (phase, joueurs). */
  function playScripted(s: Session, events: GameEvent[], patch: Partial<GameState> = {}): FrameOutput {
    vi.mocked(step).mockImplementationOnce((state) => ({ ...state, tick: state.tick + 1, events, ...patch }));
    return advanceFrame(s, input(), STEP_DT, 1);
  }
  const inPhase = (phase: MatchPhase): Partial<GameState> => ({ phase });

  it('service : la carte reprend exactement le breakdown du press de la simulation', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    now += STEP_DT * 1.5;
    const out = advanceFrame(s, press(), STEP_DT * 1.5, now); // frappe juste après le lancer
    const [emitted] = pressesOf(out.overlay.events);
    expect(emitted).toBeDefined();
    expect(emitted!.breakdown.timing).toBeNull();
    expect(emitted!.breakdown.deltaTicks).toBeLessThan(0);
    expect(out.hud.lastPress!.breakdown).toEqual(emitted!.breakdown);
    expect(s.pendingPress).toBeNull(); // consommé par le résultat du même tick
  });

  it('réception : la carte reprend exactement le breakdown du press, et le palier de la touche', () => {
    const s = receptionSession();
    const ideal = idealPressTick(s.curr, HUMAN, 'reception')!;
    s.curr = s.prev = { ...s.curr, tick: ideal - 4 }; // l'appui est évalué 3 ticks avant l'instant idéal
    const out = advanceFrame(s, press(), STEP_DT * 1.5, 1);
    const [emitted] = pressesOf(out.overlay.events);
    const [result] = humanEvents(out.overlay.events);
    expect(emitted!.breakdown.deltaTicks).toBe(-3);
    expect(emitted!.breakdown.distance).toBeCloseTo(1);
    expect(result).toMatchObject({ type: 'touch', gesture: 'reception' });
    const last = out.hud.lastPress!;
    expect(last.breakdown).toEqual(emitted!.breakdown);
    expect(last.tier).toBe(tierOf(result));
    expect(last).toMatchObject({ whiff: false, whiffCause: null, dive: false });
  });

  it('une touche de palier miss affiche un indice (aujourd’hui « RATÉ » sans cause)', () => {
    const s = receptionSession();
    const contact = contactPoint(s.curr, HUMAN, 'reception')!;
    const ideal = idealPressTick(s.curr, HUMAN, 'reception')!;
    const far = {
      ...s.curr, tick: ideal - 1,
      players: s.curr.players.map((p) => (p.id === HUMAN ? { ...p, pos: { x: contact.x, y: 0, z: contact.z - 1.3 } } : p)),
    };
    s.curr = s.prev = far;
    const out = advanceFrame(s, press(), STEP_DT * 1.5, 1);
    const [result] = humanEvents(out.overlay.events);
    expect(result).toMatchObject({ type: 'touch', tier: 'miss' }); // touchée, mais notée sous 0,3
    const last = out.hud.lastPress!;
    expect(last).toMatchObject({ tier: 'miss', whiff: false });
    expect(hintText(last.breakdown)).toBe('Un peu loin');
    expect(pressCauseText(last)).toBe('Un peu loin');
  });

  it('attaque : la carte, créée au résultat, reprend le breakdown du press émis au départ du saut', () => {
    const s = attackSession(2.0, 10);
    const ideal = idealPressTick(s.curr, HUMAN, 'attack')!;
    s.curr = s.prev = { ...s.curr, tick: ideal - 6 };
    advanceFrame(s, input({ actionPressed: true }, { actionHeld: true }), STEP_DT * 1.5, 1); // début de la charge
    expect(s.charge).not.toBeNull();
    const events: GameEvent[] = [];
    let out = advanceFrame(s, input(), STEP_DT * 1.5, 2); // relâchement : le saut part
    events.push(...out.overlay.events);
    for (let i = 0; i < 200 && out.hud.lastPress === null; i++) {
      out = advanceFrame(s, input(), STEP_DT * 1.5, 3 + i);
      events.push(...out.overlay.events);
    }
    const [emitted] = pressesOf(events);
    const [result] = humanEvents(events);
    expect(emitted).toMatchObject({ gesture: 'attack' });
    expect(result).toMatchObject({ gesture: 'attack' });
    const last = out.hud.lastPress!;
    expect(last.breakdown).toEqual(emitted!.breakdown);
    expect(last.whiff).toBe(result!.type === 'whiff');
    expect(last.tier).toBe(tierOf(result));
    expect(s.pendingPress).toBeNull();
  });

  it('attaque rejouée avant le sommet (simulation réelle) : la carte indique « Ballon déjà joué »', () => {
    const s = attackSession(2.0, 10);
    s.brains = s.brains.map(() => null);
    const ideal = idealPressTick(s.curr, HUMAN, 'attack')!;
    s.curr = s.prev = { ...s.curr, tick: ideal - 1 };
    const out = advanceFrame(s, input({ tipPressed: true }), STEP_DT * 1.5, 1); // feinte, au bon moment
    const [emitted] = pressesOf(out.overlay.events);
    expect(emitted!.quality).not.toBeNull(); // bien évaluée au départ du saut
    // Un autre joueur rejoue le ballon avant le sommet du saut : l'évaluation n'est plus valable.
    const ball = s.curr.ball;
    const replayed = launchTo(ball.pos, { x: -1, y: R, z: -4 }, 1.5, s.curr.tick + 1);
    s.curr = { ...s.curr, ball: { ...ball, traj: replayed } };
    let last = null;
    for (let i = 0; i < 100 && last === null; i++) last = advanceFrame(s, input(), STEP_DT * 1.5, 2 + i).hud.lastPress;
    expect(last).toMatchObject({ tier: 'miss', whiff: true, whiffCause: 'ballChanged', dive: false });
    expect(last!.breakdown).toEqual(emitted!.breakdown);
    expect(pressCauseText(last!)).toBe('Ballon déjà joué');
  });

  it('contre manqué (simulation réelle) : la carte indique « Contre manqué »', () => {
    const s = blockSession();
    const ideal = idealPressTick(s.curr, HUMAN, 'block')!;
    s.curr = s.prev = { ...s.curr, tick: ideal - 6 }; // appui 5 ticks avant l'instant idéal, encore synchronisé
    const out = advanceFrame(s, press(), STEP_DT * 1.5, 1);
    const [emitted] = pressesOf(out.overlay.events);
    expect(emitted!.breakdown).toMatchObject({ placement: 1, timing: 1, distance: 0 });
    expect(s.pendingPress).toEqual(emitted);
    let last = null;
    for (let i = 0; i < 150 && last === null && s.curr.phase === 'rally'; i++) {
      last = advanceFrame(s, input(), STEP_DT * 1.5, 2 + i).hud.lastPress;
    }
    expect(last).toMatchObject({ tier: 'miss', whiff: true, whiffCause: 'blockMissed', dive: false });
    expect(last!.breakdown).toEqual(emitted!.breakdown);
    expect(missReasonText(last!.breakdown, last!.whiffCause)).toBe('Contre manqué');
    expect(s.pendingPress).toBeNull();
  });

  it('vigilance 2 (simulation réelle) : un contre dont le point se termine ne produit aucune carte, ni au point suivant', () => {
    const s = blockSession();
    const ideal = idealPressTick(s.curr, HUMAN, 'block')!;
    s.curr = s.prev = { ...s.curr, tick: ideal + 5 }; // appui 6 ticks après l'instant idéal : le saut finit après l'atterrissage
    advanceFrame(s, press(), STEP_DT * 1.5, 1);
    const { resolveTick } = s.curr.players[HUMAN]!.pending!;
    expect(s.pendingPress).toMatchObject({ gesture: 'block' });
    for (let i = 0; i < 150 && s.curr.phase === 'rally'; i++) advanceFrame(s, input(), STEP_DT * 1.5, 2 + i);
    expect(s.curr.phase).toBe('pointScored');
    expect(s.curr.tick).toBeLessThan(resolveTick); // le point s'est terminé avant la fin du saut
    expect(s.lastPress).toBeNull();
    expect(s.pendingPress).toBeNull(); // oublié au changement de phase
    for (let i = 0; i < 600 && s.curr.phase !== 'serve'; i++) advanceFrame(s, input(), 0.05, 100 + i);
    expect(s.curr.phase).toBe('serve');
    expect(s.lastPress).toBeNull();
    expect(s.pendingPress).toBeNull();
  });

  it('un press d’attaque suivi d’un press de contre n’est jamais apparié au whiff de l’attaque', () => {
    const s = scripted();
    playScripted(s, [pressEvent('attack', SET_BREAKDOWN)]);
    expect(s.pendingPress).toMatchObject({ gesture: 'attack' });
    playScripted(s, [pressEvent('block', BLOCK_BREAKDOWN)]); // le press de contre remplace celui de l'attaque
    expect(s.pendingPress).toMatchObject({ gesture: 'block' });
    const out = playScripted(s, [whiffEvent('attack', 'ballChanged')]);
    expect(out.hud.lastPress).toBeNull();
    expect(s.pendingPress).toMatchObject({ gesture: 'block' }); // le contre attend toujours son résultat
    const done = playScripted(s, [touchEvent('block')]);
    expect(done.hud.lastPress).toMatchObject({ tier: 'good', whiff: false, breakdown: BLOCK_BREAKDOWN });
    expect(s.pendingPress).toBeNull();
  });

  it('même tick : press d’attaque, press de contre puis whiff d’attaque, sans carte', () => {
    const s = scripted();
    const out = playScripted(s, [
      pressEvent('attack', SET_BREAKDOWN), pressEvent('block', BLOCK_BREAKDOWN), whiffEvent('attack', 'ballChanged'),
    ]);
    expect(out.hud.lastPress).toBeNull();
    expect(s.pendingPress).toMatchObject({ gesture: 'block' });
  });

  it('vigilance 2 : un contre dont le point se termine ne produit aucune carte, ni la touche du point suivant', () => {
    const s = scripted();
    playScripted(s, [pressEvent('block', BLOCK_BREAKDOWN)]);
    const ended = playScripted(s, [{ type: 'point', winner: 1, reason: 'landedIn' }], inPhase('pointScored'));
    expect(ended.hud.lastPress).toBeNull();
    expect(s.pendingPress).toBeNull(); // oublié au changement de phase
    playScripted(s, [], inPhase('placement'));
    playScripted(s, [], inPhase('serve'));
    playScripted(s, [], inPhase('rally'));
    // Point suivant, sans nouvel appui : ni une touche ni un contre manqué ne reprennent l'ancien press.
    expect(playScripted(s, [touchEvent('block')]).hud.lastPress).toBeNull();
    expect(playScripted(s, [whiffEvent('block', 'blockMissed')]).hud.lastPress).toBeNull();
    expect(s.lastPress).toBeNull();
  });

  it('un press dont le geste est joué au même tick que le changement de phase donne sa carte', () => {
    const s = scripted();
    const out = playScripted(s, [pressEvent('set', SET_BREAKDOWN), touchEvent('set')], inPhase('pointScored'));
    expect(out.hud.lastPress).toMatchObject({ whiff: false, breakdown: SET_BREAKDOWN });
    expect(s.pendingPress).toBeNull();
  });

  it('contre manqué : la carte indique la cause « Contre manqué »', () => {
    const s = scripted();
    playScripted(s, [pressEvent('block', BLOCK_BREAKDOWN)]);
    const out = playScripted(s, [whiffEvent('block', 'blockMissed')]);
    const last = out.hud.lastPress!;
    expect(last).toMatchObject({ tier: 'miss', whiff: true, whiffCause: 'blockMissed', dive: false, breakdown: BLOCK_BREAKDOWN });
    expect(missReasonText(last.breakdown, last.whiffCause)).toBe('Contre manqué');
    expect(pressCauseText(last)).toBe('Contre manqué');
    expect(s.pendingPress).toBeNull();
  });

  it('contre manqué au tick où l’humain lance un plongeon : c’est le raté du contre, pas celui d’un plongeon', () => {
    const s = scripted();
    playScripted(s, [pressEvent('block', BLOCK_BREAKDOWN)]);
    const diving = s.curr.players.map((p) => (p.id === HUMAN
      ? { ...p, dive: { startTick: s.curr.tick + 1, from: p.pos, dir: { x: 1, z: 0 } } }
      : p));
    const out = playScripted(s, [whiffEvent('block', 'blockMissed')], { players: diving });
    expect(out.hud.lastPress).toMatchObject({ whiff: true, whiffCause: 'blockMissed', dive: false, breakdown: BLOCK_BREAKDOWN });
    expect(s.pendingPress).toBeNull();
  });

  it('attaque rejouée avant le sommet : la carte indique « Ballon déjà joué »', () => {
    const s = scripted();
    playScripted(s, [pressEvent('attack', SET_BREAKDOWN)]);
    const out = playScripted(s, [whiffEvent('attack', 'ballChanged')]);
    expect(out.hud.lastPress).toMatchObject({ tier: 'miss', whiff: true, whiffCause: 'ballChanged' });
    expect(pressCauseText(out.hud.lastPress!)).toBe('Ballon déjà joué');
  });

  it('un press en remplace un autre ; les événements des autres joueurs sont ignorés', () => {
    const s = scripted();
    playScripted(s, [pressEvent('reception', SET_BREAKDOWN)]);
    playScripted(s, [pressEvent('set', BLOCK_BREAKDOWN)]);
    expect(s.pendingPress).toMatchObject({ gesture: 'set', breakdown: BLOCK_BREAKDOWN });
    const out = playScripted(s, [
      pressEvent('attack', SET_BREAKDOWN, 3),
      { type: 'touch', playerId: 3, gesture: 'set', quality: 0.9, tier: 'perfect' },
    ]);
    expect(out.hud.lastPress).toBeNull();
    expect(s.pendingPress).toMatchObject({ playerId: HUMAN, gesture: 'set' });
  });

  it('plongeon : carte neutre (DIVE_BREAKDOWN), sans consommer le press en attente', () => {
    const s = scripted();
    expect(DIVE_BREAKDOWN).toEqual({ placement: null, timing: null, distance: null, deltaTicks: null });
    playScripted(s, [pressEvent('attack', SET_BREAKDOWN)]);
    const out = playScripted(s, [touchEvent('reception', { dive: true })]);
    expect(out.hud.lastPress).toMatchObject({ dive: true, whiff: false, breakdown: DIVE_BREAKDOWN });
    expect(s.pendingPress).toMatchObject({ gesture: 'attack' });
  });

  it('pause de 5 s juste après une touche : la carte est toujours visible à la reprise (horloge de jeu)', () => {
    const { s, now: t0 } = atHumanServe();
    let now = toss(s, t0);
    now += STEP_DT * 1.5;
    advanceFrame(s, press(), STEP_DT * 1.5, now); // frappe : la carte apparaît
    const card = s.lastPress!;
    expect(card).not.toBeNull();
    expect(card.at).toBe(s.gameTime);
    advanceFrame(s, input({}, { pausePressed: true }), 0.016, now += 0.016);
    expect(s.paused).toBe(true);
    const frozen = s.gameTime;
    for (let i = 0; i < 5; i++) {
      const out = advanceFrame(s, input(), 1, now += 1); // 5 s réelles en pause
      expect(out.hud.now).toBe(frozen);
      expect(out.hud.lastPress).toBe(card);
    }
    expect(5).toBeGreaterThan(TUNING.fx.feedbackSeconds);
    const resumed = advanceFrame(s, input({}, { pausePressed: true }), 0.016, now += 0.016);
    expect(s.paused).toBe(false);
    expect(resumed.hud.lastPress).toBe(card);
    expect(resumed.hud.now - resumed.hud.lastPress!.at).toBeLessThan(TUNING.fx.feedbackSeconds);
  });

  it('gameTime : avance de min(frameDt, MAX_FRAME_DT) hors pause, jamais en pause', () => {
    const s = newSession(config(1), OPTIONS);
    expect(s.gameTime).toBe(0);
    advanceFrame(s, input(), 0.1, 100);
    expect(s.gameTime).toBeCloseTo(0.1);
    advanceFrame(s, input(), 30, 200); // onglet figé : plafonné
    expect(s.gameTime).toBeCloseTo(0.1 + MAX_FRAME_DT);
    const t = s.gameTime;
    advanceFrame(s, input({}, { pausePressed: true }), 0.1, 300);
    advanceFrame(s, input(), 1, 400);
    expect(s.gameTime).toBe(t);
    expect(advanceFrame(s, input(), 1, 500).hud.now).toBe(t);
  });
});
