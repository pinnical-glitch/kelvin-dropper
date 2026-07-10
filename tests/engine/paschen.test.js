import { describe, it, expect } from 'vitest';
import { paschenBreakdownKV, ATM_PRESSURE_TORR, DEFAULT_HUMIDITY } from '../../src/engine/constants.js';
import { PhysicsEngine } from '../../src/engine/physics.js';

describe('paschenBreakdownKV', () => {
  it('gives a physically reasonable value at atmospheric pressure', () => {
    // ~3 kV/mm rule-of-thumb → order ~15-20 kV at a 5 mm gap.
    const vb = paschenBreakdownKV(ATM_PRESSURE_TORR, 5);
    expect(vb).toBeGreaterThan(10);
    expect(vb).toBeLessThan(30);
  });

  it('increases with gap distance (fixed pressure)', () => {
    const small = paschenBreakdownKV(ATM_PRESSURE_TORR, 2);
    const large = paschenBreakdownKV(ATM_PRESSURE_TORR, 10);
    expect(large).toBeGreaterThan(small);
  });

  it('decreases as pressure drops in the high-pd regime', () => {
    const high = paschenBreakdownKV(ATM_PRESSURE_TORR, 5);
    const low = paschenBreakdownKV(ATM_PRESSURE_TORR / 2, 5);
    expect(low).toBeLessThan(high);
  });

  it('returns Infinity below the Townsend avalanche threshold', () => {
    expect(paschenBreakdownKV(0, 5)).toBe(Infinity);
    expect(paschenBreakdownKV(0.001, 0.001)).toBe(Infinity);
  });

  it('humidity attenuates the dielectric strength (moist air breaks down lower)', () => {
    const dry = paschenBreakdownKV(ATM_PRESSURE_TORR, 5, 0);
    const wet = paschenBreakdownKV(ATM_PRESSURE_TORR, 5, 1);
    expect(wet).toBeLessThan(dry);
    expect(wet).toBeGreaterThan(0);
  });
});

describe('corona leakage (Peek)', () => {
  it('computes an onset field of ~30 kV/cm at 1 atm', () => {
    const e = new PhysicsEngine();
    // gap ~5mm at 760 Torr → E_onset just above 30 kV/cm
    expect(e._coronaOnsetField()).toBeGreaterThan(29);
    expect(e._coronaOnsetField()).toBeLessThan(34);
  });

  it('activates and bleeds charge when the gap field exceeds onset', () => {
    const e = new PhysicsEngine();
    e.setParams({ gapDistance: 8, bucketCapacitance: 40, pressure: 760 });
    e.Q_left = 5e-7;
    e.Q_right = -5e-7; // ΔV ~ 25kV across 0.8cm → E ≈ 31 kV/cm ≈ onset
    e.step(1 / 60);
    expect(e.coronaActive).toBe(true);
    expect(e.coronaLossRate).toBeGreaterThan(0);
  });

  it('remains inactive well below the corona onset field', () => {
    const e = new PhysicsEngine();
    e.setParams({ gapDistance: 12, bucketCapacitance: 40, pressure: 760 });
    e.Q_left = 1e-9;
    e.Q_right = -1e-9; // tiny ΔV → low field
    e.step(1 / 60);
    expect(e.coronaActive).toBe(false);
    expect(e.coronaLossRate).toBe(0);
  });

  it('reports humidity in its measurements', () => {
    const e = new PhysicsEngine();
    expect(e.getMeasurements().humidity).toBe(DEFAULT_HUMIDITY);
    e.setParams({ humidity: 0.8 });
    expect(e.getMeasurements().humidity).toBe(0.8);
  });
});

describe('PhysicsEngine pressure coupling', () => {
  it('defaults to atmospheric pressure', () => {
    const e = new PhysicsEngine();
    expect(e.pressure).toBe(ATM_PRESSURE_TORR);
  });

  it('recomputes breakdown voltage when pressure changes', () => {
    const e = new PhysicsEngine();
    const atmBreakdown = e._vBreakdown;
    e.setParams({ pressure: ATM_PRESSURE_TORR / 3 });
    expect(e._vBreakdown).toBeLessThan(atmBreakdown);
    expect(e.getMeasurements().pressure).toBe(ATM_PRESSURE_TORR / 3);
  });
});
