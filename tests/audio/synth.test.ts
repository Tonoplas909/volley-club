import { describe, expect, it } from 'vitest';
import type { SoundCue, SoundKind } from '../../src/audio/sounds';
import { createSynth } from '../../src/audio/synth';
import type { Synth } from '../../src/audio/synth';

/**
 * Faux contexte Web Audio : il n'y a ni DOM ni Web Audio dans l'environnement de test (Node).
 * Le moteur n'est donc vérifié qu'à travers la fabrique injectée, avec ce double qui enregistre
 * les nœuds créés, leurs liaisons et les temps de début / fin.
 */
type ParamCall = { method: string; args: number[] };

class FakeParam {
  readonly calls: ParamCall[] = [];
  private current: number;
  constructor(initial = 0) {
    this.current = initial;
  }
  get value(): number {
    return this.current;
  }
  set value(v: number) {
    this.current = v;
    this.calls.push({ method: 'value', args: [v] });
  }
  setValueAtTime(v: number, t: number): this {
    this.current = v;
    this.calls.push({ method: 'setValueAtTime', args: [v, t] });
    return this;
  }
  linearRampToValueAtTime(v: number, t: number): this {
    this.current = v;
    this.calls.push({ method: 'linearRampToValueAtTime', args: [v, t] });
    return this;
  }
  exponentialRampToValueAtTime(v: number, t: number): this {
    this.current = v;
    this.calls.push({ method: 'exponentialRampToValueAtTime', args: [v, t] });
    return this;
  }
  setTargetAtTime(v: number, t: number, c: number): this {
    this.current = v;
    this.calls.push({ method: 'setTargetAtTime', args: [v, t, c] });
    return this;
  }
  cancelScheduledValues(t: number): this {
    this.calls.push({ method: 'cancelScheduledValues', args: [t] });
    return this;
  }
  /** Valeurs numériques passées aux rampes et aux affectations. */
  get values(): number[] {
    return this.calls.map((c) => c.args[0]).filter((v): v is number => typeof v === 'number');
  }
  /** La première valeur programmée (valeur initiale d'une enveloppe ou d'une hauteur). */
  get first(): number | undefined {
    return this.calls[0]?.args[0];
  }
  /** Vrai si le paramètre a une enveloppe (rampe, cible ou valeur à un instant), pas seulement un réglage fixe. */
  get automated(): boolean {
    return this.calls.some((c) => c.method !== 'value');
  }
}

class FakeNode {
  readonly outputs: unknown[] = [];
  connect<T>(destination: T): T {
    this.outputs.push(destination);
    return destination;
  }
  disconnect(): void {
    this.outputs.length = 0;
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
}

class FakeFilter extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  readonly gain = new FakeParam(0);
}

class FakeSourceBase extends FakeNode {
  startAt: number | null = null;
  stopAt: number | null = null;
  start(when = 0): void {
    this.startAt = when;
  }
  stop(when = 0): void {
    this.stopAt = when;
  }
}

class FakeOscillator extends FakeSourceBase {
  type = 'sine';
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
}

class FakeBuffer {
  readonly duration: number;
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.duration = length / sampleRate;
  }
  getChannelData(): Float32Array {
    return new Float32Array(this.length);
  }
}

class FakeBufferSource extends FakeSourceBase {
  buffer: FakeBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeParam(1);
  readonly detune = new FakeParam(0);
}

