import { describe, it, expect } from 'vitest';
import { sweepParameter, SWEEP_PARAMS, SWEEP_METRICS } from '../../src/engine/sweep.js';

const BASE = {
  flowRate: 12, gapDistance: 8, inductionFactor: 10,
  dropVolume: 12, bucketCapacitance: 10, pressure: 760,
};

// Small/fast simulation window for the test suite.
const FAST = { steps: 12, warmup: 6, measure: 10 };

describe('sweepParameter', () => {
  it('spans the parameter range with the requested number of steps', () => {
    const s = sweepParameter({ param: 'gapDistance', baseParams: BASE, metric: 'power', ...FAST });
    expect(s.points).toHaveLength(FAST.steps);
    expect(s.points[0].x).toBeCloseTo(SWEEP_PARAMS.gapDistance.min, 6);
    expect(s.points[s.points.length - 1].x).toBeCloseTo(SWEEP_PARAMS.gapDistance.max, 6);
  });

  it('throws on an unknown parameter or metric', () => {
    expect(() => sweepParameter({ param: 'nope', baseParams: BASE })).toThrow();
    expect(() => sweepParameter({ param: 'gapDistance', metric: 'nope', baseParams: BASE })).toThrow();
  });

  it('breakdown metric follows Paschen (rises with gap, closed-form/fast)', () => {
    const s = sweepParameter({ param: 'gapDistance', baseParams: BASE, metric: 'breakdown', steps: 10 });
    const first = s.points[0].y;
    const last = s.points[s.points.length - 1].y;
    expect(last).toBeGreaterThan(first);
    expect(s.best).not.toBeNull();
  });

  it('breakdown decreases as pressure drops (Paschen high-pd branch)', () => {
    const s = sweepParameter({ param: 'pressure', baseParams: BASE, metric: 'breakdown', steps: 20 });
    const low = s.points[0].y;   // low pressure
    const high = s.points[s.points.length - 1].y; // high pressure
    expect(high).toBeGreaterThan(low);
  });

  it('power vs gap is non-trivial and increasing for a strong base config', () => {
    const s = sweepParameter({ param: 'gapDistance', baseParams: BASE, metric: 'power', ...FAST });
    expect(s.yMax).toBeGreaterThan(0);
    expect(s.points[s.points.length - 1].y).toBeGreaterThan(s.points[0].y);
  });

  it('marks the optimum according to the metric direction', () => {
    const power = sweepParameter({ param: 'gapDistance', baseParams: BASE, metric: 'power', ...FAST });
    // power optimum is a max
    for (const p of power.points) {
      if (p.y !== null) expect(power.best.y).toBeGreaterThanOrEqual(p.y);
    }
    const brk = sweepParameter({ param: 'pressure', baseParams: BASE, metric: 'breakdown', steps: 15 });
    // breakdown optimum is a min
    for (const p of brk.points) {
      if (p.y !== null) expect(brk.best.y).toBeLessThanOrEqual(p.y);
    }
  });

  it('exposes metadata for every param and metric', () => {
    for (const meta of Object.values(SWEEP_PARAMS)) {
      expect(meta.max).toBeGreaterThan(meta.min);
      expect(typeof meta.label).toBe('string');
    }
    for (const m of Object.values(SWEEP_METRICS)) {
      expect(['min', 'max']).toContain(m.optimum);
      expect(typeof m.compute).toBe('function');
    }
  });
});
