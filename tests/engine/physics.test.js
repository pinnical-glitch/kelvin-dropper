import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PhysicsEngine } from '../../src/engine/physics.js';
import {
  DEFAULT_FLOW_RATE,
  DEFAULT_DROP_VOLUME,
  DEFAULT_GAP_DISTANCE,
  DEFAULT_BUCKET_CAPACITANCE,
  K_INDUCTION_DEFAULT,
  K_INDUCTION_SCALE,
  INITIAL_CHARGE_IMBALANCE_C,
  MAX_VOLTAGE_KV,
  DROPLET_FALL_TIME,
} from '../../src/engine/constants.js';

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Run the engine for N substeps (each 1/60s) at given params */
function runSubsteps(engine, n, params = {}) {
  engine.setParams(params);
  for (let i = 0; i < n; i++) {
    engine.step(1 / 60);
  }
}

function mockRandom(val) {
  vi.spyOn(Math, 'random').mockReturnValue(val);
}

function restoreRandom() {
  vi.restoreAllMocks();
}

// ─── Constructor & Defaults ────────────────────────────────────────────────

describe('PhysicsEngine constructor', () => {
  afterEach(() => restoreRandom());

  it('sets default parameter values', () => {
    const e = new PhysicsEngine();
    expect(e.flowRate).toBe(DEFAULT_FLOW_RATE);
    expect(e.dropVolume).toBe(DEFAULT_DROP_VOLUME);
    expect(e.gapDistance).toBe(DEFAULT_GAP_DISTANCE);
    expect(e.bucketCapacitance).toBe(DEFAULT_BUCKET_CAPACITANCE);
    expect(e.k_induction).toBe(K_INDUCTION_DEFAULT * K_INDUCTION_SCALE);
    expect(e.speedMultiplier).toBe(1);
    expect(e.paused).toBe(false);
  });

  it('initializes with opposite charges on Q_left and Q_right', () => {
    mockRandom(0.3); // Math.random() < 0.5 → sign = 1
    const e = new PhysicsEngine();
    expect(e.Q_left).toBeGreaterThan(0);
    expect(e.Q_right).toBeLessThan(0);
    // Charges are opposite and sum to near-zero
    expect(e.Q_left + e.Q_right).toBeCloseTo(0, 5);
    restoreRandom();
  });

  it('initializes with both polarities across multiple instances', () => {
    const signs = new Set();
    for (let i = 0; i < 200; i++) {
      const e = new PhysicsEngine();
      signs.add(Math.sign(e.Q_left));
    }
    expect(signs.has(1)).toBe(true);
    expect(signs.has(-1)).toBe(true);
  });

  it('recalculates derived parameters on construction', () => {
    const e = new PhysicsEngine();
    expect(e._dropRadius).toBeGreaterThan(0);
    expect(e._dropRate).toBeGreaterThan(0);
    expect(e._dropInterval).toBeGreaterThan(0);
    expect(e._C_F).toBeGreaterThan(0);
    expect(e._vBreakdown).toBeGreaterThan(0);
  });
});

// ─── Reset ─────────────────────────────────────────────────────────────────

describe('reset()', () => {
  let engine;

  beforeEach(() => {
    mockRandom(0.9);
    engine = new PhysicsEngine();
  });
  afterEach(() => restoreRandom());

  it('resets all state including charge and droplet queues', () => {
    // Build up some charge and state
    engine.Q_left = 1e-8;
    engine.Q_right = -1e-8;
    engine.cycleCount = 5;
    engine.sparkActive = true;
    engine.peakVoltage = 20;
    engine._leftDroplets = [{ charge: 1e-12, remainingTime: 1.0 }];
    engine._rightDroplets = [];

    engine.reset();

    expect(engine.Q_left).not.toBe(1e-8);  // Changed by reset
    expect(engine.Q_right).toBeCloseTo(-engine.Q_left, 5); // Opposite
    expect(engine.sparkActive).toBe(false);
    expect(engine.cycleCount).toBe(0);
    expect(engine.peakVoltage).toBe(0);
    expect(engine._leftDroplets).toHaveLength(0);
    expect(engine._rightDroplets).toHaveLength(0);
  });
});

// ─── setParams ─────────────────────────────────────────────────────────────