class FakeContext {
  currentTime = 10;
  sampleRate = 44100;
  state: 'running' | 'suspended' | 'closed' = 'running';
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly filters: FakeFilter[] = [];
  readonly oscillators: FakeOscillator[] = [];
  readonly bufferSources: FakeBufferSource[] = [];
  readonly buffers: FakeBuffer[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;

  resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.state = 'suspended';
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
    return Promise.resolve();
  }
  createGain(): FakeGain {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }
  createBiquadFilter(): FakeFilter {
    const node = new FakeFilter();
    this.filters.push(node);
    return node;
  }
  createOscillator(): FakeOscillator {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }
  createBufferSource(): FakeBufferSource {
    const node = new FakeBufferSource();
    this.bufferSources.push(node);
    return node;
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    const buffer = new FakeBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  get sources(): FakeSourceBase[] {
    return [...this.oscillators, ...this.bufferSources];
  }
  get startedSources(): FakeSourceBase[] {
    return this.sources.filter((s) => s.startAt !== null);
  }
  /** Le gain principal : le seul gain branché directement sur la destination. */
  get master(): FakeGain {
    const found = this.gains.filter((g) => g.outputs.includes(this.destination));
    expect(found).toHaveLength(1);
    return found[0]!;
  }
}

function harness(): { ctx: FakeContext; make: () => AudioContext; calls: () => number } {
  const ctx = new FakeContext();
  let calls = 0;
  return {
    ctx,
    make: () => {
      calls += 1;
      return ctx as unknown as AudioContext;
    },
    calls: () => calls,
  };
}

const ALL_KINDS: SoundKind[] = [
  'bump', 'spike', 'serve', 'groundHit', 'block', 'diveTouch', 'whiff', 'dive', 'net',
  'pointWon', 'pointLost', 'setEnd', 'matchWon', 'matchLost',
];
const IMPACT_KINDS: SoundKind[] = ['bump', 'spike', 'serve', 'groundHit', 'block', 'diveTouch', 'whiff', 'dive', 'net'];
const CROWD_KINDS: SoundKind[] = ['pointWon', 'pointLost', 'setEnd', 'matchWon', 'matchLost'];

const cue = (kind: SoundKind, intensity = 0.7): SoundCue => ({ kind, intensity });
const EVERY_CUE: SoundCue[] = ALL_KINDS.map((k) => cue(k));

/** Appelle chaque méthode du moteur dans tous les états utiles : aucune ne doit lever. */
function exerciseAll(synth: Synth): void {
  synth.play(EVERY_CUE);
  synth.setVolume(0.3);
  synth.setVolume(5);
  synth.setVolume(-1);
  synth.setVolume(Number.NaN);
  synth.setMuted(true);
  synth.play(EVERY_CUE);
  synth.setMuted(false);
  synth.unlock();
  synth.play(EVERY_CUE);
  synth.setPaused(true);
  synth.play(EVERY_CUE);
  synth.setPaused(false);
  synth.unlock();
  synth.play([]);
  synth.play(EVERY_CUE);
}

/** Fin de vie (stop) la plus tardive parmi les sources démarrées, relative à `ctx.currentTime`. */
function longestSource(ctx: FakeContext): number {
  const ends = ctx.startedSources.map((s) => {
    expect(s.stopAt).not.toBeNull();
    return (s.stopAt as number) - ctx.currentTime;
  });
  return Math.max(...ends);
}

describe('createSynth : sans Web Audio (vigilance 4)', () => {
  it('avec une fabrique qui renvoie null, toutes les méthodes s\'appellent sans exception', () => {
    const synth = createSynth(() => null);
    expect(() => exerciseAll(synth)).not.toThrow();
  });

  it('avec une fabrique qui lève, toutes les méthodes s\'appellent sans exception', () => {
    const synth = createSynth(() => {
      throw new Error('Web Audio indisponible');
    });
    expect(() => exerciseAll(synth)).not.toThrow();
  });

  it('une fabrique qui lève n\'empêche pas de réessayer au déblocage suivant', () => {
    const h = harness();
    let fail = true;
    const synth = createSynth(() => {
      if (fail) throw new Error('refus du navigateur');
      return h.make();
    });
    synth.unlock();
    synth.play([cue('bump')]);
    expect(h.ctx.startedSources).toHaveLength(0);
    fail = false;
    synth.unlock();
    synth.play([cue('bump')]);
    expect(h.ctx.startedSources.length).toBeGreaterThan(0);
  });

  it('un contexte dont les méthodes lèvent ne fait lever aucune méthode du moteur', () => {
    const throwing = (): never => {
      throw new Error('boum');
    };
    const ctx = new FakeContext();
    ctx.createOscillator = throwing;
    ctx.createBufferSource = throwing;
    ctx.resume = throwing;
    ctx.suspend = throwing;
    const synth = createSynth(() => ctx as unknown as AudioContext);
    expect(() => exerciseAll(synth)).not.toThrow();

    const broken = new FakeContext();
    broken.createGain = throwing;
    const synth2 = createSynth(() => broken as unknown as AudioContext);
    expect(() => exerciseAll(synth2)).not.toThrow();
  });

  it('un resume() ou suspend() rejeté ne provoque pas de rejet non géré', async () => {
    const ctx = new FakeContext();
    ctx.state = 'suspended';
    ctx.resume = () => Promise.reject(new Error('politique de lecture automatique'));
    ctx.suspend = () => Promise.reject(new Error('refusé'));
    const synth = createSynth(() => ctx as unknown as AudioContext);
    synth.unlock();
    synth.setPaused(true);
    synth.setPaused(false);
    synth.play([cue('bump')]);
    // laisse passer les micro-tâches : un rejet non géré ferait échouer toute la série
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(true).toBe(true);
  });

  it('un son qui échoue n\'empêche pas les suivants de la même liste', () => {
    const h = harness();
    const original = h.ctx.createOscillator.bind(h.ctx);
    let first = true;
    h.ctx.createOscillator = () => {
      if (first) {
        first = false;
        throw new Error('échec ponctuel');
      }
      return original();
    };
    const synth = createSynth(h.make);
    synth.unlock();
    expect(() => synth.play([cue('bump'), cue('bump')])).not.toThrow();
    expect(h.ctx.oscillators.some((o) => o.startAt !== null)).toBe(true);
  });
});

describe('createSynth : contexte paresseux et déblocage', () => {
  it('ne crée aucun contexte avant unlock(), et play() ne fait rien d\'ici là', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.play(EVERY_CUE);
    synth.setVolume(0.4);
    synth.setMuted(false);
    synth.setPaused(true);
    synth.setPaused(false);
    expect(h.calls()).toBe(0);
    expect(h.ctx.sources).toHaveLength(0);
    expect(h.ctx.resumeCalls + h.ctx.suspendCalls).toBe(0);
  });

  it('unlock() crée le contexte une seule fois', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.unlock();
    synth.unlock();
    expect(h.calls()).toBe(1);
  });

