/**
 * Décisions de l'IA (spec § 7.2 et 7.3) : fonctions pures de l'état.
 * Rôles, joueur qui prend le ballon, position voulue et choix des visées.
 */
import { landingPoint } from '../ball';
import {
  currentServerId, isOnSide, laneCenterX, laneOf, sideOf, startPosition, teamPlayers,
} from '../court';
import { jumpApexTicks } from '../player';
import { rngRange } from '../rng';
import { attackTarget, contactPoint, opposingAttacker } from '../touch';
import { TUNING } from '../tuning';
import type { GameState, Gesture, PlayerRole, PlayerState, TeamId, Vec2, Vec3 } from '../types';

/** Positions des rôles, en mètres du filet (multipliées par le côté de l'équipe). */
const RECEIVE_DEPTH = 5;
const SET_ZONE_DEPTH = 1.0;
const ATTACK_RUNUP_DEPTH = 3.5;
const BLOCK_DEPTH = 0.5;
const DEFENSE_DEPTH = 6;
const DEFENSE_DIAGONAL = -0.5;        // défenseur dans la diagonale : x = −0.5 · x de l'attaquant adverse

/** Visées candidates de l'attaque. */
const ATTACK_AIM_X = [-1, -0.5, 0, 0.5, 1] as const;
const ATTACK_AIM_FORWARD = [0, 1] as const;
const TIP_AIM_FORWARD = -1;           // feinte : visée vers l'arrière
const TIP_MIN_DEFENDER_DEPTH = 5;     // feinte seulement si tous les défenseurs sont au-delà de 5 m
const AIM_SCORE_NOISE = 0.3;

/** Visée du service : x uniforme, composante avant uniforme. */
const SERVE_AIM_X = { min: -1, max: 1 } as const;
const SERVE_AIM_FORWARD = { min: -0.5, max: 1 } as const;

/** Attaquant adverse : une seule règle, celle de touch.ts (Ruling 1). */
export { opposingAttacker };

/** Geste attendu de chaque rôle (le défenseur n'en a pas). */
export const ROLE_GESTURE: Record<PlayerRole, Gesture | null> = {
  server: 'serve',
  receiver: 'reception',
  setter: 'set',
  attacker: 'attack',
  blocker: 'block',
  defender: null,
};

/**
 * Situation d'une équipe :
 * - `serving` / `awaitingServe` : hors échange (placement, service, fin de point) ;
 * - `receiving` : le ballon vient de l'adversaire (dernière touche adverse, ou service adverse) ;
 * - `setting` / `attacking` : l'équipe a joué 1 / 2 touches et le ballon reste dans son camp ;
 * - `defending` : l'adversaire possède le ballon (touches ≥ 1) ;
 * - `covering` : le ballon part chez l'adversaire après une touche de l'équipe.
 */
export type Situation = 'serving' | 'awaitingServe' | 'receiving' | 'setting' | 'attacking' | 'defending' | 'covering';

const other = (team: TeamId): TeamId => (team === 0 ? 1 : 0);

function findPlayer(state: GameState, playerId: number): PlayerState {
  const p = state.players.find((q) => q.id === playerId);
  if (!p) throw new Error(`Joueur inconnu : ${playerId}`);
  return p;
}

