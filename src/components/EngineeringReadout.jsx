import React, { useState } from 'react';

/**
 * Engineering Readout — an explainability layer for the scholarship-facing
 * audience. It shows the live governing equations with the *current* numbers
 * substituted in, plus operating-regime detection, so the underlying physics
 * (electrostatic induction, Paschen breakdown, corona inception) is explicit
 * rather than hidden in code.
 */
export default function EngineeringReadout({ measurements }) {
  const [open, setOpen] = useState(false);
  const m = measurements || {};
  if (!m.V1 && m.V1 !== 0) return null;

  const gapCm = (m.gapDistance || 0) / 10;
  const E = m.fieldStrength || 0;
  const E_onset = m.coronaOnsetField || 0;
  const belowPaschen = m.breakdownVoltage === Infinity || m.breakdownVoltage > 1e3;
  const corona = m.coronaActive;

  const fmt = (v, d = 2) => (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v)))
    ? '∞' : v.toFixed(d);

  return (
    <div className="glass-surface eng-readout">
      <button className="eng-header" onClick={() => setOpen((v) => !v)}>
        <span>📐 Engineering Readout</span>
        <span className={`eng-chevron ${open ? '' : 'is-rotated'}`}>▼</span>
      </button>

      {/* Regime badges — always visible */}
      <div className="eng-badges">
        <span className={`eng-badge ${belowPaschen ? 'warn' : 'ok'}`}>
          {belowPaschen ? 'Below Paschen min' : 'Paschen regime'}
        </span>
        <span className={`eng-badge ${corona ? 'danger' : 'ok'}`}>
          {corona ? 'Corona active' : 'No corona'}
        </span>
      </div>

      <div className={`eng-body ${open ? 'is-open' : ''}`} style={{ maxHeight: open ? 520 : 0 }}>
        <div className="eng-section-title">Electrostatic induction</div>
        <div className="eng-eq">q = k · V<sub>ring</sub> · V<sub>drop</sub></div>
        <div className="eng-sub">
          q = {fmt(m.chargeTransferRate)} C/s transferred ·
          rings driven by opposite bucket (V<sub>L</sub>↔R, V<sub>R</sub>↔L)
        </div>

        <div className="eng-section-title">Spark (Paschen's law)</div>
        <div className="eng-eq">V<sub>brk</sub> = B·(p·d) / ln(A·p·d) · (1 − α·RH)</div>
        <div className="eng-sub">
          V<sub>brk</sub> = {fmt(m.breakdownVoltage, 1)} kV ·
          E<sub>gap</sub> = {fmt(E, 1)} kV/cm ·
          d = {fmt(m.gapDistance, 1)} mm
        </div>

        <div className="eng-section-title">Corona inception (Peek)</div>
        <div className="eng-eq">E<sub>onset</sub> = δ·k·(1 + 0.0301/√r<sub>gap</sub>)</div>
        <div className="eng-sub">
          E<sub>onset</sub> = {fmt(E_onset, 1)} kV/cm ·
          loss = {m.coronaLossRate ? m.coronaLossRate.toExponential(1) : '0'} C/s
        </div>

        <div className="eng-section-title">Energy</div>
        <div className="eng-eq">E<sub>spark</sub> = ½·C·(ΔV)²</div>
        <div className="eng-sub">
          E<sub>spark</sub> = {fmt(m.sparkEnergy, 3)} mJ ·
          peak = {fmt(m.peakVoltage, 1)} kV ·
          total = {fmt(m.totalEnergy, 2)} mJ
        </div>
      </div>
    </div>
  );
}