  it('unlock() reprend un contexte suspendu', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    h.ctx.state = 'suspended';
    synth.unlock();
    expect(h.ctx.resumeCalls).toBeGreaterThan(0);
    expect(h.ctx.state).toBe('running');
    expect(h.calls()).toBe(1);
  });

  it('unlock() ne reprend pas un contexte déjà en marche', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    const resumes = h.ctx.resumeCalls;
    synth.unlock();
    expect(h.ctx.resumeCalls).toBe(resumes);
  });

  it('unlock() recrée le contexte s\'il a été fermé', () => {
    const first = new FakeContext();
    const second = new FakeContext();
    const queue = [first, second];
    const synth = createSynth(() => queue.shift() as unknown as AudioContext);
    synth.unlock();
    first.state = 'closed';
    synth.unlock();
    synth.play([cue('bump')]);
    expect(second.startedSources.length).toBeGreaterThan(0);
  });

  it('play() ne fait rien avec une liste vide', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.play([]);
    expect(h.ctx.startedSources).toHaveLength(0);
  });

  it('les tampons de bruit sont créés une fois, pas à chaque son', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    const buffers = h.ctx.buffers.length;
    for (let i = 0; i < 12; i += 1) synth.play(EVERY_CUE);
    expect(h.ctx.buffers.length).toBe(buffers);
  });
});

