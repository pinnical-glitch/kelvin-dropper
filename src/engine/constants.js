/**
 * Kelvin Water Dropper — Physical Constants & Scientific Parameters
 *
 * All values are in real SI-derived units appropriate for the simulation.
 * The Kelvin water dropper is a self-exciting electrostatic generator:
 * water droplets pass through cross-wired induction rings, creating
 * positive feedback and exponential charge growth until dielectric
 * breakdown of air produces a spark.
 *
 * Physical reference:
 *   - Dielectric breakdown of dry air: ≈ 3 kV/mm (see Paschen's law below)
 *   - Air ionization coefficients (Townsend): A ≈ 15, B ≈ 365
 */

// ─── Paschen's Law (pressure-dependent dielectric breakdown) ─────────────
//
// Breakdown voltage follows Paschen's law rather than a flat 3 kV/mm rule:
//
//   V_b = B·(p·d) / [ ln(A·p·d) − ln(ln(1 + 1/γ)) ]
//
// where p·d is the pressure–gap product (Torr·cm). A and B are the Townsend
// ionization coefficients for air; γ is the secondary-electron emission
// coefficient of the electrodes. This reproduces the classic Paschen curve,
// including the minimum (~327 V) and the near-linear high-p·d regime.
export const PASCHEN_A = 15;    // cm⁻¹·Torr⁻¹ — ionization coefficient (air)
export const PASCHEN_B = 365;   // V·cm⁻¹·Torr⁻¹ — ionization coefficient (air)
export const SECONDARY_EMISSION_GAMMA = 0.02; // γ — secondary emission (air/metal)

/**
 * Relative-humidity correction to dielectric strength. Water vapour has a
 * higher electron-attachment coefficient than dry air, so moist air breaks
 * down at a lower voltage. Modelled as a linear attenuation of the dry-air
 * Paschen voltage (a common first-order approximation, ~10–15% lower at 100%
 * RH). RH is given as a fraction (0–1).
 */
export const HUMIDITY_ATTENUATION = 0.15;

/** Default relative humidity (fraction). ~30% ≈ typical laboratory air. */
export const DEFAULT_HUMIDITY = 0.3;

/** Standard atmospheric pressure (Torr). */
export const ATM_PRESSURE_TORR = 760;

/** Default chamber pressure (Torr) — 1 atm. */
export const DEFAULT_PRESSURE = 760;

/**
 * Paschen breakdown voltage.
 *
 * @param {number} pressureTorr  chamber pressure in Torr
 * @param {number} gapMm         electrode gap in millimetres
 * @returns {number} breakdown voltage in kV (clamped to be finite & positive)
 */
export function paschenBreakdownKV(pressureTorr, gapMm, relativeHumidity = 0) {
  const pd = pressureTorr * (gapMm / 10); // Torr·cm
  if (pd <= 0) return Infinity;
  const apd = PASCHEN_A * pd;
  // Below the left branch (very small p·d) the log term is undefined — no
  // Townsend avalanche is possible, so breakdown is effectively unreachable.
  if (apd <= 1) return Infinity;
  const denom = Math.log(apd) - Math.log(Math.log(1 + 1 / SECONDARY_EMISSION_GAMMA));
  if (denom <= 1e-6) return Infinity;
  const volts = (PASCHEN_B * pd) / denom;
  // Humidity attenuates the dielectric strength (electron attachment).
  const rh = Math.max(0, Math.min(1, relativeHumidity));
  const correction = 1 - HUMIDITY_ATTENUATION * rh;
  return (volts / 1000) * correction; // V → kV
}

// ─── Default Simulation Parameters (SI-derived) ─────────────────────────

/** Water flow rate per nozzle (mL/min) — controls droplet production rate */
export const DEFAULT_FLOW_RATE = 6.0;         // mL/min

/** Average water droplet volume (μL) — determines droplet size */
export const DEFAULT_DROP_VOLUME = 14.0;      // μL

/** Spark gap distance (mm) — distance between discharge rod tips */
export const DEFAULT_GAP_DISTANCE = 5.0;      // mm

/** Bucket self-capacitance (pF) — capacitance of each collection bucket */
export const DEFAULT_BUCKET_CAPACITANCE = 15.0; // pF

/**
 * Induction coupling constant (F/m³, effective).
 * Formula: q_droplet = k_induction · V_ring · droplet_volume
 * Encapsulates ring geometry, droplet elongation, and nozzle proximity effects.
 * Default 4e-5 F/m³ gives ~12s charge time at 6 mL/min, 5mm gap.
 * Slider scale factor: k_actual = slider_value × 1e-5
 */
export const K_INDUCTION_DEFAULT = 4.0; // slider value (× 1e-5 = 4e-5 F/m³)
export const K_INDUCTION_SCALE = 1e-5;   // F/m³ per slider unit

/** Initial random charge imbalance magnitude (Coulombs) — seeds the feedback loop */
export const INITIAL_CHARGE_IMBALANCE_C = 1e-9; // Coulombs

