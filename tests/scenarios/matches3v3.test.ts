import { describe, expect, it } from 'vitest';
import { assignRoles, opposingAttacker, targetPosition, teamSituation } from '../../src/sim/ai/decisions';
import { TUNING } from '../../src/sim/tuning';
import type { GameState, MatchConfig, TeamId } from '../../src/sim/types';
import { MAX_TICKS, SEEDS, config } from './common';
import { runMatch, type MatchRun } from './harness';

/** Format quick : un set de 15 points, 2 points d'écart. */
const QUICK_TARGET = 15;
const MIN_FULL_SEQUENCE_SHARE = 0.4;
const TIMEOUT_MS = 120_000;
const MIN_GAP = TUNING.ai.defenseSlots.minGap;
const TEAMS: readonly TeamId[] = [0, 1];

function config3(seed: number): MatchConfig {
  return { ...config(seed, 'normal', 'normal'), playersPerTeam: 3 };
}

/** Écart minimal entre les cibles des défenseurs face à un attaquant adverse identifié (spec 3v3 § 3.7). */
type GapProbe = { checkedTicks: number; minGap: number; firstViolation: string | null };

function probeDefenderGaps(probe: GapProbe, state: GameState): void {
  let roles: ReturnType<typeof assignRoles> | null = null;
  for (const team of TEAMS) {
    const situation = teamSituation(state, team);
    if (situation !== 'defending' && situation !== 'covering') continue;
    if (!opposingAttacker(state, team)) continue;
    roles ??= assignRoles(state);
    const targets = state.players
      .filter((p) => p.team === team && roles![p.id] === 'defender')
      .map((p) => ({ id: p.id, at: targetPosition(state, p.id) }));
    probe.checkedTicks += 1;
    for (let a = 0; a < targets.length; a++) {
      for (let b = a + 1; b < targets.length; b++) {
        const d = Math.hypot(targets[a]!.at.x - targets[b]!.at.x, targets[a]!.at.z - targets[b]!.at.z);
        probe.minGap = Math.min(probe.minGap, d);
        if (d < MIN_GAP && probe.firstViolation === null) {
          probe.firstViolation = `tick ${state.tick}, équipe ${team} (${situation}), joueurs ${targets[a]!.id} et ${targets[b]!.id}`;
        }
      }
    }
  }
}

const runs = new Map<number, { run: MatchRun; gaps: GapProbe }>();

/** Match 3v3 normal contre normal de la seed, avec la sonde des postes (calculé une fois, partagé). */
function run3(seed: number): { run: MatchRun; gaps: GapProbe } {
  let entry = runs.get(seed);
  if (!entry) {
    const gaps: GapProbe = { checkedTicks: 0, minGap: Infinity, firstViolation: null };
    const run = runMatch(config3(seed), MAX_TICKS, (state) => probeDefenderGaps(gaps, state));
    entry = { run, gaps };
    runs.set(seed, entry);
  }
  return entry;
}

describe('matchs IA contre IA en 3 contre 3, normal contre normal (quick)', () => {
  it.each(SEEDS)('seed %i : le match se termine avec un score valide', (seed) => {
    const { run } = run3(seed);
    const { final } = run;
    expect(final.phase).toBe('matchEnd');
    expect(final.tick).toBeLessThan(MAX_TICKS);
    const winner = final.matchWinner;
    expect(winner).not.toBeNull();
    const loser = winner === 0 ? 1 : 0;
    const [w, l] = [final.score.points[winner!], final.score.points[loser]];
    expect(final.score.sets[winner!]).toBe(1);
    expect(w).toBeGreaterThanOrEqual(QUICK_TARGET);
    expect(w - l).toBeGreaterThanOrEqual(2);
    expect(run.rallies.length).toBe(w + l);
  }, TIMEOUT_MS);

  it.each(SEEDS)('seed %i : même seed, même score final', (seed) => {
    const again = runMatch(config3(seed), MAX_TICKS);
    expect(again.final.score).toEqual(run3(seed).run.final.score);
    expect(again.final.tick).toBe(run3(seed).run.final.tick);
  }, TIMEOUT_MS);

  it(`au moins ${MIN_FULL_SEQUENCE_SHARE * 100} % des échanges ont une séquence réception, passe, attaque`, () => {
    const rallies = SEEDS.flatMap((seed) => run3(seed).run.rallies);
    const full = rallies.filter((r) => r.hadFullSequence).length;
    expect(rallies.length).toBeGreaterThan(0);
    expect(full / rallies.length).toBeGreaterThanOrEqual(MIN_FULL_SEQUENCE_SHARE);
  }, TIMEOUT_MS);

  it.each(SEEDS)(`seed %i : face à un attaquant adverse, les défenseurs visent des cibles à au moins ${MIN_GAP} m`, (seed) => {
    const { gaps } = run3(seed);
    expect(gaps.checkedTicks).toBeGreaterThan(0);
    expect(gaps.firstViolation, `écart minimal ${gaps.minGap.toFixed(3)} m`).toBeNull();
  }, TIMEOUT_MS);
});