describe('createSynth : volume, coupure et pause', () => {
  it('le volume par défaut est 0,6', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    expect(h.ctx.master.gain.value).toBeCloseTo(0.6, 10);
  });

  it('setVolume règle le gain principal, borné à [0, 1], et ignore les valeurs invalides', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.setVolume(0.25);
    expect(h.ctx.master.gain.value).toBeCloseTo(0.25, 10);
    synth.setVolume(3);
    expect(h.ctx.master.gain.value).toBe(1);
    synth.setVolume(-3);
    expect(h.ctx.master.gain.value).toBe(0);
    synth.setVolume(0.4);
    synth.setVolume(Number.NaN);
    expect(h.ctx.master.gain.value).toBeCloseTo(0.4, 10);
  });

  it('le volume et la coupure réglés avant unlock() sont appliqués à la création', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.setVolume(0.2);
    synth.unlock();
    expect(h.ctx.master.gain.value).toBeCloseTo(0.2, 10);

    const h2 = harness();
    const synth2 = createSynth(h2.make);
    synth2.setMuted(true);
    synth2.unlock();
    expect(h2.ctx.master.gain.value).toBe(0);
    synth2.play(EVERY_CUE);
    expect(h2.ctx.startedSources).toHaveLength(0);
  });

  it('couper met le gain principal à 0 et rien ne joue ; rétablir rend le volume réglé', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.setVolume(0.8);
    synth.setMuted(true);
    expect(h.ctx.master.gain.value).toBe(0);
    synth.play(EVERY_CUE);
    expect(h.ctx.startedSources).toHaveLength(0);

    synth.setMuted(false);
    expect(h.ctx.master.gain.value).toBeCloseTo(0.8, 10);
    synth.play([cue('bump')]);
    expect(h.ctx.startedSources.length).toBeGreaterThan(0);
  });

  it('changer le volume pendant la coupure ne rétablit pas le son', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.setMuted(true);
    synth.setVolume(0.9);
    expect(h.ctx.master.gain.value).toBe(0);
    synth.setMuted(false);
    expect(h.ctx.master.gain.value).toBeCloseTo(0.9, 10);
  });

  it('setPaused(true) suspend le contexte, setPaused(false) le reprend', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.setPaused(true);
    expect(h.ctx.suspendCalls).toBe(1);
    expect(h.ctx.state).toBe('suspended');
    synth.setPaused(false);
    expect(h.ctx.resumeCalls).toBeGreaterThan(0);
    expect(h.ctx.state).toBe('running');
  });

  it('rien ne joue pendant la pause, et le son reprend à la sortie', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.setPaused(true);
    synth.play(EVERY_CUE);
    expect(h.ctx.startedSources).toHaveLength(0);
    synth.setPaused(false);
    synth.play([cue('spike')]);
    expect(h.ctx.startedSources.length).toBeGreaterThan(0);
  });

  it('play() ne programme rien tant que le contexte n\'est pas en marche (reprise refusée), puis joue à nouveau', () => {
    const h = harness();
    h.ctx.state = 'suspended';
    // Le navigateur refuse la reprise : la promesse aboutit, mais l'état reste « suspended » (horloge figée).
    h.ctx.resume = () => {
      h.ctx.resumeCalls += 1;
      return Promise.resolve();
    };
    const synth = createSynth(h.make);
    synth.unlock();
    expect(h.ctx.resumeCalls).toBeGreaterThan(0);
    expect(h.ctx.state).toBe('suspended');
    synth.play(EVERY_CUE);
    expect(h.ctx.sources).toHaveLength(0);
    expect(h.ctx.startedSources).toHaveLength(0);

    // Même chose pour l'état « interrupted » de Safari.
    (h.ctx as { state: string }).state = 'interrupted';
    synth.play(EVERY_CUE);
    expect(h.ctx.sources).toHaveLength(0);

    h.ctx.state = 'running';
    synth.play([cue('bump')]);
    expect(h.ctx.startedSources.length).toBeGreaterThan(0);
  });

  it('un contexte créé en pause reste suspendu jusqu\'à la sortie de pause', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.setPaused(true);
    synth.unlock();
    expect(h.ctx.state).toBe('suspended');
    synth.play(EVERY_CUE);
    expect(h.ctx.startedSources).toHaveLength(0);
    synth.unlock();
    expect(h.ctx.state).toBe('suspended');
    synth.setPaused(false);
    expect(h.ctx.state).toBe('running');
    synth.play([cue('bump')]);
    expect(h.ctx.startedSources.length).toBeGreaterThan(0);
  });
});

