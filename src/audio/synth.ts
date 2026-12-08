import type { SoundCue, SoundKind } from './sounds';

/**
 * Moteur audio : synthétise les `SoundCue` avec Web Audio (oscillateurs, bruit filtré, enveloppes),
 * sans aucun fichier audio. Il ne fait pas partie de la simulation : `Math.random` y est permis.
 *
 * Il est protégé de bout en bout : sans Web Audio, ou si le navigateur refuse quoi que ce soit,
 * chaque méthode ne fait rien plutôt que de lever.
 */
export interface Synth {
  /** Crée le contexte (une seule fois) ou le reprend s'il est suspendu. À appeler dans un geste de l'utilisateur. */
  unlock(): void;
  /** Joue les indications. Ne fait rien sans contexte, son coupé ou pause. */
  play(cues: readonly SoundCue[]): void;
  /** Volume principal, borné à [0, 1]. Une valeur non numérique est ignorée. */
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  /** Suspend le contexte en pause, le reprend à la sortie. */
  setPaused(p: boolean): void;
}

/** Volume principal par défaut (60 %). */
const DEFAULT_VOLUME = 0.6;
/** Gain du bus « sifflet et foule », relatif aux impacts (qui passent à 1). */
const AMBIENCE_GAIN = 0.5;
/** Variation de hauteur (±5 %) et de filtre (±10 %) entre deux sons identiques. */
const PITCH_VARIATION = 0.05;
const FILTER_VARIATION = 0.1;
/** Avance (s) pour ne jamais programmer un son dans le passé. */
const LOOKAHEAD = 0.005;
/** Marge (s) entre la fin de l'enveloppe et l'arrêt de la source. */
const STOP_MARGIN = 0.01;
/** Gain plancher : les rampes exponentielles ne peuvent pas viser 0. */
const FLOOR = 0.0001;
/** Une indication d'intensité 0 reste audible : gain = 0,3 + 0,7 · intensité. */
const MIN_LEVEL = 0.3;
/** Constante de temps (s) des changements de volume : évite les claquements. */
const VOLUME_SMOOTHING = 0.02;
/** Durée (s) des tampons de bruit et d'applaudissements. */
const BUFFER_SECONDS = 2;

type Graph = {
  ctx: AudioContext;
  master: GainNode;
  /** Bus des impacts (gain 1). */
  impacts: GainNode;
  /** Bus du sifflet et de la foule (gain 0,5). */
  ambience: GainNode;
  /** Bruit blanc. */
  noise: AudioBuffer;
  /** Crépitement de claquements de mains. */
  claps: AudioBuffer;
};

/** Ce qu'un son sait de lui-même au moment d'être programmé. */
type Voice = {
  g: Graph;
  /** Instant de départ (s, horloge du contexte). */
  t: number;
  /** Gain d'intensité, de 0,3 à 1. */
  level: number;
  /** Facteur de hauteur, 1 ± 5 %. */
  pitch: number;
  /** Facteur de fréquence de coupure des filtres, 1 ± 10 %. */
  tone: number;
};

type AudioContextConstructor = new () => AudioContext;

