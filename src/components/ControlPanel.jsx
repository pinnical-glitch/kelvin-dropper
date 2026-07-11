import React, { useEffect, useState, useRef } from 'react';
import { UNITS } from '../engine/constants.js';

export default function ControlPanel({ params, onChange }) {
  const [polarity, setPolarity] = useState('--');
  const [tipOpen, setTipOpen] = useState(true);
  const [flashKeys, setFlashKeys] = useState({});
  const [measurements, setMeasurements] = useState(null);
  const [activeSection, setActiveSection] = useState('controls');

  // Listen for polarity events from canvas
  useEffect(() => {
    const handler = (e) => setPolarity(e.detail);
    window.addEventListener('kelvin-polarity', handler);
    return () => window.removeEventListener('kelvin-polarity', handler);
  }, []);

  // Listen for measurement updates from canvas
  useEffect(() => {
    const handler = (e) => setMeasurements(e.detail);
    window.addEventListener('kelvin-measurements', handler);
    return () => window.removeEventListener('kelvin-measurements', handler);
  }, []);

  // Flash slider values on keyboard change
  const prevParamsRef = useRef(params);
  useEffect(() => {
    const prev = prevParamsRef.current;
    const changed = [];
    if (prev.flowRate !== params.flowRate) changed.push('flowRate');
    if (prev.gapDistance !== params.gapDistance) changed.push('gapDistance');
    if (prev.inductionFactor !== params.inductionFactor) changed.push('inductionFactor');
    if (prev.speedMultiplier !== params.speedMultiplier) changed.push('speedMultiplier');
    if (prev.dropVolume !== params.dropVolume) changed.push('dropVolume');
    if (prev.bucketCapacitance !== params.bucketCapacitance) changed.push('bucketCapacitance');
    if (prev.pressure !== params.pressure) changed.push('pressure');
    if (prev.humidity !== params.humidity) changed.push('humidity');
    if (changed.length > 0) {
      const newFlashes = {};
      changed.forEach((k) => { newFlashes[k] = Date.now(); });
      setFlashKeys((prev) => ({ ...prev, ...newFlashes }));
      setTimeout(() => {
        setFlashKeys((prev) => {
          const next = { ...prev };
          changed.forEach((k) => { delete next[k]; });
          return next;
        });
      }, 400);
    }
    prevParamsRef.current = params;
  }, [params]);

  const handleChange = (key) => (e) => {
    onChange({ ...params, [key]: parseFloat(e.target.value) });
  };

  const meas = measurements;
  const m = meas || {};

  return (
    <div className="control-panel glass-surface" style={{ padding: '16px 18px' }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 10,
      }}>
        <h2 style={{
          margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)',
          letterSpacing: '0.3px', display: 'flex', alignItems: 'center', gap: 6,
        }}>
          <span style={{ fontSize: 15 }}>⚙</span> Controls
        </h2>
      </div>

      {/* Quick-actions row */}
      <div style={{
        display: 'flex', gap: 4, marginBottom: 12,
        padding: 3, borderRadius: 8,
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid var(--border-glass)',
      }}>
        {[
          { key: 'gauges', label: 'Metrics' },
          { key: 'controls', label: 'Params' },
          { key: 'circuit', label: 'Circuit' },
        ].map(({ key, label }) => (
          <button key={key}
            onClick={() => setActiveSection(key)}
            style={{
              flex: 1, padding: '4px 6px', borderRadius: 5,
              border: 'none', cursor: 'pointer',
              fontSize: 9, fontWeight: 600,
              textTransform: 'uppercase', letterSpacing: '0.4px',
              fontFamily: '"JetBrains Mono", "Fira Code", monospace',
              background: activeSection === key
                ? 'rgba(74, 122, 255, 0.15)'
                : 'transparent',
              color: activeSection === key ? '#4a7aff' : 'var(--text-dim)',
              transition: 'background 140ms var(--ease-out), color 140ms var(--ease-out)',
            }}>
            {label}
          </button>
        ))}
      </div>

      {activeSection === 'gauges' && (
        <>
          {/* Measurement Dashboard */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 5,
            marginBottom: 10,
          }}>
            <MeasValue label="Peak V" value={m.peakVoltage} unit={UNITS.voltage}
              color={m.peakVoltage > 20 ? '#ff4a5a' : '#3ab0ff'} />
            <MeasValue label="ΔV" value={m.deltaV} unit={UNITS.voltage}
              color={m.deltaV > m.breakdownVoltage ? '#ff4a5a' : '#ee8844'} />
            <MeasValue label="Spark Energy" value={m.sparkEnergy} unit={UNITS.energy}
              color="#ee8844" decimals={3} />
            <MeasValue label="Spark Rate" value={m.sparkRate} unit="Hz"
              color="#44ddaa" decimals={2} />
            <MeasValue label="Field" value={m.fieldStrength} unit={UNITS.field}
              color={m.fieldStrength > 25 ? '#ff4a5a' : '#ffcc44'} decimals={1} />
            <MeasValue label="Total E" value={m.totalEnergy} unit={UNITS.energy}
              color="#8890c0" decimals={2} />
          </div>

          {/* Polarity indicator */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            marginBottom: 6, padding: '6px 10px',
            background: 'rgba(255,255,255,0.02)', borderRadius: 8,
            border: '1px solid rgba(100,130,220,0.08)',
          }}>
            <span style={{ fontSize: 9, color: 'var(--text-dim)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Polarity
            </span>
            <span className={`polarity-badge ${polarity !== '--' ? 'is-active' : ''}`}
              style={{
                fontSize: 10, fontWeight: 700, fontFamily: 'monospace',
                color: polarity === 'pos' ? '#ff4a5a' : polarity === 'neg' ? '#3ab0ff' : 'var(--text-muted)',
              }}>
              {polarity === 'pos' ? '⊕ POSITIVE' : polarity === 'neg' ? '⊖ NEGATIVE' : '— RANDOM —'}
            </span>
            {/* Mini status dot */}
            <span style={{ marginLeft: 'auto' }}>
              <span className={`status-dot ${m.isSparking ? 'danger' : polarity !== '--' ? 'active' : 'off'}`} />
            </span>
          </div>
        </>
      )}

      {activeSection === 'controls' && (
        <>
          {/* Parameter Controls */}
          <div className="control-item" data-entrance-delay="0">
            <SliderControl
              label="Flow Rate"
              value={params.flowRate}
              min={1}
              max={15}
              step={0.5}
              displayValue={`${params.flowRate.toFixed(1)} ${UNITS.flowRate}`}
              onChange={handleChange('flowRate')}
              description="Higher = faster droplet production = stronger charging current."
              isFlashing={!!flashKeys.flowRate}
            />
          </div>

          <div className="control-item" data-entrance-delay="1">
            <SliderControl
              label="Spark Gap"
              value={params.gapDistance}
              min={1.5}
              max={12}
              step={0.5}
              displayValue={`${params.gapDistance.toFixed(1)} ${UNITS.gap}`}
              onChange={handleChange('gapDistance')}
              description={`Narrow gap = lower V_breakdown (${(params.gapDistance * 3).toFixed(0)} kV).`}
              isFlashing={!!flashKeys.gapDistance}
            />
          </div>

          <div className="control-item" data-entrance-delay="2">
            <SliderControl
              label="Coupling (k_ind)"
              value={params.inductionFactor}
              min={0.5}
              max={12}
              step={0.25}
              displayValue={`${params.inductionFactor.toFixed(2)} η`}
              onChange={handleChange('inductionFactor')}
              description="Higher = more charge per droplet, faster charge buildup."
              isFlashing={!!flashKeys.inductionFactor}
            />
          </div>

          <div className="control-item" data-entrance-delay="3">
            <SliderControl
              label="Sim Speed"
              value={params.speedMultiplier}
              min={0.25}
              max={4}
              step={0.25}
              displayValue={`${params.speedMultiplier.toFixed(2)}×`}
              onChange={handleChange('speedMultiplier')}
              description="1× = real-time, 4× = accelerated observation."
              isFlashing={!!flashKeys.speedMultiplier}
            />
          </div>

          <div className="control-item" data-entrance-delay="4">
            <SliderControl
              label="Drop Volume"
              value={params.dropVolume}
              min={4}
              max={30}
              step={1}
              displayValue={`${params.dropVolume.toFixed(0)} ${UNITS.dropVolume}`}
              onChange={handleChange('dropVolume')}
              description="Larger drops carry more charge but fewer per flow rate."
              isFlashing={!!flashKeys.dropVolume}
            />
          </div>

          <div className="control-item" data-entrance-delay="5">
            <SliderControl
              label="Capacitance"
              value={params.bucketCapacitance}
              min={3}
              max={40}
              step={0.5}
              displayValue={`${params.bucketCapacitance.toFixed(1)} ${UNITS.capacitance}`}
              onChange={handleChange('bucketCapacitance')}
              description="Higher = slower growth, bigger sparks. Lower = faster buildup."
              isFlashing={!!flashKeys.bucketCapacitance}
            />
          </div>

          <div className="control-item" data-entrance-delay="6">
            <SliderControl
              label="Air Pressure"
              value={params.pressure}
              min={5}
              max={1520}
              step={5}
              displayValue={`${params.pressure.toFixed(0)} ${UNITS.pressure}`}
              onChange={handleChange('pressure')}
              description={`Paschen's law: V_breakdown = ${(m.breakdownVoltage ?? 0).toFixed(1)} kV @ ${params.pressure.toFixed(0)} Torr.`}
              isFlashing={!!flashKeys.pressure}
            />
          </div>

          <div className="control-item" data-entrance-delay="7">
            <SliderControl
              label="Humidity"
              value={params.humidity}
              min={0}
              max={1}
              step={0.01}
              displayValue={`${(params.humidity * 100).toFixed(0)} %`}
              onChange={handleChange('humidity')}
              description="Moist air attaches electrons → lower dielectric strength."
              isFlashing={!!flashKeys.humidity}
            />
          </div>
        </>
      )}

      {activeSection === 'circuit' && (
        <>
          {/* Circuit parameter readout */}
          {meas ? (
            <div style={{ fontSize: 9, color: 'var(--text-secondary)', lineHeight: 1.8, fontFamily: 'monospace' }}>
              <div style={{ fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6, fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                🔌 Circuit Parameters
              </div>
              <ParamRow label="C_bucket" value={`${meas.capacitance.toFixed(1)} ${UNITS.capacitance}`} />
              <ParamRow label="r_drop" value={`${meas.dropRadius_um?.toFixed(0) || '—'} μm`} />
              <ParamRow label="f_drops" value={`${meas.dropRate?.toFixed(1) || '—'} Hz`} />
              <ParamRow label="pressure" value={`${meas.pressure?.toFixed(0) || '—'} ${UNITS.pressure}`} />
              <ParamRow label="humidity" value={`${((meas.humidity ?? 0) * 100).toFixed(0)} %`} />
              <ParamRow label="V_breakdown" value={`${meas.breakdownVoltage?.toFixed(1) || '—'} ${UNITS.voltage}`} color="#ff9944" />
              <ParamRow label="E_corona_onset" value={`${meas.coronaOnsetField?.toFixed(1) || '—'} kV/cm`} color="#ffcc44" />
              <ParamRow label="Q_left" value={`${meas.Q_left?.toExponential(2) || '—'} C`} color="#ff4a5a" />
              <ParamRow label="Q_right" value={`${meas.Q_right?.toExponential(2) || '—'} C`} color="#3ab0ff" />
              <ParamRow label="V_L" value={`${meas.V1?.toFixed(2) || '—'} ${UNITS.voltage}`} color="#ff4a5a" />
              <ParamRow label="V_R" value={`${meas.V2?.toFixed(2) || '—'} ${UNITS.voltage}`} color="#3ab0ff" />
            </div>
          ) : (
            <div style={{ fontSize: 9, color: 'var(--text-dim)', padding: 8, textAlign: 'center' }}>
              Waiting for simulation data...
            </div>
          )}

          <div className="glass-divider" />

          {/* Scientific info tip */}
          <div
            className="control-item"
            data-entrance-delay="6"
            style={{
              background: 'rgba(255,255,255,0.02)',
              borderRadius: 8,
              border: '1px solid rgba(100,130,220,0.06)',
              fontSize: 9,
              color: 'var(--text-dim)',
              lineHeight: 1.5,
              cursor: 'pointer',
              userSelect: 'none',
            }}
            onClick={() => setTipOpen((v) => !v)}
          >
            <div style={{ padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span><strong style={{ color: 'var(--text-muted)', fontSize: 9 }}>📐 Physics</strong></span>
              <span className={`physics-tip-chevron ${tipOpen ? '' : 'is-rotated'}`} style={{ fontSize: 8, color: 'var(--text-dim)' }}>▼</span>
            </div>
            <div
              className={`physics-tip-content ${tipOpen ? 'is-expanded' : 'is-collapsed'}`}
              style={{ maxHeight: tipOpen ? 120 : 0, padding: tipOpen ? '0 10px 10px' : '0 10px' }}
            >
              <div>Q<sub>L</sub>, Q<sub>R</sub> — bucket charge (C)</div>
              <div>V<sub>b</sub> = Q / C<sub>b</sub></div>
              <div>V<sub>ring_L</sub> = V<sub>R</sub>, V<sub>ring_R</sub> = V<sub>L</sub></div>
              <div style={{ marginTop: 3, opacity: 0.7 }}>
                q = k·4π·ε₀·r·V<sub>ring</sub> — charge/droplet<br/>
                Spark when |V<sub>L</sub>−V<sub>R</sub>| &gt; E<sub>brk</sub>·d<sub>gap</sub>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Measurement Value Display ────────────────────────────────────────────

function MeasValue({ label, value, unit, color = '#6a8aff', decimals = 1 }) {
  if (value === undefined || value === null) {
    return (
      <div style={{ padding: '4px 6px', background: 'rgba(255,255,255,0.02)', borderRadius: 6 }}>
        <div style={{ fontSize: 7, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>{label}</div>
        <div style={{ fontSize: 10, color: 'var(--text-dim)', fontFamily: '"JetBrains Mono", "Fira Code", monospace', marginTop: 1 }}>—</div>
      </div>
    );
  }
  return (
    <div style={{ padding: '4px 6px', background: 'rgba(255,255,255,0.02)', borderRadius: 6 }}>
      <div style={{ fontSize: 7, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.3px' }}>{label}</div>
      <div style={{
        fontSize: 12, fontWeight: 700, fontFamily: '"JetBrains Mono", "Fira Code", monospace',
        color, marginTop: 1, letterSpacing: '-0.2px',
      }}>
        {value.toFixed(decimals)}
        <span style={{ fontSize: 8, fontWeight: 400, color: 'var(--text-dim)', marginLeft: 1 }}>{unit}</span>
      </div>
    </div>
  );
}

// ─── Slider Control ───────────────────────────────────────────────────────

function SliderControl({ label, value, min, max, step, displayValue, onChange, description, isFlashing }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4,
      }}>
        <label style={{ fontSize: 10, fontWeight: 500, color: 'var(--text-secondary)' }}>{label}</label>
        <span
          className={isFlashing ? 'slider-value-flash' : ''}
          style={{
            fontSize: 10, color: '#6a8aff',
            fontFamily: '"JetBrains Mono", "Fira Code", monospace',
            fontWeight: 600, minWidth: 54, textAlign: 'right',
          }}>
          {displayValue}
        </span>
      </div>
      <input type="range" className="control-slider"
        min={min} max={max} step={step} value={value} onChange={onChange} />
      {description && (
        <div style={{ fontSize: 8, color: 'var(--text-dim)', marginTop: 2, lineHeight: 1.3 }}>
          {description}
        </div>
      )}
    </div>
  );
}

// ─── Parameter Row ────────────────────────────────────────────────────────

function ParamRow({ label, value, color = 'var(--text-secondary)' }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '1px 0' }}>
      <span style={{ color: 'var(--text-dim)' }}>{label}</span>
      <span style={{ color, fontWeight: 600 }}>{value}</span>
    </div>
  );
}