describe('createSynth : les sons', () => {
  for (const kind of ALL_KINDS) {
    it(`${kind} démarre au moins une source, toutes arrêtées, sans onde carrée ni dent de scie`, () => {
      const h = harness();
      const synth = createSynth(h.make);
      synth.unlock();
      synth.play([cue(kind, 1)]);
      expect(h.ctx.startedSources.length).toBeGreaterThan(0);
      for (const source of h.ctx.startedSources) {
        expect(source.stopAt).not.toBeNull();
        expect(source.stopAt as number).toBeGreaterThan(source.startAt as number);
        expect(source.startAt as number).toBeGreaterThanOrEqual(h.ctx.currentTime);
      }
      for (const osc of h.ctx.oscillators) {
        expect(['sine', 'triangle']).toContain(osc.type);
      }
    });
  }

  it('les impacts restent courts (≤ 300 ms)', () => {
    for (const kind of IMPACT_KINDS) {
      for (const intensity of [0, 0.5, 1]) {
        const h = harness();
        const synth = createSynth(h.make);
        synth.unlock();
        synth.play([cue(kind, intensity)]);
        expect(longestSource(h.ctx), `${kind} à ${intensity}`).toBeLessThanOrEqual(0.3);
      }
    }
  });

  it('les sifflets et la foule restent courts (≤ 1,5 s)', () => {
    for (const kind of CROWD_KINDS) {
      for (const intensity of [0, 0.6, 1]) {
        const h = harness();
        const synth = createSynth(h.make);
        synth.unlock();
        synth.play([cue(kind, intensity)]);
        expect(longestSource(h.ctx), `${kind} à ${intensity}`).toBeLessThanOrEqual(1.5);
        expect(longestSource(h.ctx), `${kind} à ${intensity}`).toBeGreaterThan(0.3);
      }
    }
  });

  it('aucune enveloppe de gain ne dépasse 1, ni n\'est négative ou non finie', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.play(ALL_KINDS.map((k) => cue(k, 1)));
    synth.play(ALL_KINDS.map((k) => cue(k, 0)));
    synth.play(ALL_KINDS.map((k) => cue(k, 0.5)));
    // les enveloppes seulement : le gain principal et la profondeur du vibrato du sifflet ne sont pas des niveaux
    let envelopes = 0;
    for (const g of h.ctx.gains) {
      if (g === h.ctx.master || !g.gain.automated) continue;
      envelopes += 1;
      for (const v of g.gain.values) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    expect(envelopes).toBeGreaterThan(ALL_KINDS.length);
  });

  it('les rampes exponentielles visent une valeur strictement positive', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    synth.play(EVERY_CUE);
    const params = [
      ...h.ctx.gains.map((g) => g.gain),
      ...h.ctx.filters.map((f) => f.frequency),
      ...h.ctx.oscillators.map((o) => o.frequency),
    ];
    for (const p of params) {
      for (const c of p.calls) {
        if (c.method === 'exponentialRampToValueAtTime') expect(c.args[0]).toBeGreaterThan(0);
      }
    }
  });

  it('une intensité plus forte donne un son plus fort', () => {
    const peak = (intensity: number): number => {
      const h = harness();
      const synth = createSynth(h.make);
      synth.unlock();
      synth.play([cue('spike', intensity)]);
      const voiceGains = h.ctx.gains.filter((g) => g !== h.ctx.master && g.gain.automated);
      return Math.max(...voiceGains.flatMap((g) => g.gain.values));
    };
    expect(peak(1)).toBeGreaterThan(peak(0.5));
    expect(peak(0.5)).toBeGreaterThan(peak(0));
    expect(peak(0)).toBeGreaterThan(0);
  });

  it('le sifflet et la foule passent par un gain de 0,5 relatif aux impacts', () => {
    /** Produit des gains « de bus » (sans automation) entre une source et la destination, hors gain principal. */
    const busGain = (ctx: FakeContext, node: FakeNode): number[] => {
      if (node === (ctx.master as FakeNode)) return [1];
      const own = node instanceof FakeGain && !node.gain.automated ? node.gain.value : 1;
      const results: number[] = [];
      for (const out of node.outputs) {
        if (out instanceof FakeNode) for (const r of busGain(ctx, out)) results.push(own * r);
      }
      return results;
    };
    const gainsFor = (kind: SoundKind): number[] => {
      const h = harness();
      const synth = createSynth(h.make);
      synth.unlock();
      synth.play([cue(kind)]);
      const out: number[] = [];
      for (const s of h.ctx.startedSources) out.push(...busGain(h.ctx, s));
      return out;
    };
    for (const kind of IMPACT_KINDS) {
      const g = gainsFor(kind);
      expect(g.length, kind).toBeGreaterThan(0);
      for (const v of g) expect(v, kind).toBeCloseTo(1, 10);
    }
    for (const kind of CROWD_KINDS) {
      const g = gainsFor(kind);
      expect(g.length, kind).toBeGreaterThan(0);
      for (const v of g) expect(v, kind).toBeCloseTo(0.5, 10);
    }
  });

  it('le compteur de variante fait varier la hauteur (±5 %) et le filtre (±10 %) d\'un son identique', () => {
    const h = harness();
    const synth = createSynth(h.make);
    synth.unlock();
    const N = 24;
    for (let i = 0; i < N; i += 1) synth.play([cue('bump', 0.5)]);

    const pitches = h.ctx.oscillators.map((o) => o.frequency.first as number);
    const cutoffs = h.ctx.filters.map((f) => f.frequency.first ?? f.frequency.value);
    expect(pitches).toHaveLength(N);
    expect(cutoffs).toHaveLength(N);
    const spread = (xs: number[]) => Math.max(...xs) / Math.min(...xs);
    // varie vraiment...
    expect(spread(pitches)).toBeGreaterThan(1.01);
    expect(spread(cutoffs)).toBeGreaterThan(1.02);
    // ... mais dans les bornes : de -5 % à +5 % autour de la valeur nominale
    expect(spread(pitches)).toBeLessThanOrEqual(1.05 / 0.95 + 1e-9);
    expect(spread(cutoffs)).toBeLessThanOrEqual(1.1 / 0.9 + 1e-9);
    expect(new Set(pitches).size).toBeGreaterThan(4);
  });
});
