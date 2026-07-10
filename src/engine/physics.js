/**
 * Physics Engine — Kelvin Water Dropper (Discrete Charge Model)
 *
 * The Kelvin water dropper is a self-exciting electrostatic generator.
 * This implementation models the actual physics mechanism:
 *
 *   1. Each water droplet passing through an induction ring acquires a
 *      discrete packet of charge by electrostatic induction.
 *   2. The rings are cross-wired: left ring = right bucket voltage,
 *      right ring = left bucket voltage.
 *   3. Charge accumulates on buckets step by step, one droplet at a time.
 *   4. When |V_left − V_right| exceeds the air gap's dielectric breakdown,
 *      a spark discharge exponentially decays both buckets' charge.
 *   5. The residual after spark, plus the initial random imbalance, seeds
 *      the next cycle — no hidden oscillator or fake sine wave.
 *
 * State variables:
 *   Q_left, Q_right  — charge on each bucket (Coulombs)
 *   V_left, V_right  — derived: Q / C_bucket (kV, for display)
 *
 * Cross-wiring (real assignment every timestep):
 *   V_ring_left  = V_right
 *   V_ring_right = V_left
 *
 * Droplet charge induction (per droplet event):
 *   q_droplet = k_induction · 4π · ε₀ · r_drop · V_ring
 *   Sign: opposite of ring sign (electrostatic induction)
 *
 * Charge transfer:
 *   After fall-time delay, q_droplet is added to its bucket's Q.
 *
 * Spark discharge:
 *   Q decays exponentially: Q *= exp(−dt / τ) each substep
 *   Until Q is near-zero, then ends; residual seeds next cycle.
 */

import {
  DEFAULT_FLOW_RATE,
  DEFAULT_DROP_VOLUME,
  DEFAULT_GAP_DISTANCE,
  DEFAULT_BUCKET_CAPACITANCE,
  DEFAULT_PRESSURE,
  DEFAULT_HUMIDITY,
  paschenBreakdownKV,
  K_INDUCTION_DEFAULT,
  K_INDUCTION_SCALE,
  INITIAL_CHARGE_IMBALANCE_C,
  MAX_VOLTAGE_KV,
  SPARK_DURATION,
  SPARK_DECAY_TAU,
  DROPLET_FALL_TIME,
} from './constants.js';

/** Physics substep (60 Hz) */
const PHYSICS_DT = 1 / 60;

/** Threshold below which spark ends — tiny residual seeds next cycle */
const SPARK_END_THRESHOLD = 1e-15; // Coulombs

export class PhysicsEngine {
  constructor() {
    // Physical parameters
    this.flowRate = DEFAULT_FLOW_RATE;              // mL/min
    this.dropVolume = DEFAULT_DROP_VOLUME;           // μL
    this.gapDistance = DEFAULT_GAP_DISTANCE;         // mm
    this.bucketCapacitance = DEFAULT_BUCKET_CAPACITANCE; // pF
    this.pressure = DEFAULT_PRESSURE;                // Torr — chamber air pressure
    this.humidity = DEFAULT_HUMIDITY;                // 0–1 — relative humidity
    this.k_induction = K_INDUCTION_DEFAULT * K_INDUCTION_SCALE; // F/m³

    // Derived constants
    this._dropRadius = 0;   // m
    this._dropRate = 0;     // Hz
    this._dropInterval = 0; // s between droplets
    this._C_F = 0;          // bucket capacitance in Farads
    this._vBreakdown = 0;   // breakdown voltage in kV

    this.speedMultiplier = 1;
    this.paused = false;

    // Droplet state
    this._leftDroplets = [];   // in-flight: [{charge, remainingTime}]
    this._rightDroplets = [];
    this._dropletTimer = 0;    // counts up toward next droplet formation

    this.reset();
    this._recalculateDerived();
  }

  // ─── Derived Parameters ───────────────────────────────────────────────

