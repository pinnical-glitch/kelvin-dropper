/**
 * Parameter Sweep — Kelvin Water Dropper
 *
 * Varies a single parameter across its full range while holding the others
 * fixed, evaluating an output metric at each step with the real (headless,
 * deterministic) PhysicsEngine. This turns the hidden physics into a visible
 * curve — e.g. breakdown voltage vs. pressure reveals the classic Paschen
 * minimum, and power vs. gap shows the quadratic energy scaling.
 */

import { evaluate, costOf } from './optimize.js';
import { paschenBreakdownKV } from './constants.js';

/** Sweepable parameters with their ranges and display metadata. */
export const SWEEP_PARAMS = {
  flowRate:          { min: 1,   max: 15,   label: 'Flow Rate',   unit: 'mL/min' },
  gapDistance:       { min: 1.5, max: 12,   label: 'Spark Gap',   unit: 'mm' },
  inductionFactor:   { min: 0.5, max: 12,   label: 'Coupling',    unit: 'η' },
  dropVolume:        { min: 4,   max: 30,   label: 'Drop Volume', unit: 'μL' },
  bucketCapacitance: { min: 3,   max: 40,   label: 'Capacitance', unit: 'pF' },
  pressure:          { min: 5,   max: 1520, label: 'Air Pressure', unit: 'Torr' },
  humidity:          { min: 0,   max: 1,    label: 'Humidity',     unit: '%' },
};

/**
 * Output metrics. `static` metrics are closed-form (no simulation needed);
 * `optimum` marks whether the interesting extremum is a max or a min.
 */
export const SWEEP_METRICS = {
  power:       { label: 'Power output',      unit: 'mW',      optimum: 'max', compute: (m) => m.power },
  efficiency:  { label: 'Efficiency',        unit: 'mW/cost', optimum: 'max', compute: (m, c) => m.power / costOf(c) },
  sparkRate:   { label: 'Spark rate',        unit: 'Hz',      optimum: 'max', compute: (m) => m.sparkRate },
  peakVoltage: { label: 'Peak voltage',      unit: 'kV',      optimum: 'max', compute: (m) => m.peakVoltage },
  sparkEnergy: { label: 'Spark energy',      unit: 'mJ',      optimum: 'max', compute: (m) => m.sparkEnergy },
  breakdown:   {
    label: 'Breakdown voltage', unit: 'kV', optimum: 'min', static: true,
    compute: (_m, c) => paschenBreakdownKV(c.pressure, c.gapDistance, c.humidity),
  },
};

/**
 * Sweep one parameter and evaluate a metric across its range.
 *
 * @param {object} opts
 *   param      – key from SWEEP_PARAMS to vary
 *   baseParams – all current parameters (held fixed except the swept one)
 *   metric     – key from SWEEP_METRICS (default 'power')
 *   steps      – number of samples across the range (default 40)
 *   warmup/measure/seed – simulation window (dynamic metrics only)
 * @returns {{ param, metric, points: {x,y}[], yMin, yMax, best: {x,y}|null }}
 */
export function sweepParameter(opts) {
  const {
    param,
    baseParams = {},
    metric = 'power',
    steps = 40,
    warmup = 10,
    measure = 28,
    seed,
  } = opts;

  const meta = SWEEP_PARAMS[param];
  const metricDef = SWEEP_METRICS[metric];
  if (!meta || !metricDef) {
    throw new Error(`sweepParameter: unknown param "${param}" or metric "${metric}"`);
  }

  const points = [];
  for (let i = 0; i < steps; i++) {
    const x = meta.min + (meta.max - meta.min) * (i / (steps - 1));
    const candidate = { ...baseParams, [param]: x };
    let y;
    if (metricDef.static) {
      y = metricDef.compute(null, candidate);
    } else {
      const m = evaluate(candidate, { warmup, measure, seed });
      y = metricDef.compute(m, candidate);
    }
    points.push({ x, y: Number.isFinite(y) ? y : null });
  }

  // Extremes over finite points.
  let yMin = Infinity;
  let yMax = -Infinity;
  let best = null;
  const wantMin = metricDef.optimum === 'min';
  for (const p of points) {
    if (p.y === null) continue;
    if (p.y < yMin) yMin = p.y;
    if (p.y > yMax) yMax = p.y;
    if (!best || (wantMin ? p.y < best.y : p.y > best.y)) best = p;
  }
  if (!Number.isFinite(yMin)) { yMin = 0; yMax = 1; }

  return { param, metric, points, yMin, yMax, best };
}