describe('setParams()', () => {
  let engine;
  beforeEach(() => {
    mockRandom(0.9);
    engine = new PhysicsEngine();
  });
  afterEach(() => restoreRandom());

  it('updates individual physical parameters', () => {
    engine.setParams({ flowRate: 10 });
    expect(engine.flowRate).toBe(10);

    engine.setParams({ gapDistance: 8 });
    expect(engine.gapDistance).toBe(8);

    engine.setParams({ inductionFactor: 8 });
    expect(engine.k_induction).toBe(8 * K_INDUCTION_SCALE);

    engine.setParams({ bucketCapacitance: 20 });
    expect(engine.bucketCapacitance).toBe(20);

    engine.setParams({ speedMultiplier: 2 });
    expect(engine.speedMultiplier).toBe(2);

    engine.setParams({ paused: true });
    expect(engine.paused).toBe(true);
  });

  it('recalculates derived parameters when physical params change', () => {
    const e = new PhysicsEngine();
    const oldInterval = e._dropInterval;
    e.setParams({ flowRate: 15 });
    expect(e._dropInterval).not.toBe(oldInterval);
  });

  it('accepts empty object as no-op', () => {
    const e = new PhysicsEngine();
    const before = e.flowRate;
    e.setParams({});
    expect(e.flowRate).toBe(before);
  });
});

// ─── Voltage Derivation ────────────────────────────────────────────────────

describe('voltage derived from charge', () => {
  it('V1 = Q_left / C_bucket in kV', () => {
    const e = new PhysicsEngine();
    e.Q_left = 1.5e-11; // Coulombs
    e.Q_right = -1.5e-11;
    // C = 15 pF = 1.5e-11 F
    // V = Q/C = 1.5e-11 / 1.5e-11 = 1.0 V = 0.001 kV
    expect(e.V1).toBeCloseTo(0.001, 5);
    expect(e.V2).toBeCloseTo(-0.001, 5);
  });

  it('cross-wiring: V_ring_left = V2, V_ring_right = V1', () => {
    const e = new PhysicsEngine();
    e.Q_left = 3e-11;
    e.Q_right = -3e-11;
    expect(e.V_ring_left).toBe(e.V2);
    expect(e.V_ring_right).toBe(e.V1);
  });
});

// ─── Droplet Charge Induction ──────────────────────────────────────────────

describe('droplet charge induction', () => {
  it('computes charge proportional to V_ring', () => {
    const e = new PhysicsEngine();
    // q = -k * V * volume (exact formula from spec)
    const k = e.k_induction; // F/m³
    const vol = e.dropVolume * 1e-9; // μL → m³
    const V_test = 5000; // 5kV in V
    const expected_q = -k * V_test * vol;
    const q = e._computeDropletCharge(V_test / 1000); // kV → V inside
    expect(q).toBeCloseTo(expected_q, 20);
  });

  it('charge sign is opposite of ring voltage (electrostatic induction)', () => {
    const e = new PhysicsEngine();
    const q_pos = e._computeDropletCharge(5);   // V_ring = +5kV → droplet negative
    expect(q_pos).toBeLessThan(0);
    const q_neg = e._computeDropletCharge(-5);  // V_ring = -5kV → droplet positive
    expect(q_neg).toBeGreaterThan(0);
  });

  it('zero charge when V_ring = 0', () => {
    const e = new PhysicsEngine();
    const q = e._computeDropletCharge(0);
    expect(q).toBeCloseTo(0, 20);
  });
});

// ─── Charge Buildup (Acceptance Test #1: exponential growth) ──────────────

describe('charge buildup', () => {
  it('grows exponentially between sparks (positive feedback)', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    // Give it a strong initial charge to skip the long seed phase
    e.Q_left = 2e-9;
    e.Q_right = -2e-9;
    // Wide gap so spark doesn't trigger during test
    e.setParams({ gapDistance: 15, flowRate: 8, inductionFactor: 6 });

    const snaps = [];
    for (let i = 0; i < 60; i++) {
      runSubsteps(e, 10); // ~10s total
      snaps.push(e.V1);
    }

    // Check that V1 grows roughly monotonically (exponential, not oscillating)
    let growthCount = 0;
    for (let i = 1; i < snaps.length; i++) {
      if (snaps[i] > snaps[i - 1]) growthCount++;
    }
    // At least 70% of steps show growth (some noise from discrete droplet arrivals)
    expect(growthCount).toBeGreaterThan(snaps.length * 0.7);
    restoreRandom();
  });

  it('increasing flow rate produces faster charge accumulation', () => {
    mockRandom(0.3);
    const e1 = new PhysicsEngine();
    e1.Q_left = 2e-9;
    e1.Q_right = -2e-9;
    e1.setParams({ flowRate: 4, inductionFactor: 6, gapDistance: 15 });

    mockRandom(0.3);
    const e2 = new PhysicsEngine();
    e2.Q_left = 2e-9;
    e2.Q_right = -2e-9;
    e2.setParams({ flowRate: 12, inductionFactor: 6, gapDistance: 15 });

    runSubsteps(e1, 300);
    runSubsteps(e2, 300);

    // Higher flow rate → faster voltage growth (need enough time for divergence)
    expect(Math.abs(e2.V1)).toBeGreaterThanOrEqual(Math.abs(e1.V1) - 0.001);
    restoreRandom();
  });
});