  _recalculateDerived() {
    const V_m3 = this.dropVolume * 1e-9;           // μL → m³
    this._dropRadius = Math.cbrt((3 * V_m3) / (4 * Math.PI)); // m
    const Q_m3ps = (this.flowRate * 1e-6) / 60;     // mL/min → m³/s
    this._dropRate = Q_m3ps / V_m3;                  // Hz
    this._dropInterval = this._dropRate > 0 ? 1 / this._dropRate : Infinity;
    this._C_F = this.bucketCapacitance * 1e-12;     // pF → F
    // Pressure- and humidity-dependent dielectric breakdown (Paschen's law).
    this._vBreakdown = paschenBreakdownKV(this.pressure, this.gapDistance, this.humidity); // kV
  }

  // ─── Voltage Getters (derived from Q) ─────────────────────────────────

  get V1() { return this.Q_left / this._C_F / 1000; }  // V → kV
  get V2() { return this.Q_right / this._C_F / 1000; } // V → kV

  // ─── Cross-wiring: ring voltages from opposite bucket voltages ────────

  get V_ring_left()  { return this.V2; }   // left ring = right bucket voltage
  get V_ring_right() { return this.V1; }   // right ring = left bucket voltage

  // ─── State Management ─────────────────────────────────────────────────

  reset() {
    // Random initial charge imbalance — conserved between buckets:
    // One bucket gets +Q, the other gets −Q (total charge = 0)
    const sign = Math.random() < 0.5 ? 1 : -1;
    this.Q_left = sign * Math.random() * INITIAL_CHARGE_IMBALANCE_C;
    this.Q_right = -this.Q_left;

    this.sparkActive = false;
    this.sparkTimer = 0;
    this.sparkIntensity = 0;
    this.coronaActive = false;
    this.coronaOnsetField = 0;
    this.coronaLossRate = 0;
    this.cycleCount = 0;
    this.timeAccum = 0;

    // Charge-transfer feedback-loop diagnostics
    this.chargeTransferRate = 0; // C/s transferred via the loop
    this._lastRingVoltages = { V_ring_left: 0, V_ring_right: 0 };

    // Scientific measurements
    this.peakVoltage = 0;
    this.sparkEnergy = 0;
    this.totalEnergyDissipated = 0;
    this.sparkRate = 0;
    this._totalTime = 0;
    this._sparkCountForRate = 0;
    this._rateTimer = 0;

    // Reset droplet queues and formation timer
    this._leftDroplets = [];
    this._rightDroplets = [];
    this._dropletTimer = 0;

    this._recalculateDerived();
  }

  // ─── Parameter Setting ────────────────────────────────────────────────

  setParams(params) {
    let needsRecalc = false;

    if (params.flowRate !== undefined) {
      this.flowRate = params.flowRate;
      needsRecalc = true;
    }
    if (params.dropVolume !== undefined) {
      this.dropVolume = params.dropVolume;
      needsRecalc = true;
    }
    if (params.gapDistance !== undefined) {
      this.gapDistance = params.gapDistance;
      needsRecalc = true;
    }
    if (params.bucketCapacitance !== undefined) {
      this.bucketCapacitance = params.bucketCapacitance;
      needsRecalc = true;
    }
    if (params.pressure !== undefined) {
      this.pressure = params.pressure;
      needsRecalc = true;
    }
    if (params.humidity !== undefined) {
      this.humidity = params.humidity;
      needsRecalc = true;
    }
    if (params.inductionFactor !== undefined) {
      // Maps UI slider value to physical k_induction in F/m³
      this.k_induction = params.inductionFactor * K_INDUCTION_SCALE;
      needsRecalc = true;
    }
    if (params.speedMultiplier !== undefined) this.speedMultiplier = params.speedMultiplier;
    if (params.paused !== undefined) this.paused = params.paused;

    if (needsRecalc) this._recalculateDerived();
  }

  // ─── Time Integration ─────────────────────────────────────────────────

  step(dt) {
    this.timeAccum += dt * this.speedMultiplier;
    this._totalTime += dt * this.speedMultiplier;

    const maxSubSteps = 10;
    let steps = Math.min(Math.floor(this.timeAccum / PHYSICS_DT), maxSubSteps);
    this.timeAccum -= steps * PHYSICS_DT;

    for (let i = 0; i < steps; i++) {
      this._substep(PHYSICS_DT);
    }

    // Update spark rate measurement every 2s
    this._rateTimer += dt * this.speedMultiplier;
    if (this._rateTimer >= 2.0) {
      this.sparkRate = this._sparkCountForRate / this._rateTimer;
      this._sparkCountForRate = 0;
      this._rateTimer = 0;
    }
  }

