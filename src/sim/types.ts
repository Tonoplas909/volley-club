export type Vec2 = { x: number; z: number };
export type Vec3 = { x: number; y: number; z: number };
export type TeamId = 0 | 1;
export type Gesture = 'serve' | 'reception' | 'set' | 'attack' | 'block' | 'groundHit';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type QualityTier = 'perfect' | 'good' | 'ok' | 'miss';

/** Entrée d'un joueur pour un tick. move/aim : norme ≤ 1, repère terrain. */
export type Command = {
  move: Vec2;
  aim: Vec2;
  actionPressed: boolean;
  divePressed: boolean;
  /** Point visé au sol (repère terrain), ou null = visée par `aim` (IA, comportement d'avant l'Attaque v2). */
  aimPoint: Vec2 | null;
  /** 0..1, utilisé quand un appui Action démarre une attaque ; 0.5 = saut actuel. */
  jumpCharge: number;
  /** Front montant du bouton feinte. */
  tipPressed: boolean;
  /** Front montant du bouton frappe au sol. */
  groundHitPressed: boolean;
};

/** Trajectoire analytique : temps t = (tick - startTick) / 60. */
export type Trajectory = { origin: Vec3; velocity: Vec3; startTick: number };

export type BallMode = 'held' | 'flying' | 'dead';
export type BallState = {
  mode: BallMode;
  traj: Trajectory;
  pos: Vec3;
  lastTouch: { playerId: number; team: TeamId; gesture: Gesture; tick: number } | null;
};

export type PendingGesture = {
  gesture: 'attack' | 'block' | 'toss' | 'dive';
  pressTick: number;
  resolveTick: number;
  quality: number | null; // null = geste joué mais ballon non touché (raté)
  aim: Vec2;
  /** Attaque jouée en feinte (spec Attaque v2 § 6) ; false pour les autres gestes. */
  tip: boolean;
  /** Point visé à l'appui, de secours si la commande du tick de frappe n'en a pas ; null = visée par `aim`. */
  aimPoint: Vec2 | null;
};

export type PlayerRole = 'server' | 'receiver' | 'setter' | 'attacker' | 'blocker' | 'defender';

/** Plongeon en cours : tick de départ, position de départ et direction (normalisée) de la glissade. */
export type DiveState = { startTick: number; from: Vec3; dir: Vec2 };

export type PlayerState = {
  id: number;
  team: TeamId;
  laneIndex: number;
  isHuman: boolean;
  pos: Vec3;            // y = hauteur des pieds (0 au sol)
  vel: Vec2;
  facing: number;       // radians, 0 = regarde vers +z
  jumpStartTick: number | null;
  /** Hauteur du saut en cours (m) ; TUNING.player.jumpHeight par défaut. */
  jumpHeight: number;
  lockedUntilTick: number;
  pending: PendingGesture | null;
  dive: DiveState | null;
  /** Premier tick où un nouveau plongeon est permis (recharge). */
  diveReadyTick: number;
};

export type RallyState = {
  touchingTeam: TeamId | null;
  touches: number;          // touches consécutives de touchingTeam
  lastToucherId: number | null;
  /** Auteur de la 1re touche de la possession en cours (touchingTeam), null avant toute touche. */
  firstToucherId: number | null;
};

export type Score = {
  points: [number, number];
  sets: [number, number];
  setIndex: number;                 // 0-based
  servingTeam: TeamId;
  serverIndex: [number, number];    // rang (laneIndex) du serveur actuel/dernier de chaque équipe, -1 si pas encore servi dans le set
  firstServingTeam: TeamId;         // équipe ayant servi en premier dans le set courant
};

export type MatchFormat = 'standard' | 'quick';
export type MatchConfig = {
  format: MatchFormat;
  playersPerTeam: number;
  humanPlayerId: number | null;     // null = IA contre IA
  difficulty: { teammate: Difficulty; opponents: Difficulty };
  assistZone: boolean;
  seed: number;
};

export type MatchPhase = 'placement' | 'serve' | 'rally' | 'pointScored' | 'setEnd' | 'matchEnd';

export type PointReason =
  | 'landedIn' | 'out' | 'fourTouches' | 'doubleTouch' | 'antenna' | 'serveFault' | 'serveTimeout';

/**
 * Détail du jugement d'un appui par la simulation (evaluatePress). `null` = non défini ou raté :
 * placement hors portée, timing hors fenêtre, distance ou écart inconnus (pas d'instant idéal).
 */
export type PressBreakdown = {
  placement: number | null; // null = hors portée
  timing: number | null;    // null = hors fenêtre
  distance: number | null;  // m, comme utilisé par la sim ; null si pas d'instant idéal
  deltaTicks: number | null; // appui − instant idéal ; null si le ballon n'atteint jamais la hauteur de contact
};

/** Cause portée par un `whiff` quand le détail du `press` ne suffit pas à l'expliquer. */
export type WhiffCause = 'ballChanged' | 'blockMissed';

export type GameEvent =
  | { type: 'touch'; playerId: number; gesture: Gesture; quality: number; tier: QualityTier; dive?: true }
  | { type: 'press'; playerId: number; gesture: Gesture; quality: number | null; breakdown: PressBreakdown }
  | { type: 'whiff'; playerId: number; gesture: Gesture; cause?: WhiffCause }
  | { type: 'dive'; playerId: number }
  | { type: 'net'; team: TeamId }
  | { type: 'point'; winner: TeamId; reason: PointReason }
  | { type: 'setEnd'; winner: TeamId }
  | { type: 'matchEnd'; winner: TeamId };

export type GameState = {
  tick: number;
  config: MatchConfig;
  phase: MatchPhase;
  phaseStartTick: number;
  players: PlayerState[];
  ball: BallState;
  rally: RallyState;
  score: Score;
  rng: number;
  lastPoint: { winner: TeamId; reason: PointReason } | null;
  matchWinner: TeamId | null;
  events: GameEvent[];      // événements produits par le dernier step uniquement
};