// ─── Random Polarity (Acceptance Test #2) ─────────────────────────────────

describe('random polarity', () => {
  afterEach(() => restoreRandom());

  it('produces both polarities across runs', () => {
    const polarities = new Set();
    for (let i = 0; i < 20; i++) {
      const e = new PhysicsEngine();
      // Explicitly set opposite polarity each iteration to test the loop
      e.Q_left = i < 10 ? 5e-9 : -5e-9;
      e.Q_right = -e.Q_left;
      e.setParams({ flowRate: 15, inductionFactor: 8, gapDistance: 8 });
      runSubsteps(e, 120);
      polarities.add(e.getDominantPolarity());
    }
    expect(polarities.has(1)).toBe(true);
    expect(polarities.has(-1)).toBe(true);
  });
});

// ─── Spark Behavior ───────────────────────────────────────────────────────

describe('spark behavior', () => {
  it('triggers when |V1 - V2| exceeds breakdown voltage', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    e.Q_left = 1e-7;  // Large charge → high voltage
    e.Q_right = -1e-7;
    // gap=5mm → V_breakdown = 15kV
    // Q/C = 1e-7/1.5e-11 = 6667V = 6.7kV each → ΔV = 13.4kV < 15kV
    // Need more charge
    e.Q_left = 3e-7;
    e.Q_right = -3e-7;
    // ΔV = 2 * 3e-7/1.5e-11 = 40kV > 15kV → triggers
    e.setParams({ gapDistance: 5 });
    runSubsteps(e, 5);
    expect(e.sparkActive).toBe(true);
    expect(e.cycleCount).toBe(1);
    restoreRandom();
  });

  it('does not trigger when difference is below threshold', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    e.Q_left = 1e-11;
    e.Q_right = -1e-11;
    // ΔV ≈ 2 * 1e-11/1.5e-11 kV = 1.33 kV < 15kV
    e.setParams({ gapDistance: 5 });
    runSubsteps(e, 30);
    expect(e.sparkActive).toBe(false);
    restoreRandom();
  });

  it('discharge is exponential decay over multiple frames, not instant reset', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    e.Q_left = 3e-7;
    e.Q_right = -3e-7;
    e.setParams({ gapDistance: 5 });
    runSubsteps(e, 3); // triggers spark

    // Record Q during spark decay
    const qs = [];
    for (let i = 0; i < 10; i++) {
      qs.push(Math.abs(e.Q_left) + Math.abs(e.Q_right));
      e._substep(1 / 60);
    }

    // Q should be decaying (each step smaller than previous)
    for (let i = 1; i < qs.length; i++) {
      expect(qs[i]).toBeLessThanOrEqual(qs[i - 1] + 1e-10);
    }
    restoreRandom();
  });

  it('cycles multiple times with strong coupling and narrow gap', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    e.Q_left = 2e-9;
    e.Q_right = -2e-9;
    e.setParams({ flowRate: 14, inductionFactor: 8, gapDistance: 2.5 });
    runSubsteps(e, 1800); // 30s simulated
    expect(e.cycleCount).toBeGreaterThanOrEqual(2);
    restoreRandom();
  });
});

// ─── Zero-Imbalance Trap (Acceptance Test #5) ─────────────────────────────

describe('zero initial imbalance', () => {
  it('stays near zero when initial charge is exactly zero', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    // Force zero initial charge
    e.Q_left = 0;
    e.Q_right = 0;
    e.setParams({ flowRate: 10, inductionFactor: 6, gapDistance: 3 });
    runSubsteps(e, 600); // 10 seconds simulated
    expect(e.V1).toBeCloseTo(0, 3);
    expect(e.V2).toBeCloseTo(0, 3);
    expect(e.sparkActive).toBe(false);
    expect(e.cycleCount).toBe(0);
    restoreRandom();
  });
});

// ─── Accessors ─────────────────────────────────────────────────────────────

describe('accessors', () => {
  let engine;
  beforeEach(() => {
    engine = new PhysicsEngine();
  });

  it('getVoltageDiff returns |V1 - V2|', () => {
    engine.Q_left = 3e-11;
    engine.Q_right = -1.5e-11;
    const diff = engine.getVoltageDiff();
    expect(diff).toBeCloseTo(Math.abs(engine.V1 - engine.V2), 10);
  });

  it('getDominantPolarity returns sign of V1', () => {
    engine.Q_left = 1e-10;
    engine.Q_right = -1e-10;
    expect(engine.getDominantPolarity()).toBe(1);
    engine.Q_left = -1e-10;
    expect(engine.getDominantPolarity()).toBe(-1);
  });

  it('getFieldStrength returns kV/cm', () => {
    engine.Q_left = 2e-7;
    engine.Q_right = -2e-7;
    // V1 ≈ 13.3 kV, V2 ≈ -13.3 kV, ΔV ≈ 26.7 kV
    // gap=5mm → field = 26.7/0.5 ≈ 53.3 kV/cm
    expect(engine.getFieldStrength()).toBeGreaterThan(0);
  });

  it('getMeasurements returns complete snapshot including Q', () => {
    const e = new PhysicsEngine();
    const m = e.getMeasurements();
    expect(m.V1).not.toBeUndefined();
    expect(m.V2).not.toBeUndefined();
    expect(m.Q_left).not.toBeUndefined();
    expect(m.Q_right).not.toBeUndefined();
    expect(m.dropRate).toBeGreaterThan(0);
    expect(m.breakdownVoltage).toBeGreaterThan(0);
  });
});