/** Spark charge decay time constant (seconds) — exponential decay of Q during spark */
export const SPARK_DECAY_TAU = 0.05;  // ~3 frames at 60fps

/** Droplet fall time (seconds) — time from ring to bucket for charge transfer */
export const DROPLET_FALL_TIME = 2.5; // seconds

// ─── Derived & Fixed Simulation Parameters ──────────────────────────────

/** Maximum voltage displayed (kV). Higher values clamp for visual stability. */
export const MAX_VOLTAGE_KV = 40.0;

/** Spark duration in seconds */
export const SPARK_DURATION = 0.35;            // s

/** Number of electric field lines to draw */
export const FIELD_LINE_COUNT = 8;

/** Voltage history buffer length for oscilloscope trace */
export const CHART_HISTORY_LENGTH = 180;

// ─── Canvas Dimensions ───────────────────────────────────────────────────

export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 600;

// ─── Layout Positions (fractions of canvas size) ─────────────────────────

export const LAYOUT = {
  reservoir:     { x: 0.5,  y: 0.055 },
  leftNozzle:    { x: 0.32, y: 0.09 },
  rightNozzle:   { x: 0.68, y: 0.09 },
  leftStream:    { x: 0.32, y: 0.12 },
  rightStream:   { x: 0.68, y: 0.12 },
  leftRing:      { x: 0.32, y: 0.34 },
  rightRing:     { x: 0.68, y: 0.34 },
  leftBucket:    { x: 0.32, y: 0.73 },
  rightBucket:   { x: 0.68, y: 0.73 },
  leftRod:       { x: 0.42, y: 0.84 },
  rightRod:      { x: 0.58, y: 0.84 },
  supportBase:   { x: 0.5,  y: 0.94 },
  table:         { x: 0.5,  y: 0.97 },
};

// ─── Scientific Color Palette ────────────────────────────────────────────
// Inspired by laboratory instrumentation displays (oscilloscopes,
// spectrum analyzers, and high-voltage lab equipment).

export const COLORS = {
  // Backgrounds
  background:        '#07060e',
  surface:           '#0d0c1a',
  grid:              'rgba(30, 40, 80, 0.20)',
  gaugeBg:           'rgba(10, 12, 30, 0.6)',

  // Water / fluidics
  water:             'rgba(120, 200, 240, 0.70)',
  waterStream:       'rgba(100, 180, 230, 0.25)',

  // Structural elements
  metalRing:         '#6078a0',
  metalRingGlow:     '#8098c8',
  bucketBody:        '#1a1e34',
  bucketRim:         '#3a4a70',
  support:           '#121624',
  nozzle:            '#3a4a6a',

  // ── Authentic Apparatus Materials ────────────────────────────────────
  // Brass — used for nozzles, bucket bodies, electrode balls, terminals
  brass:             '#b89644',
  brassLight:        '#e8d48a',
  brassDark:         '#7a5e28',
  brassHighlight:    '#f8f0c0',

  // Copper — used for cross-wires, ring attachments
  copper:            '#cc7744',
  copperLight:       '#eeaa66',
  copperDark:        '#995533',

  // Mahogany / hardwood — for the base platform
  wood:              '#3a2210',
  woodLight:         '#5a3a20',
  woodDark:          '#281408',

  // Glass pillars — transparent supports with refraction
  glass:             'rgba(160, 200, 240, 0.12)',
  glassHighlight:    'rgba(200, 230, 255, 0.25)',
  glassEdge:         'rgba(120, 160, 200, 0.20)',

  // Polished brass ball electrodes
  ball:              '#c8a040',
  ballHighlight:     '#ffeeb0',
  ballShadow:        '#6a4e20',

  // Electrostatic charge indicators
  positiveCharge:    '#ff4a5a',
  positiveChargeGlow:'#ff2a4a',
  negativeCharge:    '#3ab0ff',
  negativeChargeGlow:'#1ac8ff',

  // Discharge and spark
  sparkCore:         '#ffffff',
  wireCross:         '#ee8844',
  rod:               '#6078a0',
  fieldLine:         'rgba(80, 130, 240, 0.15)',

  // Typography
  textPrimary:       '#c8d0ec',
  textSecondary:     '#6870a0',
  textMuted:         '#485078',

  // Instrument readings
  gaugePositive:     '#ff4a5a',
  gaugeNegative:     '#3ab0ff',
  chartLine:         '#ee8844',
  chartGrid:         'rgba(60, 80, 140, 0.15)',

  // Oscilloscope
  scopeTrace:        '#44ddaa',
  scopeGrid:         'rgba(40, 80, 60, 0.25)',
  scopeLabel:        '#40a080',
};

// ─── Unit Labels ─────────────────────────────────────────────────────────

export const UNITS = {
  voltage:      'kV',
  current:      'nA',
  charge:       'nC',
  capacitance:  'pF',
  conductance:  'pS',
  gap:          'mm',
  pressure:     'Torr',
  humidity:     '%',
  flowRate:     'mL/min',
  dropVolume:   'μL',
  energy:       'mJ',
  field:        'kV/cm',
  frequency:    'Hz',
};
