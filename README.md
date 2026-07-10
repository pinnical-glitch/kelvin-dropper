# Kelvin Dropper — Electrostatic Generator Simulator

An interactive, physics-based simulation of a **Kelvin water dropper** — a
self-exciting electrostatic generator that uses falling water droplets and
cross-wired induction rings to build up high voltage until a spark jumps the
gap. The app is built as an engineering teaching/instrumentation tool: the
model is derived from first principles (electrostatic induction, Paschen's law,
and corona discharge), runs in real time on a `<canvas>`, and exposes live
measurements, an oscilloscope, an auto-optimizer, a parameter-sweep explorer,
and an annotated engineering readout.

## The physics

The Kelvin dropper is modelled as a **discrete-charge feedback system**, not a
faked oscillator:

1. **Induction.** Each droplet passing an induction ring acquires a packet of
   charge by electrostatic induction:
   `q = k * V_ring * V_drop`, where `k` is an effective coupling constant
   (F/m^3) that folds in ring geometry, droplet elongation, and nozzle
   proximity. The sign is opposite the ring voltage (a positive ring attracts
   negative ions onto the droplet).
2. **Cross-wiring.** The left ring is driven by the *right* bucket's voltage
   and vice-versa (`V_ring_L = V_R`, `V_ring_R = V_L`). A random imbalance of
   one droplet therefore seeds a runaway that amplifies until breakdown.
3. **Charge accumulation.** Landed droplets deposit charge on the buckets;
   `V = Q / C_bucket` (capacitance in pF).
4. **Spark.** When `|V_L - V_R|` exceeds the air-gap dielectric strength, the
   charge decays exponentially, dissipating `1/2 * C * (DeltaV)^2` per spark.
   The residual charge seeds the next cycle.

### Breakdown — Paschen's law with humidity

The dielectric strength of air is **not** a flat 3 kV/mm. It follows
**Paschen's law**, `V_brk = B*(p*d) / ln(A*p*d)`, where `p*d` is the
pressure-gap product. Relative humidity adds a first-order attenuation
(`V_brk -> V_brk * (1 - alpha * RH)`) because water vapour increases the
electron attachment coefficient of air. This reproduces the classic Paschen
curve, including the minimum at small `p*d` and the near-linear high-`p*d`
regime.

### Corona leakage — Peek's law

Above the **corona-inception field**
`E_onset = delta * k * (1 + 0.0301/sqrt(r_gap))` (Peek, 1929; `delta` is the
relative air density ~ `p / 760 Torr`), the gap ionizes and conducts, bleeding
charge off the buckets with a loss that grows with the square of the
over-voltage. This imposes a realistic, soft voltage ceiling rather than a hard
clamp.

## Features

- **Real-time simulation** on a `<canvas>` (droplets, rings, buckets, sparks).
- **Oscilloscope** — live V1/V2/DeltaV traces with spark trigger and freeze.
- **Auto-optimizer** — headlessly searches the parameter space to maximize
  power-per-cost, raw power, or economy (three objectives).
- **Parameter sweep** — plots any output metric vs. any parameter, making the
  Paschen curve and power-gap scaling visible.
- **Engineering readout** — the governing equations with your live numbers
  substituted in, plus operating-regime detection.
- **CSV export** of the full data log.
- **Light / dark themes**.

## Architecture

```
src/
  engine/
    constants.js   physical constants + paschenBreakdownKV()
    physics.js     PhysicsEngine — discrete-charge feedback model
    optimize.js    headless parameter optimizer (deterministic RNG)
    sweep.js       parameter-sweep explorer
    sparkSound.js  WebAudio spark cue
  components/
    SimulationCanvas.jsx   canvas render + animation loop
    ControlPanel.jsx       parameter sliders + circuit readout
    DashboardPanel.jsx     gauges / charts / history
    OscilloscopePanel.jsx  interactive scope
    SweepPanel.jsx         sweep explorer
    EngineeringReadout.jsx annotated equations + regime badges
  App.jsx          composition, state, keyboard shortcuts
```

The **engine is fully decoupled** from React: `PhysicsEngine` has no view
dependencies, so the optimizer and sweep run it headlessly (deterministic via a
seeded PRNG) and the same engine drives the live view.

## Running

```bash
npm install
npm run dev       # dev server (no service-worker caching)
npm run build     # production build to dist/
npm test          # vitest unit + component tests
```

## Notes on validation

- Paschen output is sanity-checked at STP (approx 15-20 kV at a 5 mm gap) and
  decreases with pressure, matching the empirical curve.
- Corona onset field is in the expected ~30 kV/cm range for air at 1 atm.
- The optimization/sweep results are reproducible: a seeded RNG makes every
  candidate comparison apples-to-apples.

> Educational model. Constants are physically motivated but tuned for
> visualization; magnitudes are illustrative rather than calibrated to a
> specific apparatus.
