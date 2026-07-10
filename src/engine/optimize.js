/**
 * Parameter Optimizer — Kelvin Water Dropper
 *
 * Finds the parameter set that produces the greatest electrical output for the
 * least cost/effort. Rather than hard-coding "good" values, this runs the real
 * PhysicsEngine headlessly across many candidate configurations and scores each
 * one by an efficiency figure-of-merit:
 *
 *     score = electricalPower(mW) / cost
 *
 *   • electricalPower — average power dissipated in sparks over a measurement
 *     window (mJ/s = mW). Rewards BOTH big sparks and frequent sparks.
 *   • cost — a weighted "effort/resources" model:
 *       flowRate         → water + pumping (primary operating cost)
 *       inductionFactor  → coupling precision (engineering effort)
 *       bucketCapacitance→ capacitor size / material cost
 *       gapDistance      → cheap (air + rod length)
 *       dropVolume       → nozzle design, negligible ongoing cost
 *
 * The search is a coarse random sample followed by coordinate-descent refinement
 * (hill climbing). The whole run simulates hundreds of candidates but completes
 * in a fraction of a second because each candidate is pure arithmetic.
 */

import { PhysicsEngine } from './physics.js';

/** Optimizable parameters and their UI slider ranges/steps. */
export const OPTIMIZABLE_RANGES = {
  flowRate:          { min: 1,   max: 15, step: 0.5 },
  gapDistance:       { min: 1.5, max: 12, step: 0.5 },
  inductionFactor:   { min: 0.5, max: 12, step: 0.25 },
  dropVolume:        { min: 4,   max: 30, step: 1 },
  bucketCapacitance: { min: 3,   max: 40, step: 0.5 },
};

const PARAM_KEYS = Object.keys(OPTIMIZABLE_RANGES);

/**
 * Optimization objectives. Each maps a candidate's simulated power (mW) and
 * cost to a scalar score to maximize.
 *
 *   efficiency — greatest electricity per unit cost (the balanced default)
 *   power      — greatest raw electrical output, cost (almost) ignored
 *   economy    — cheapest rig that still produces meaningful output
 */
export const OPTIMIZE_MODES = {
  efficiency: {
    label: 'Max efficiency',
    description: 'Greatest electricity per unit cost',
    score: (power, cost) => power / cost,
  },
  power: {
    label: 'Max power',
    description: 'Greatest raw output, cost ignored',
    score: (power, cost) => power / Math.pow(cost, 0.15),
  },
  economy: {
    label: 'Cheapest to run',
    description: 'Lowest cost that still makes real power',
    score: (power, cost) => power / Math.pow(cost, 2.5),
  },
};

const DEFAULT_MODE = 'efficiency';

/** Cost weights (effort/resource intensity per parameter). */
const COST_WEIGHTS = {
  flowRate:          1.0,
  inductionFactor:   0.7,
  bucketCapacitance: 0.6,
  gapDistance:       0.35,
  dropVolume:        0.1,
};

/**
 * Cost convexity. Pushing any single slider toward its extreme is
 * disproportionately expensive (>1 makes the efficiency optimum interior
 * rather than pinned to the slider maximums).
 */
const COST_EXPONENT = 1.5;

/** Constant base cost so the efficiency ratio can't blow up near zero output. */
const COST_BASE = 0.4;

const PHYSICS_DT = 1 / 60;