  _substep(dt) {
    if (this.paused) return;

    if (this.sparkActive) {
      this._updateSpark(dt);
      // During spark, droplets still form and fall (they just land on already-discharging buckets)
    }

    // ── 1. Form new droplets if timer has elapsed ────────────────────────
    this._dropletTimer += dt;
    while (this._dropletTimer >= this._dropInterval && this._dropInterval < Infinity) {
      this._dropletTimer -= this._dropInterval;
      this._formDroplets();
    }

    // ── 2. Charge-transfer feedback loop ────────────────────────────────
    // In-flight droplets land and deposit their induced charge; the updated
    // bucket voltages re-drive the cross-wired rings for the next droplets.
    this._chargeTransferFeedbackLoop(dt);

    // ── 2b. Corona leakage (Peek onset) ─────────────────────────────────
    // Above the corona inception field the gap bleeds charge, imposing a
    // realistic voltage ceiling. See _applyCoronaLeakage().
    this._applyCoronaLeakage(dt);

    // ── 3. Clamp for stability ──────────────────────────────────────────
    const maxQ = MAX_VOLTAGE_KV * 1000 * this._C_F; // kV → V → C
    this.Q_left = Math.max(-maxQ, Math.min(maxQ, this.Q_left));
    this.Q_right = Math.max(-maxQ, Math.min(maxQ, this.Q_right));

    // ── 4. Track peak voltage ────────────────────────────────────────────
    this.peakVoltage = Math.max(this.peakVoltage, Math.abs(this.V1), Math.abs(this.V2));

    // ── 5. Check spark condition ─────────────────────────────────────────
    if (!this.sparkActive && Math.abs(this.V1 - this.V2) > this._vBreakdown) {
      this.triggerSpark();
    }
  }

  // ─── Droplet Formation ────────────────────────────────────────────────

  /** Form one droplet on each stream (simultaneous left/right detachment) */
  _formDroplets() {
    // Left stream: ring voltage = V_ring_left = V_right bucket
    // Induction sign: if ring is positive, droplet acquires negative charge
    //   (ring attracts negative ions, they detach with droplet)
    const q_left = this._computeDropletCharge(this.V_ring_left);
    this._leftDroplets.push({
      charge: q_left,
      remainingTime: DROPLET_FALL_TIME * (0.85 + Math.random() * 0.3), // slight jitter
    });

    // Right stream: ring voltage = V_ring_right = V_left bucket
    const q_right = this._computeDropletCharge(this.V_ring_right);
    this._rightDroplets.push({
      charge: q_right,
      remainingTime: DROPLET_FALL_TIME * (0.85 + Math.random() * 0.3),
    });
  }

  /**
   * Compute induced charge on a droplet passing through a ring at V_ring.
   *
   *   q = k_induction · V_ring · droplet_volume
   *
   * Per the electrostatic induction model from the reference specification:
   *   q = k_induction · V_ring · droplet_volume
   * where k_induction has units F/m³ (effective coupling constant encompassing
   * ring geometry, droplet elongation, and nozzle proximity effects).
   *
   * Sign convention: electrostatic induction attracts opposite charge.
   * A positive ring attracts negative ions → droplet becomes negative.
   * So q_droplet has the OPPOSITE sign of V_ring.
   */
  _computeDropletCharge(V_ring_kV) {
    const V_ring_V = V_ring_kV * 1000; // kV → V
    const vol_m3 = this.dropVolume * 1e-9; // μL → m³
    // Exact formula from spec: q = k_induction · V_ring · droplet_volume
    // where k_induction has units F/m³ (effective coupling constant)
    // Sign: opposite of ring (electrostatic induction: positive ring → negative droplet)
    return -this.k_induction * V_ring_V * vol_m3; // Coulombs
  }

  // ─── Droplet Fall & Landing ───────────────────────────────────────────