function defaultContext(): AudioContext | null {
  const scope = globalThis as { AudioContext?: AudioContextConstructor; webkitAudioContext?: AudioContextConstructor };
  const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
  return Constructor ? new Constructor() : null;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Absorbe un éventuel rejet : `resume()` et `suspend()` renvoient une promesse que le navigateur peut refuser. */
function swallow(result: unknown): void {
  Promise.resolve(result).catch(() => undefined);
}

// ---------------------------------------------------------------------------------------------
// Briques de synthèse
// ---------------------------------------------------------------------------------------------

/** Enveloppe d'impact : montée linéaire très courte, puis chute exponentielle jusqu'à `dur`. */
function impactEnvelope(param: AudioParam, t: number, peak: number, attack: number, dur: number): void {
  param.setValueAtTime(FLOOR, t);
  param.linearRampToValueAtTime(Math.max(peak, FLOOR * 2), t + attack);
  param.exponentialRampToValueAtTime(FLOOR, t + dur);
}

type NoiseOptions = {
  type: BiquadFilterType;
  /** Fréquence de coupure ou centrale (Hz), et fréquence d'arrivée si le filtre balaie. */
  freq: number;
  freqEnd?: number;
  q: number;
  /** Retard (s) par rapport au départ du son. */
  start?: number;
  dur: number;
  attack: number;
  peak: number;
  bus: 'impacts' | 'ambience';
  source?: 'noise' | 'claps';
};

/** Une salve de bruit (ou de claquements) filtrée, avec son enveloppe. */
function noiseBurst(v: Voice, o: NoiseOptions): void {
  const { ctx } = v.g;
  const t = v.t + (o.start ?? 0);
  const buffer = o.source === 'claps' ? v.g.claps : v.g.noise;

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = o.type;
  filter.frequency.setValueAtTime(o.freq * v.tone, t);
  if (o.freqEnd !== undefined) filter.frequency.exponentialRampToValueAtTime(o.freqEnd * v.tone, t + o.dur);
  filter.Q.value = o.q;

  const gain = ctx.createGain();
  impactEnvelope(gain.gain, t, o.peak * v.level, o.attack, o.dur);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(v.g[o.bus]);

  // Un point de départ au hasard dans le tampon : deux salves successives ne sont jamais identiques.
  const offset = Math.random() * Math.max(0, buffer.duration - o.dur - STOP_MARGIN - 0.05);
  source.start(t, offset);
  source.stop(t + o.dur + STOP_MARGIN);
}

type ToneOptions = {
  type: 'sine' | 'triangle';
  freq: number;
  freqEnd?: number;
  start?: number;
  dur: number;
  attack: number;
  peak: number;
};

/** Une courte note grave (corps de l'impact), dont la hauteur retombe. Toujours dans les impacts. */
function tone(v: Voice, o: ToneOptions): void {
  const { ctx } = v.g;
  const t = v.t + (o.start ?? 0);

  const osc = ctx.createOscillator();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.freq * v.pitch, t);
  if (o.freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(o.freqEnd * v.pitch, t + o.dur);

  const gain = ctx.createGain();
  impactEnvelope(gain.gain, t, o.peak * v.level, o.attack, o.dur);

  osc.connect(gain);
  gain.connect(v.g.impacts);
  osc.start(t);
  osc.stop(t + o.dur + STOP_MARGIN);
}

/**
 * Un coup de sifflet : sinusoïde aiguë à léger vibrato (la « bille »), tenue puis coupée net.
 * Sinusoïde seulement : pas de signal carré, qui serait agressif.
 */
function whistle(v: Voice, start: number, dur: number, peak: number): void {
  const { ctx } = v.g;
  const t = v.t + start;
  const freq = 2500 * v.pitch;
  const level = Math.max(peak * v.level, FLOOR * 2);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 32;
  const depth = ctx.createGain();
  depth.gain.value = freq * 0.025; // profondeur du vibrato en Hz, pas un gain audio
  lfo.connect(depth);
  depth.connect(osc.frequency);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(FLOOR, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.012);
  gain.gain.setValueAtTime(level, t + dur - 0.03);
  gain.gain.linearRampToValueAtTime(FLOOR, t + dur);

  osc.connect(gain);
  gain.connect(v.g.ambience);
  osc.start(t);
  osc.stop(t + dur + STOP_MARGIN);
  lfo.start(t);
  lfo.stop(t + dur + STOP_MARGIN);
}

/** Plusieurs coups de sifflet à la suite ; le dernier est plus long. */
function whistles(v: Voice, count: number, gap: number, dur: number, lastDur: number, peak: number): void {
  for (let i = 0; i < count; i += 1) {
    whistle(v, i * gap, i === count - 1 ? lastDur : dur, peak);
  }
}

// ---------------------------------------------------------------------------------------------
// Les sons (spec § 4.2). Durées d'enveloppe en secondes ; chaque son finit au plus ~0,3 s après
// son départ pour les impacts, et avant 1,5 s pour le sifflet et la foule.
// ---------------------------------------------------------------------------------------------

/** « Pouf » mat : bruit passe-bas et courte sinusoïde grave. */
function bump(v: Voice): void {
  noiseBurst(v, { type: 'lowpass', freq: 900, q: 0.7, dur: 0.14, attack: 0.004, peak: 0.9, bus: 'impacts' });
  tone(v, { type: 'sine', freq: 150, freqEnd: 70, dur: 0.16, attack: 0.003, peak: 0.5 });
}

/** Claquement sec de l'attaque : bruit passe-haut à attaque très courte. */
function spike(v: Voice): void {
  noiseBurst(v, { type: 'highpass', freq: 1900, q: 0.7, dur: 0.09, attack: 0.001, peak: 0.45, bus: 'impacts' });
  tone(v, { type: 'sine', freq: 260, freqEnd: 120, dur: 0.07, attack: 0.002, peak: 0.3 });
}

/** Claquement moyen du service. */
function serve(v: Voice): void {
  noiseBurst(v, { type: 'bandpass', freq: 1400, q: 0.9, dur: 0.12, attack: 0.002, peak: 0.6, bus: 'impacts' });
  tone(v, { type: 'sine', freq: 200, freqEnd: 100, dur: 0.11, attack: 0.002, peak: 0.35 });
}

/** Frappe au sol : le claquement de l'attaque, un peu plus mat. */
function groundHit(v: Voice): void {
  noiseBurst(v, { type: 'bandpass', freq: 1000, q: 0.8, dur: 0.11, attack: 0.002, peak: 0.55, bus: 'impacts' });
  tone(v, { type: 'sine', freq: 170, freqEnd: 85, dur: 0.11, attack: 0.002, peak: 0.4 });
}

/** Contre : claquement double et court. */
function block(v: Voice): void {
  noiseBurst(v, { type: 'bandpass', freq: 1700, q: 1, dur: 0.06, attack: 0.001, peak: 0.5, bus: 'impacts' });
  noiseBurst(v, { type: 'bandpass', freq: 1700, q: 1, start: 0.075, dur: 0.06, attack: 0.001, peak: 0.4, bus: 'impacts' });
  tone(v, { type: 'sine', freq: 200, freqEnd: 110, dur: 0.06, attack: 0.002, peak: 0.25 });
}

/** Touche en plongeon : un « pouf » et un souffle de sable. */
function diveTouch(v: Voice): void {
  noiseBurst(v, { type: 'lowpass', freq: 800, q: 0.7, dur: 0.13, attack: 0.004, peak: 0.8, bus: 'impacts' });
  tone(v, { type: 'sine', freq: 140, freqEnd: 65, dur: 0.15, attack: 0.003, peak: 0.45 });
  noiseBurst(v, { type: 'bandpass', freq: 2600, q: 0.5, dur: 0.22, attack: 0.025, peak: 0.3, bus: 'impacts' });
}

/** Raté : souffle d'air bref (« fsst »). */
function whiff(v: Voice): void {
  noiseBurst(v, { type: 'bandpass', freq: 3200, freqEnd: 1400, q: 1.2, dur: 0.14, attack: 0.02, peak: 0.7, bus: 'impacts' });
}

/** Plongeon : glissade dans le sable (250 ms). */
function dive(v: Voice): void {
  noiseBurst(v, { type: 'bandpass', freq: 1800, freqEnd: 600, q: 0.6, dur: 0.25, attack: 0.04, peak: 0.8, bus: 'impacts' });
}

/** Filet : vibration (bruit en bande étroite, un peu moins de 300 ms) et grave « twang ». */
function net(v: Voice): void {
  noiseBurst(v, { type: 'bandpass', freq: 650, q: 4, dur: 0.27, attack: 0.006, peak: 0.9, bus: 'impacts' });
  tone(v, { type: 'triangle', freq: 120, freqEnd: 95, dur: 0.27, attack: 0.005, peak: 0.2 });
}

/** Clameur qui monte : deux couches de bruit en bande, dont la brillance et le volume croissent. */
function cheer(v: Voice, start: number, dur: number, peak: number): void {
  const attack = dur * 0.5;
  noiseBurst(v, { type: 'bandpass', freq: 600, freqEnd: 1500, q: 0.5, start, dur, attack, peak, bus: 'ambience' });
  noiseBurst(v, { type: 'bandpass', freq: 350, freqEnd: 550, q: 1, start, dur, attack, peak: peak * 0.7, bus: 'ambience' });
}

/** Applaudissements : crépitement de claquements de mains, filtré en bande. */
function applause(v: Voice, start: number, dur: number, peak: number, freq: number): void {
  noiseBurst(v, {
    type: 'bandpass', freq, q: 0.5, start, dur, attack: Math.min(0.2, dur * 0.2), peak, bus: 'ambience', source: 'claps',
  });
}

/** Point gagné : coup de sifflet court et clameur de foule qui monte. */
function pointWon(v: Voice): void {
  whistle(v, 0, 0.3, 0.3);
  cheer(v, 0.1, 1.2, 0.8);
}

/** Point perdu : coup de sifflet court et murmure déçu (foule grave, brève). */
function pointLost(v: Voice): void {
  whistle(v, 0, 0.3, 0.3);
  noiseBurst(v, { type: 'lowpass', freq: 700, freqEnd: 300, q: 0.7, start: 0.15, dur: 0.8, attack: 0.2, peak: 0.9, bus: 'ambience' });
}

/** Fin de set : double coup de sifflet et applaudissements. */
function setEnd(v: Voice): void {
  whistles(v, 2, 0.26, 0.2, 0.2, 0.3);
  applause(v, 0.15, 1.25, 0.8, 2400);
}

/** Victoire : triple coup de sifflet et longue clameur. */
function matchWon(v: Voice): void {
  whistles(v, 3, 0.27, 0.2, 0.45, 0.3);
  cheer(v, 0.1, 1.35, 0.9);
  applause(v, 0.4, 1.05, 0.5, 2400);
}

/** Défaite : triple coup de sifflet et applaudissements polis. */
function matchLost(v: Voice): void {
  whistles(v, 3, 0.27, 0.2, 0.45, 0.3);
  applause(v, 0.2, 1.2, 0.45, 1800);
}

const VOICES: Record<SoundKind, (v: Voice) => void> = {
  bump, spike, serve, groundHit, block, diveTouch, whiff, dive, net,
  pointWon, pointLost, setEnd, matchWon, matchLost,
};

// ---------------------------------------------------------------------------------------------
// Graphe audio
// ---------------------------------------------------------------------------------------------

/** Bruit blanc, dans [-1, 1]. */
function fillNoise(data: Float32Array): void {
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
}

/** Crépitement : des claquements brefs (quelques ms) d'amplitude variable, à raison de ~300 par seconde. */
function fillClaps(data: Float32Array, sampleRate: number): void {
  const density = 300 / sampleRate;
  const decay = Math.exp(-1 / (0.002 * sampleRate));
  let amplitude = 0;
  for (let i = 0; i < data.length; i += 1) {
    if (Math.random() < density) amplitude = 0.4 + 0.6 * Math.random();
    data[i] = (Math.random() * 2 - 1) * amplitude;
    amplitude *= decay;
  }
}

function makeBuffer(ctx: AudioContext, fill: (data: Float32Array) => void): AudioBuffer {
  const length = Math.max(1, Math.ceil(ctx.sampleRate * BUFFER_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  fill(buffer.getChannelData(0));
  return buffer;
}

/** master → destination ; impacts (×1) et ambience (×0,5) → master. */
function buildGraph(ctx: AudioContext, volume: number): Graph {
  const master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);

  const impacts = ctx.createGain();
  impacts.connect(master);

  const ambience = ctx.createGain();
  ambience.gain.value = AMBIENCE_GAIN;
  ambience.connect(master);

  const noise = makeBuffer(ctx, fillNoise);
  const claps = makeBuffer(ctx, (data) => fillClaps(data, ctx.sampleRate));
  return { ctx, master, impacts, ambience, noise, claps };
}

/** Facteur 1 ± `amount`, tiré d'une suite de Weyl : varie sans cesse, sans jamais se répéter de près. */
function wobble(counter: number, step: number, amount: number): number {
  const x = counter * step + 0.37;
  return 1 + amount * ((x - Math.floor(x)) * 2 - 1);
}

export function createSynth(makeContext: () => AudioContext | null = defaultContext): Synth {
  let graph: Graph | null = null;
  let volume = DEFAULT_VOLUME;
  let muted = false;
  let paused = false;
  /** Compteur de variante : il tourne à chaque son joué (anti-répétition). */
  let counter = 0;

  const effectiveVolume = (): number => (muted ? 0 : volume);

  /** Le graphe courant, ou null s'il n'y en a pas (ou si son contexte a été fermé). */
  const current = (): Graph | null => {
    if (graph !== null && graph.ctx.state === 'closed') graph = null;
    return graph;
  };

  const applyVolume = (g: Graph): void => {
    g.master.gain.setTargetAtTime(effectiveVolume(), g.ctx.currentTime, VOLUME_SMOOTHING);
  };

  /** Suspend ou reprend le contexte selon l'état de pause (sans rien faire s'il est déjà dans le bon état). */
  const syncRunState = (ctx: AudioContext): void => {
    if (paused) {
      if (ctx.state !== 'suspended') swallow(ctx.suspend());
    } else if (ctx.state !== 'running') {
      swallow(ctx.resume());
    }
  };

  const playCue = (g: Graph, cue: SoundCue): void => {
    counter = (counter + 1) % 1_000_000;
    const voice: Voice = {
      g,
      t: g.ctx.currentTime + LOOKAHEAD,
      level: MIN_LEVEL + (1 - MIN_LEVEL) * clamp01(cue.intensity),
      pitch: wobble(counter, 0.6180339887, PITCH_VARIATION),
      tone: wobble(counter, 0.7548776662, FILTER_VARIATION),
    };
    VOICES[cue.kind](voice);
  };

  return {
    unlock(): void {
      try {
        if (current() === null) {
          const ctx = makeContext();
          if (ctx === null) return;
          try {
            graph = buildGraph(ctx, effectiveVolume());
          } catch {
            swallow(ctx.close()); // contexte inutilisable : on le libère et on réessaiera au prochain déblocage
            return;
          }
        }
        if (graph !== null) syncRunState(graph.ctx);
      } catch {
        // Web Audio refusé ou absent : le jeu continue sans son.
      }
    },

    play(cues: readonly SoundCue[]): void {
      try {
        const g = current();
        // Contexte pas encore « running » (reprise refusée ou en cours, état « interrupted ») : `currentTime` est
        // figé, les sons seraient tous programmés au même instant puis joués en rafale à la reprise.
        if (g === null || muted || paused || g.ctx.state !== 'running') return;
        for (const cue of cues) {
          try {
            playCue(g, cue);
          } catch {
            // un son qui échoue n'empêche pas les suivants
          }
        }
      } catch {
        // rien à faire
      }
    },

    setVolume(v: number): void {
      try {
        if (typeof v !== 'number' || Number.isNaN(v)) return;
        volume = clamp01(v);
        const g = current();
        if (g !== null) applyVolume(g);
      } catch {
        // rien à faire
      }
    },

    setMuted(m: boolean): void {
      try {
        muted = m;
        const g = current();
        if (g !== null) applyVolume(g);
      } catch {
        // rien à faire
      }
    },

    setPaused(p: boolean): void {
      try {
        paused = p;
        const g = current();
        if (g !== null) syncRunState(g.ctx);
      } catch {
        // rien à faire
      }
    },
  };
}