/** Deterministic PRNG (mulberry32) so a configuration always scores the same. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Run `fn` with Math.random replaced by a seeded generator, then restore it. */
function withSeededRandom(seed, fn) {
  const original = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

/** Normalize a parameter value to [0, 1] across its slider range. */
function normalize(key, value) {
  const r = OPTIMIZABLE_RANGES[key];
  return (value - r.min) / (r.max - r.min);
}

/** Snap a value to the parameter's slider step and clamp to range. */
function snap(key, value) {
  const r = OPTIMIZABLE_RANGES[key];
  const clamped = Math.max(r.min, Math.min(r.max, value));
  const snapped = Math.round(clamped / r.step) * r.step;
  return parseFloat(snapped.toFixed(4));
}

/** Weighted effort/cost of a configuration. */
export function costOf(params) {
  let sum = COST_BASE;
  for (const key of PARAM_KEYS) {
    const n = Math.max(0, normalize(key, params[key]));
    sum += (COST_WEIGHTS[key] || 0) * Math.pow(n, COST_EXPONENT);
  }
  return sum;
}

/**
 * Simulate one configuration headlessly and return its performance metrics.
 *
 * @param {object} params  optimizable parameters
 * @param {object} [opts]  { warmup, measure } seconds
 * @returns {{ power:number, sparkRate:number, peakVoltage:number, sparkEnergy:number }}
 */
export function evaluate(params, opts = {}) {
  const warmup = opts.warmup ?? 12;
  const measure = opts.measure ?? 24;
  const seed = opts.seed ?? 0x9e3779b9;

  return withSeededRandom(seed, () => {
    const engine = new PhysicsEngine();
    engine.setParams({ ...params, speedMultiplier: 1, paused: false });
    engine.reset();

    const warmupSteps = Math.round(warmup / PHYSICS_DT);
    const measureSteps = Math.round(measure / PHYSICS_DT);

    for (let i = 0; i < warmupSteps; i++) engine.step(PHYSICS_DT);

    const energyStart = engine.totalEnergyDissipated;
    const cyclesStart = engine.cycleCount;

    for (let i = 0; i < measureSteps; i++) engine.step(PHYSICS_DT);

    const energy = engine.totalEnergyDissipated - energyStart; // mJ
    const cycles = engine.cycleCount - cyclesStart;
    const power = energy / measure;          // mJ/s = mW
    const sparkRate = cycles / measure;      // Hz
    const sparkEnergy = cycles > 0 ? energy / cycles : 0;

    return { power, sparkRate, peakVoltage: engine.peakVoltage, sparkEnergy };
  });
}

/** Figure-of-merit for a configuration under a given objective (deterministic). */
function scoreOf(params, opts, objective) {
  const metrics = evaluate(params, opts);
  const cost = costOf(params);
  return { score: objective(metrics.power, cost), power: metrics.power, cost, metrics };
}

function randomIn(key, rng) {
  const r = OPTIMIZABLE_RANGES[key];
  return snap(key, r.min + rng() * (r.max - r.min));
}

/**
 * Find the configuration with the best electricity-per-cost efficiency.
 *
 * @param {object} [opts]
 *   mode – 'efficiency' | 'power' | 'economy' (default 'efficiency')
 *   samples  – number of random candidates in the coarse phase (default 200)
 *   refinePasses – coordinate-descent passes (default 4)
 *   warmup / measure – simulation windows in seconds
 *   rng – optional deterministic RNG returning [0,1)
 * @returns {{ params:object, score:number, power:number, cost:number, mode:string, metrics:object }}
 */
export function optimizeParams(opts = {}) {
  const samples = opts.samples ?? 200;
  const refinePasses = opts.refinePasses ?? 4;
  const mode = OPTIMIZE_MODES[opts.mode] ? opts.mode : DEFAULT_MODE;
  const objective = OPTIMIZE_MODES[mode].score;
  // A fixed RNG for candidate *sampling* keeps the search reproducible; the
  // physics seed used inside evaluate() is separate and shared across all
  // candidates for a fair, apples-to-apples comparison.
  const rng = opts.rng ?? mulberry32(opts.searchSeed ?? 1);
  const simOpts = { warmup: opts.warmup, measure: opts.measure, seed: opts.seed };

  let best = null;

  // ── Coarse phase: random sampling ──────────────────────────────────────
  for (let i = 0; i < samples; i++) {
    const candidate = {};
    for (const key of PARAM_KEYS) candidate[key] = randomIn(key, rng);
    const result = scoreOf(candidate, simOpts, objective);
    if (!best || result.score > best.score) best = { params: candidate, ...result };
  }

  // ── Refinement phase: coordinate descent (hill climbing) ───────────────
  for (let pass = 0; pass < refinePasses; pass++) {
    let improved = false;
    for (const key of PARAM_KEYS) {
      const r = OPTIMIZABLE_RANGES[key];
      // Shrinking neighborhood each pass for finer resolution.
      const reach = Math.max(1, 8 - pass * 2);
      for (let d = -reach; d <= reach; d++) {
        if (d === 0) continue;
        const candidate = { ...best.params, [key]: snap(key, best.params[key] + d * r.step) };
        if (candidate[key] === best.params[key]) continue;
        const result = scoreOf(candidate, simOpts, objective);
        if (result.score > best.score) {
          best = { params: candidate, ...result };
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  return { ...best, mode };
}