  /** Advance in-flight droplets; transfer landed charges to the bucket */
  _tickDroplets(dt, dropletQueue, addCharge) {
    for (let i = dropletQueue.length - 1; i >= 0; i--) {
      const d = dropletQueue[i];
      d.remainingTime -= dt;
      if (d.remainingTime <= 0) {
        // Droplet lands — transfer its charge to the bucket
        addCharge(d.charge);
        dropletQueue.splice(i, 1);
      }
    }
  }

  // ─── Charge-Transfer Feedback Loop ────────────────────────────────────
  //
  // This is the self-exciting heart of the Kelvin generator. The two induction
  // rings are cross-wired to the OPPOSITE buckets, so every falling droplet
  // carries an induced charge proportional to the opposite bucket's voltage
  // (with the sign inverted by electrostatic induction). When a droplet lands
  // it deposits that charge into its own bucket, which immediately changes the
  // opposite ring's drive for the droplets that follow — a positive-feedback
  // loop that amplifies any seed imbalance until |V1 − V2| reaches breakdown.
  //
  // One substep of the loop:
  //   1. Read the cross-wired ring voltages (left ring ← right bucket, etc.).
  //   2. Advance in-flight droplets; land any that have finished falling.
  //   3. Landed charge updates the bucket, which closes the loop by re-driving
  //      the ring the next droplet will pass through.
  //
  // @param {number} dt  substep time (s)
  // @returns {{ dQ_left:number, dQ_right:number }} signed net charge (C)
  //          actually transferred to each bucket this substep.

  _chargeTransferFeedbackLoop(dt) {
    // 1. Cross-wiring: the left ring is driven by the right bucket and
    //    vice-versa. (These getters are V_ring_left === V2, V_ring_right === V1.)
    const V_ring_left = this.V_ring_left;
    const V_ring_right = this.V_ring_right;

    // 2. Advance in-flight droplets and land any that have reached the bucket.
    //    Each landed droplet closes the loop by depositing its induced
    //    (opposite-sign) charge into the bucket.
    let dQ_left = 0;
    let dQ_right = 0;
    this._tickDroplets(dt, this._leftDroplets, (q) => { this.Q_left += q; dQ_left += q; });
    this._tickDroplets(dt, this._rightDroplets, (q) => { this.Q_right += q; dQ_right += q; });

    // 3. Diagnostic: instantaneous charge-transfer rate (C/s) visualizes the
    //    runaway growth of the self-exciting loop for the oscilloscope trace.
    this.chargeTransferRate = dt > 0 ? (dQ_left + dQ_right) / dt : 0;
    this._lastRingVoltages = { V_ring_left, V_ring_right };

    return { dQ_left, dQ_right };
  }

  // ─── Corona Leakage (Peek's law) ────────────────────────────────────────
  //
  // When the field across the gap rises above the corona-inception field, the
  // ionized air begins to conduct and bleeds charge off the buckets. The
  // inception field follows Peek's formula:
  //
  //   E_onset = δ · k · (1 + 0.0301 / √r_gap)     [kV/cm], δ = p / p₀
  //
  // where r_gap is the equivalent gap radius in cm, k ≈ 30 (kV/cm)·(atm)^½
  // for air, and δ is the relative air density (≈ pressure / 760 Torr here,
  // neglecting temperature). Charge loss grows with the square of the
  // over-voltage above onset, giving a soft voltage ceiling well below the
  // hard clamp.
  //
  // References: Peek (1929), "Dielectric Phenomena in High-Voltage Engineering".

  _coronaOnsetField() {
    const rGap = this.gapDistance * 1e-1;            // mm → cm (approx. gap radius)
    const peeks_k = 30;                              // kV/cm·atm^½ (air)
    const delta = this.pressure / 760;              // relative air density
    const E_onset = delta * peeks_k * (1 + 0.0301 / Math.sqrt(Math.max(rGap, 1e-3)));
    return E_onset; // kV/cm
  }

