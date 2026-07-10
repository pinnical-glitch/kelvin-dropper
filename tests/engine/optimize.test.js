import { describe, it, expect } from 'vitest';
import {
  optimizeParams,
  evaluate,
  costOf,
  OPTIMIZABLE_RANGES,
  OPTIMIZE_MODES,
} from '../../src/engine/optimize.js';

const PARAM_KEYS = Object.keys(OPTIMIZABLE_RANGES);

// Fast search settings so the test suite stays snappy.
const FAST = { samples: 40, refinePasses: 2, warmup: 8, measure: 12 };

describe('costOf', () => {
  it('is higher for more resource-intensive configurations', () => {
    const cheap = {
      flowRate: 1, gapDistance: 1.5, inductionFactor: 0.5,
      dropVolume: 4, bucketCapacitance: 3,
    };
    const expensive = {
      flowRate: 15, gapDistance: 12, inductionFactor: 12,
      dropVolume: 30, bucketCapacitance: 40,
    };
    expect(costOf(expensive)).toBeGreaterThan(costOf(cheap));
  });

  it('is always positive (base cost keeps the ratio finite)', () => {
    const min = {
      flowRate: 1, gapDistance: 1.5, inductionFactor: 0.5,
      dropVolume: 4, bucketCapacitance: 3,
    };
    expect(costOf(min)).toBeGreaterThan(0);
  });
});

describe('evaluate', () => {
  it('is deterministic for a fixed seed', () => {
    const p = {
      flowRate: 10, gapDistance: 8, inductionFactor: 8,
      dropVolume: 12, bucketCapacitance: 10,
    };
    const a = evaluate(p);
    const b = evaluate(p);
    expect(a).toEqual(b);
  });

  it('does not leak its seeded RNG (Math.random restored afterwards)', () => {
    const original = Math.random;
    evaluate({
      flowRate: 8, gapDistance: 6, inductionFactor: 6,
      dropVolume: 12, bucketCapacitance: 10,
    });
    expect(Math.random).toBe(original);
  });

  it('reports more electrical power for a strong config than a weak one', () => {
    const weak = {
      flowRate: 2, gapDistance: 2, inductionFactor: 1,
      dropVolume: 8, bucketCapacitance: 30,
    };
    const strong = {
      flowRate: 12, gapDistance: 10, inductionFactor: 10,
      dropVolume: 12, bucketCapacitance: 10,
    };
    expect(evaluate(strong).power).toBeGreaterThan(evaluate(weak).power);
  });
});

describe('optimizeParams', () => {
  it('returns parameters within their valid slider ranges', () => {
    const best = optimizeParams(FAST);
    for (const key of PARAM_KEYS) {
      const r = OPTIMIZABLE_RANGES[key];
      expect(best.params[key]).toBeGreaterThanOrEqual(r.min);
      expect(best.params[key]).toBeLessThanOrEqual(r.max);
    }
  });

  it('snaps parameters to their slider step', () => {
    const best = optimizeParams(FAST);
    for (const key of PARAM_KEYS) {
      const r = OPTIMIZABLE_RANGES[key];
      const steps = (best.params[key] - r.min) / r.step;
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-6);
    }
  });

  it('is reproducible for a fixed search configuration', () => {
    const a = optimizeParams(FAST);
    const b = optimizeParams(FAST);
    expect(a.params).toEqual(b.params);
  });

  it('finds a configuration that beats the physics defaults on efficiency', () => {
    const best = optimizeParams(FAST);
    const defaults = {
      flowRate: 6, gapDistance: 5, inductionFactor: 4,
      dropVolume: 14, bucketCapacitance: 15,
    };
    const defScore = evaluate(defaults, FAST).power / costOf(defaults);
    expect(best.score).toBeGreaterThan(defScore);
    expect(best.power).toBeGreaterThan(0);
  });
});

describe('optimizeParams modes', () => {
  it('supports all declared modes and echoes the chosen mode', () => {
    for (const mode of Object.keys(OPTIMIZE_MODES)) {
      const best = optimizeParams({ ...FAST, mode });
      expect(best.mode).toBe(mode);
      expect(best.power).toBeGreaterThan(0);
    }
  });

  it('falls back to efficiency for an unknown mode', () => {
    const best = optimizeParams({ ...FAST, mode: 'nonsense' });
    expect(best.mode).toBe('efficiency');
  });

  it('economy mode is cheaper than max-power mode', () => {
    const power = optimizeParams({ ...FAST, mode: 'power' });
    const economy = optimizeParams({ ...FAST, mode: 'economy' });
    expect(economy.cost).toBeLessThan(power.cost);
  });

  it('max-power mode produces at least as much power as economy mode', () => {
    const power = optimizeParams({ ...FAST, mode: 'power' });
    const economy = optimizeParams({ ...FAST, mode: 'economy' });
    expect(power.power).toBeGreaterThanOrEqual(economy.power);
  });
});