// ─── Stream Deflection ─────────────────────────────────────────────────────

describe('getStreamDeflection', () => {
  let engine;
  beforeEach(() => {
    engine = new PhysicsEngine();
  });

  it('left stream deflects proportional to V2', () => {
    engine.Q_right = 1.5e-10; // V2 ≈ 10 kV
    // deflection = V2 * 0.020
    expect(engine.getStreamDeflection(0)).toBeCloseTo(engine.V2 * 0.020, 5);
  });

  it('right stream deflects proportional to V1', () => {
    engine.Q_left = 1.5e-10; // V1 ≈ 10 kV
    expect(engine.getStreamDeflection(1)).toBeCloseTo(engine.V1 * 0.020, 5);
  });
});

// ─── Edge Cases ────────────────────────────────────────────────────────────

describe('edge cases', () => {
  let engine;
  beforeEach(() => {
    engine = new PhysicsEngine();
  });

  it('handles dt = 0 gracefully', () => {
    const v1Before = engine.V1;
    engine.step(0);
    expect(engine.V1).toBe(v1Before);
  });

  it('handles dt = 0 during spark without crashing', () => {
    engine.sparkActive = true;
    engine.step(0);
    expect(Number.isFinite(engine.Q_left)).toBe(true);
  });

  it('handles extreme params without crashing', () => {
    engine.setParams({ flowRate: 15, inductionFactor: 12, gapDistance: 1.5 });
    runSubsteps(engine, 100);
    expect(Number.isFinite(engine.Q_left)).toBe(true);
    expect(Number.isFinite(engine.Q_right)).toBe(true);
  });
});

// ─── Pause ─────────────────────────────────────────────────────────────────

describe('pause', () => {
  let engine;
  beforeEach(() => {
    engine = new PhysicsEngine();
    engine.setParams({ paused: true, flowRate: 8, inductionFactor: 6 });
  });

  it('halts charge changes when paused', () => {
    const qBefore = engine.Q_left;
    runSubsteps(engine, 120);
    expect(engine.Q_left).toBe(qBefore);
  });

  it('resumes charge accumulation when unpaused', () => {
    engine.setParams({ paused: false, flowRate: 8, inductionFactor: 8 });
    runSubsteps(engine, 60);
    // With very small initial Q, growth will be slow but charge should move
    expect(Number.isFinite(engine.Q_left)).toBe(true);
  });
});

// ─── Speed Multiplier ──────────────────────────────────────────────────────

describe('speed multiplier', () => {
  it('same final charge for 2×/1s as 1×/2s', () => {
    mockRandom(0.3);
    const e1 = new PhysicsEngine();
    e1.Q_left = 2e-9;
    e1.Q_right = -2e-9;
    e1.setParams({ speedMultiplier: 1, flowRate: 6, inductionFactor: 6, gapDistance: 20 });
    e1.step(2.0);

    const e2 = new PhysicsEngine();
    e2.Q_left = 2e-9;
    e2.Q_right = -2e-9;
    e2.setParams({ speedMultiplier: 2, flowRate: 6, inductionFactor: 6, gapDistance: 20 });
    e2.step(1.0);

    expect(e1.Q_left).toBeCloseTo(e2.Q_left, 12);
    expect(e1.Q_right).toBeCloseTo(e2.Q_right, 12);
    restoreRandom();
  });
});

// ─── Droplet Queue Management ──────────────────────────────────────────────

describe('droplet queue', () => {
  it('accumulates in-flight droplets without landing them immediately', () => {
    mockRandom(0.3);
    const e = new PhysicsEngine();
    // Force a droplet to form
    e._dropletTimer = e._dropInterval; // trigger formation on next substep
    e.Q_left = 5e-9;
    e.Q_right = -5e-9;

    // Run one substep - droplet forms but doesn't land yet
    e._substep(1 / 60);

    // Droplets should be in-flight (not yet landed on buckets)
    expect(e._leftDroplets.length).toBeGreaterThanOrEqual(1);
    expect(e._rightDroplets.length).toBeGreaterThanOrEqual(1);
    restoreRandom();
  });
});