  _applyCoronaLeakage(dt) {
    if (this.sparkActive) return; // spark discharge dominates during a spark
    const E = this.getFieldStrength();              // kV/cm (dV across the gap)
    const E_onset = this._coronaOnsetField();
    this.coronaActive = E > E_onset;
    this.coronaOnsetField = E_onset;
    if (!this.coronaActive) {
      this.coronaLossRate = 0;
      return;
    }
    // Leakage current ∝ (E − E_onset)² ; convert to a charge-decay rate.
    const over = E - E_onset;                        // kV/cm
    const lossCoupling = 3e-11;                      // C·cm² / (kV² · s) — tuning constant
    const iLoss = lossCoupling * over * over;        // C/s
    const dQ = iLoss * dt;                            // C
    const sign = Math.sign(this.Q_left) || 1;
    this.Q_left -= dQ * sign;
    this.Q_right += dQ * sign; // opposite bucket: leakage also relaxes the differential
    this.coronaLossRate = iLoss;                     // C/s, for readout
  }

  // ─── Spark Lifecycle ──────────────────────────────────────────────────

  triggerSpark() {
    this.sparkActive = true;
    this.sparkTimer = SPARK_DURATION;
    this.sparkIntensity = 1;
    this.cycleCount++;
    this._sparkCountForRate++;

    // Pre-spark voltages for energy calculation
    const V1pre = this.V1;
    const V2pre = this.V2;
    const deltaV = Math.abs(V1pre - V2pre) * 1000; // kV → V
    this.sparkEnergy = 0.5 * this._C_F * deltaV * deltaV * 1000; // J → mJ
    this.totalEnergyDissipated += this.sparkEnergy;
  }

  _updateSpark(dt) {
    // Exponential decay of both buckets' charge
    // Q *= exp(-dt / tau) — decays toward zero smoothly over ~3 frames
    const decay = Math.exp(-dt / SPARK_DECAY_TAU);
    this.Q_left *= decay;
    this.Q_right *= decay;

    // Update spark intensity for visual rendering (diminishing over time)
    this.sparkTimer -= dt;
    this.sparkIntensity = Math.max(0, this.sparkTimer / SPARK_DURATION);

    // End spark when charge is negligible — residual seeds next cycle
    if (this.sparkIntensity <= 0 || (Math.abs(this.Q_left) < SPARK_END_THRESHOLD &&
                                      Math.abs(this.Q_right) < SPARK_END_THRESHOLD)) {
      this.sparkActive = false;
      this.sparkIntensity = 0;
      // Tiny residual charge remains naturally from the exponential decay;
      // no need to inject artificial seed — whatever tiny Q is left will
      // be amplified by the feedback loop.
    }
  }

  // ─── Public Accessors ─────────────────────────────────────────────────

  getVoltageDiff() {
    return Math.abs(this.V1 - this.V2);
  }

  getDominantPolarity() {
    return Math.sign(this.V1);
  }

  getStreamDeflection(index) {
    // Visual deflection proportional to the OPPOSITE bucket's voltage
    // (the ring at that voltage deflects the stream via electrostatic attraction)
    if (index === 0) return this.V2 * 0.020;  // Left stream deflected by right bucket field
    return this.V1 * 0.020;                    // Right stream deflected by left bucket field
  }

  getFieldStrength() {
    const gap_cm = this.gapDistance / 10;
    return this.getVoltageDiff() / gap_cm;
  }

  getMeasurements() {
    return {
      V1: this.V1,
      V2: this.V2,
      deltaV: this.getVoltageDiff(),
      peakVoltage: this.peakVoltage,
      fieldStrength: this.getFieldStrength(),
      sparkEnergy: this.sparkEnergy,
      totalEnergy: this.totalEnergyDissipated,
      sparkRate: this.sparkRate,
      cycleCount: this.cycleCount,
      dropRate: this._dropRate,
      isSparking: this.sparkActive,
      gapDistance: this.gapDistance,
      flowRate: this.flowRate,
      capacitance: this.bucketCapacitance,
      pressure: this.pressure,
      humidity: this.humidity,
      coronaActive: this.coronaActive,
      coronaOnsetField: this.coronaOnsetField,
      coronaLossRate: this.coronaLossRate,
      Q_left: this.Q_left,
      Q_right: this.Q_right,
      chargeTransferRate: this.chargeTransferRate,
      ringVoltageLeft: this._lastRingVoltages.V_ring_left,
      ringVoltageRight: this._lastRingVoltages.V_ring_right,
      breakdownVoltage: this._vBreakdown,
      dropRadius_um: this._dropRadius * 1e6,
    };
  }
}