function xz(p: { x: number; z: number }): Vec2 {
  return { x: p.x, z: p.z };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function clampNorm(v: Vec2): Vec2 {
  const n = Math.hypot(v.x, v.z);
  return n > 1 ? { x: v.x / n, z: v.z / n } : v;
}

/** Visée (repère terrain) à partir d'une composante latérale et d'une composante vers le camp adverse. */
function aimFrom(x: number, forward: number, team: TeamId): Vec2 {
  return clampNorm({ x, z: -sideOf(team) * forward });
}

/** Premier élément minimisant `cost` (ordre conservé : départage déterministe). */
function argMin<T>(items: readonly T[], cost: (item: T) => number): T | null {
  let best: T | null = null;
  let bestCost = Infinity;
  for (const item of items) {
    const c = cost(item);
    if (c < bestCost) {
      best = item;
      bestCost = c;
    }
  }
  return best;
}

/** Situation de `team` dans l'échange (voir `Situation`). */
export function teamSituation(state: GameState, team: TeamId): Situation {
  const { ball, rally } = state;
  if (state.phase !== 'rally' || ball.mode !== 'flying') {
    return team === state.score.servingTeam ? 'serving' : 'awaitingServe';
  }
  const landing = landingPoint(ball.traj);
  const last = ball.lastTouch;
  if (last && last.team !== team) {
    const incoming = isOnSide(landing, team) || isOnSide(ball.pos, team);
    if (incoming || last.gesture === 'serve') return 'receiving';
  }
  if (rally.touchingTeam === other(team) && rally.touches >= 1) return 'defending';
  if (rally.touchingTeam === team && isOnSide(landing, team)) {
    if (rally.touches === 1) return 'setting';
    if (rally.touches === 2) return 'attacking';
  }
  return 'covering';
}

/** Point de chute (xz) de la trajectoire courante. */
function landingXz(state: GameState): Vec2 {
  return xz(landingPoint(state.ball.traj));
}

/** Candidat le plus proche du point de frappe de l'attaque (ou du point de chute à défaut). */
function nearestToHit(state: GameState, candidates: readonly PlayerState[]): PlayerState | null {
  const hit = (candidates[0] && contactPoint(state, candidates[0].id, 'attack')) ?? landingXz(state);
  return argMin(candidates, (p) => Math.hypot(p.pos.x - hit.x, p.pos.z - hit.z));
}

/** Rôles des joueurs de `team`, écrits dans `roles` (indexé par id). */
function assignTeamRoles(state: GameState, team: TeamId, roles: PlayerRole[]): void {
  const members = teamPlayers(state.players, team);
  const s = sideOf(team);
  const set = (p: PlayerState, role: PlayerRole) => {
    roles[p.id] = role;
  };
  const lastToucher = state.rally.lastToucherId;

  switch (teamSituation(state, team)) {
    case 'serving': {
      const serverId = currentServerId(state);
      for (const p of members) set(p, p.id === serverId ? 'server' : 'defender');
      return;
    }
    case 'awaitingServe':
    case 'receiving':
      for (const p of members) set(p, 'receiver');
      return;
    case 'setting': {
      // Le passeur : parmi ceux qui n'ont pas touché, le plus proche de la zone de passe (0, s).
      // Le dernier toucheur (le receveur) attaque ; les autres (à 3 joueurs et plus) couvrent.
      const zone = { x: 0, z: s * SET_ZONE_DEPTH };
      const candidates = members.filter((p) => p.id !== lastToucher);
      const setter = argMin(candidates, (p) => Math.hypot(p.pos.x - zone.x, p.pos.z - zone.z));
      for (const p of members) {
        if (p === setter) set(p, 'setter');
        else set(p, p.id === lastToucher ? 'attacker' : 'defender');
      }
      return;
    }
    case 'attacking': {
      // L'attaquant : parmi ceux qui n'ont pas touché, le premier toucheur (le receveur), sinon le plus
      // proche du point de frappe. En 2v2, il n'y a qu'un candidat : l'autre joueur.
      const candidates = members.filter((p) => p.id !== lastToucher);
      const attacker = candidates.find((p) => p.id === state.rally.firstToucherId) ?? nearestToHit(state, candidates);
      for (const p of members) set(p, p === attacker ? 'attacker' : 'defender');
      return;
    }
    case 'defending': {
      const refX = opposingAttacker(state, team)?.pos.x ?? landingXz(state).x;
      const blocker = argMin(members, (p) => Math.abs(p.pos.x - refX));
      for (const p of members) set(p, p === blocker ? 'blocker' : 'defender');
      return;
    }
    case 'covering':
      for (const p of members) set(p, 'defender');
      return;
  }
}

/** Rôle de chaque joueur, indexé par id. */
export function assignRoles(state: GameState): PlayerRole[] {
  const roles: PlayerRole[] = state.players.map(() => 'defender');
  assignTeamRoles(state, 0, roles);
  assignTeamRoles(state, 1, roles);
  return roles;
}

/**
 * Joueur de `team` qui doit jouer le prochain contact, ou null si l'équipe n'est pas concernée.
 * En réception, c'est le propriétaire du couloir où tombe le ballon (laneOf du point de contact),
 * qu'il soit humain ou IA : un ballon du couloir de l'humain n'est jamais attribué à une IA, et
 * pile sur une frontière laneOf désigne un seul couloir (point de vigilance 4).
 */
export function whoTakesBall(state: GameState, team: TeamId): number | null {
  const situation = teamSituation(state, team);
  if (situation === 'serving') return state.phase === 'serve' ? currentServerId(state) : null;
  if (situation === 'awaitingServe' || situation === 'covering') return null;

  const members = teamPlayers(state.players, team);
  if (situation === 'receiving') {
    const first = members[0];
    if (!first) return null;
    const contact = contactPoint(state, first.id, 'reception') ?? landingXz(state);
    if (!isOnSide(contact, team)) return null; // ballon qui ne passera pas (service dans le filet…)
    const lane = laneOf(contact.x, state.config.playersPerTeam);
    return members.find((p) => p.laneIndex === lane)?.id ?? null;
  }
  const roles = assignRoles(state);
  const wanted: PlayerRole = situation === 'setting' ? 'setter' : situation === 'attacking' ? 'attacker' : 'blocker';
  return members.find((p) => roles[p.id] === wanted)?.id ?? null;
}

/**
 * Les `k` premiers postes de défense de `team` face à un attaquant adverse en x = `ax` (spec 3v3 § 3.4) :
 * 1. diagonale profonde (la formule à 2 joueurs) ; 2. ligne ; 3. couverture courte (feinte).
 * Si la ligne est à moins de `minGap` de la diagonale (attaquant au centre), elle est décalée en x = ±shiftX,
 * du côté opposé à la diagonale (vers +shiftX si la diagonale est en x = 0).
 */
export function defenseSlots(ax: number, team: TeamId, k: number): Vec2[] {
  const DS = TUNING.ai.defenseSlots;
  const s = sideOf(team);
  const diagonal: Vec2 = { x: DEFENSE_DIAGONAL * ax, z: s * DEFENSE_DEPTH };
  let line: Vec2 = { x: clamp(DS.lineFactor * ax, -DS.lineMaxX, DS.lineMaxX), z: s * DS.lineDepth };
  if (Math.hypot(line.x - diagonal.x, line.z - diagonal.z) < DS.minGap) {
    line = { x: diagonal.x > 0 ? -DS.shiftX : DS.shiftX, z: line.z };
  }
  const short: Vec2 = { x: 0, z: s * DS.shortDepth };
  return [diagonal, line, short].slice(0, k);
}

/** Permutations de [0, n[ dans l'ordre lexicographique (n ≤ 3 en pratique : 6 permutations au plus). */
function permutations(n: number): number[][] {
  const out: number[][] = [];
  const extend = (prefix: number[]): void => {
    if (prefix.length === n) {
      out.push(prefix);
      return;
    }
    for (let i = 0; i < n; i++) if (!prefix.includes(i)) extend([...prefix, i]);
  };
  extend([]);
  return out;
}

/**
 * Affectation joueur → poste qui minimise la somme des distances xz. Les joueurs sont triés par id ;
 * le poste j revient au joueur d'indice perm[j], les permutations sont énumérées dans l'ordre
 * lexicographique et la première de coût minimal l'emporte (à égalité, le plus petit id prend le premier poste).
 */
export function assignSlots(players: readonly PlayerState[], slots: readonly Vec2[]): Map<number, Vec2> {
  const sorted = [...players].sort((a, b) => a.id - b.id);
  const k = Math.min(sorted.length, slots.length);
  const cost = (perm: number[]) => {
    let sum = 0;
    for (let j = 0; j < k; j++) {
      const p = sorted[perm[j]!]!;
      sum += Math.hypot(p.pos.x - slots[j]!.x, p.pos.z - slots[j]!.z);
    }
    return sum;
  };
  const best = argMin(permutations(sorted.length), cost) ?? [];
  const out = new Map<number, Vec2>();
  for (let j = 0; j < k; j++) out.set(sorted[best[j]!]!.id, slots[j]!);
  return out;
}

/**
 * Poste d'un défenseur à 3 joueurs et plus (Ruling 2) : en `defending` ou `covering` face à un attaquant
 * adverse identifié, un poste distinct par défenseur ; sinon (couvreur de sa propre possession, service),
 * le centre de son couloir.
 */
function defenderPositionN(state: GameState, player: PlayerState, roles: readonly PlayerRole[], laneX: number): Vec2 {
  const team = player.team;
  const situation = teamSituation(state, team);
  const attacker = situation === 'defending' || situation === 'covering' ? opposingAttacker(state, team) : null;
  if (!attacker) return { x: laneX, z: sideOf(team) * RECEIVE_DEPTH };
  const defenders = teamPlayers(state.players, team).filter((p) => roles[p.id] === 'defender');
  const slots = defenseSlots(attacker.pos.x, team, defenders.length);
  return assignSlots(defenders, slots).get(player.id) ?? { x: laneX, z: sideOf(team) * RECEIVE_DEPTH };
}

/** Position voulue par le rôle, hors joueur désigné pour le contact. `roles` : rôles de tous les joueurs. */
function rolePosition(state: GameState, player: PlayerState, role: PlayerRole, roles: readonly PlayerRole[]): Vec2 {
  const s = sideOf(player.team);
  const laneX = laneCenterX(player.laneIndex, state.config.playersPerTeam);
  switch (role) {
    case 'server':
      return xz(startPosition(state, player.id));
    case 'receiver':
      return { x: laneX, z: s * RECEIVE_DEPTH };
    case 'setter':
      return { x: 0, z: s * SET_ZONE_DEPTH };
    case 'attacker':
      return { x: laneX, z: s * ATTACK_RUNUP_DEPTH };
    case 'blocker': {
      const x = opposingAttacker(state, player.team)?.pos.x ?? landingXz(state).x;
      return { x, z: s * BLOCK_DEPTH };
    }
    case 'defender': {
      if (state.config.playersPerTeam >= 3) return defenderPositionN(state, player, roles, laneX);
      const attacker = opposingAttacker(state, player.team);
      // Sans attaquant adverse identifié : position de base, au centre du couloir.
      return attacker
        ? { x: DEFENSE_DIAGONAL * attacker.pos.x, z: s * DEFENSE_DEPTH }
        : { x: laneX, z: s * RECEIVE_DEPTH };
    }
  }
}

/**
 * Position voulue du joueur. Le joueur désigné par whoTakesBall vise le point de contact de son geste
 * (pour l'attaque, le point de frappe : il doit y être immobile à l'appui). Pour le contre, on garde
 * l'abscisse du contact mais on reste à BLOCK_DEPTH du filet (les joueurs ne peuvent pas atteindre z = 0).
 */
export function targetPosition(state: GameState, playerId: number): Vec2 {
  const player = findPlayer(state, playerId);
  const roles = assignRoles(state);
  const role = roles[playerId] ?? 'defender';
  if (whoTakesBall(state, player.team) === playerId) {
    const gesture = ROLE_GESTURE[role];
    if (gesture === 'reception') return contactPoint(state, playerId, gesture) ?? landingXz(state);
    if (gesture === 'set' || gesture === 'attack') {
      const c = contactPoint(state, playerId, gesture);
      if (c) return c;
    }
    if (gesture === 'block') {
      const c = contactPoint(state, playerId, gesture);
      if (c) return { x: c.x, z: sideOf(player.team) * BLOCK_DEPTH };
    }
  }
  return rolePosition(state, player, role, roles);
}

/**
 * Abscisse où la frappe de `from` vers `to` franchit le filet. Le frein agit de la même façon sur x et z :
 * la trajectoire est une droite dans le plan xz.
 */
function netCrossingX(from: Vec2, to: Vec2): number {
  const f = Math.abs(from.z) / (Math.abs(from.z) + Math.abs(to.z));
  return from.x + f * (to.x - from.x);
}

/**
 * Visée d'attaque : la cible la plus éloignée du défenseur adverse le plus proche, plus un petit bruit.
 * Une frappe qui franchit le filet dans les mains d'un contreur (adversaire à portée de contre du filet)
 * ne vaut que son bruit ; la feinte, qui lobe le contre, n'est pas concernée.
 * La feinte (visée vers l'arrière) n'est candidate que si tous les défenseurs adverses hors contre
 * sont au-delà de 5 m. Les visées sont ramenées à une norme ≤ 1 (contrat de Command), avant le calcul de la cible.
 * La frappe part de la position au sommet du saut : le saut conserve l'élan (pos + vel · montée).
 */
export function chooseAttackAim(state: GameState, attackerId: number, rng: number): { aim: Vec2; rng: number } {
  const attacker = findPlayer(state, attackerId);
  const team = attacker.team;
  const defenders = teamPlayers(state.players, other(team));
  const block = TUNING.touch.block;
  const blockers = defenders.filter((d) => Math.abs(d.pos.z) <= block.maxNetDistance);
  const lead = jumpApexTicks() / TUNING.tickRate;
  const hitPos: Vec3 = {
    x: attacker.pos.x + attacker.vel.x * lead,
    y: attacker.pos.y,
    z: attacker.pos.z + attacker.vel.z * lead,
  };

  const candidates: Vec2[] = [];
  for (const forward of ATTACK_AIM_FORWARD) {
    for (const x of ATTACK_AIM_X) candidates.push(aimFrom(x, forward, team));
  }
  const fieldDefenders = defenders.filter((d) => !blockers.includes(d));
  if (fieldDefenders.every((d) => Math.abs(d.pos.z) > TIP_MIN_DEFENDER_DEPTH)) {
    candidates.push(aimFrom(0, TIP_AIM_FORWARD, team));
  }

  let best: Vec2 = candidates[0]!;
  let bestScore = -Infinity;
  let r = rng;
  for (const aim of candidates) {
    const { target, isTip } = attackTarget(hitPos, team, aim);
    const nearest = Math.min(...defenders.map((d) => Math.hypot(d.pos.x - target.x, d.pos.z - target.z)));
    const crossX = netCrossingX(hitPos, target);
    const intoBlock = !isTip && blockers.some((b) => Math.abs(crossX - b.pos.x) <= block.halfWidth);
    const noise = rngRange(r, 0, AIM_SCORE_NOISE);
    r = noise.state;
    const score = (intoBlock || !Number.isFinite(nearest) ? 0 : nearest) + noise.value;
    if (score > bestScore) {
      best = aim;
      bestScore = score;
    }
  }
  return { aim: best, rng: r };
}

/** Visée de service : x uniforme dans [−1, 1], composante avant uniforme dans [−0.5, 1] (norme ramenée ≤ 1). */
export function chooseServeAim(state: GameState, serverId: number, rng: number): { aim: Vec2; rng: number } {
  const team = findPlayer(state, serverId).team;
  const x = rngRange(rng, SERVE_AIM_X.min, SERVE_AIM_X.max);
  const forward = rngRange(x.state, SERVE_AIM_FORWARD.min, SERVE_AIM_FORWARD.max);
  return { aim: aimFrom(x.value, forward.value, team), rng: forward.state };
}
