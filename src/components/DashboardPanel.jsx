import React, { useState } from 'react';
import { MAX_VOLTAGE_KV } from '../engine/constants.js';

// ─── SVG Mini Gauge ─────────────────────────────────────────────────────────

function MiniGauge({ value, max, color, label, unit, size = 52 }) {
  const norm = Math.min(1, Math.max(0, value / max));
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - norm);

  return (
    <div className="mini-gauge" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          className="mini-gauge-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <circle
          className="mini-gauge-fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="mini-gauge-label">
        <span className="mini-gauge-value" style={{ color, fontSize: size > 48 ? 10 : 8 }}>
          {value.toFixed(unit === 'kV' ? 1 : unit === 'mJ' ? 2 : 0)}
        </span>
        <span className="mini-gauge-unit">{unit}</span>
      </div>
    </div>
  );
}

// ─── Sparkline (inline mini chart) ───────────────────────────────────────────

function SparklineChart({ data, color, height = 32, maxVal }) {
  if (!data || data.length < 2) return null;

  const width = 120;
  const points = data.slice(-60);
  const max = maxVal || Math.max(...points, 0.001);
  const min = Math.min(...points, 0);
  const range = max - min || 0.001;
  const pad = 2;

  const pathD = points.map((v, i) => {
    const x = pad + (i / Math.max(points.length - 1, 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  // Glow filter
  const glowId = `spark-glow-${Math.random().toString(36).slice(2, 8)}`;

  return (
    <svg className="sparkline-chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
      style={{ width: '100%', height }}>
      <defs>
        <filter id={glowId}>
          <feGaussianBlur stdDeviation="1.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {/* Area fill */}
      <defs>
        <linearGradient id={`area-${glowId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.2" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={`${pathD} L${width - pad},${height} L${pad},${height} Z`}
        fill={`url(#area-${glowId})`} />
      <path d={pathD} fill="none" stroke={color} strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" filter={`url(#${glowId})`} />
    </svg>
  );
}

// ─── Energy History Bar Chart ───────────────────────────────────────────────

function EnergyHistoryChart({ history, height = 40 }) {
  if (!history || history.length === 0) return null;

  const width = 120;
  const bars = history.slice(-40);
  const maxVal = Math.max(...bars, 0.001);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
      style={{ width: '100%', height }}>
      {bars.map((v, i) => {
        const barH = (v / maxVal) * (height - 4);
        const barW = Math.max(1, (width - bars.length) / bars.length);
        const x = i * (barW + 1) + 1;
        const y = height - 2 - barH;
        const opacity = 0.3 + 0.7 * (v / maxVal);
        return (
          <rect key={i} x={x} y={y} width={barW} height={barH}
            fill="#ff9944" opacity={opacity} rx="1" ry="1" />
        );
      })}
    </svg>
  );
}

// ─── Main Dashboard Panel ───────────────────────────────────────────────────

export default function DashboardPanel({ measurements, history, energyHistory, sparkActive }) {
  const [activeTab, setActiveTab] = useState('gauges');
  const m = measurements || {};

  const ch1Color = '#ff4a5a';
  const ch2Color = '#3ab0ff';

  return (
    <div className="glass-surface data-panel-card">
      {/* Panel header */}
      <div className="data-panel-header">
        <span className="data-panel-title">📊 Laboratory Monitor</span>
        <span className="data-panel-badge">
          {sparkActive ? 'DISCHARGE' : 'CHARGING'}
        </span>
      </div>

      {/* Tab navigation */}
      <div style={{
        display: 'flex', gap: 4, marginBottom: 12,
        padding: 2, borderRadius: 8,
        background: 'rgba(255,255,255,0.03)',
      }}>
        {['gauges', 'charts', 'history'].map((tab) => (
          <button key={tab}
            onClick={() => setActiveTab(tab)}
            style={{
              flex: 1, padding: '4px 8px', borderRadius: 6,
              border: 'none', cursor: 'pointer',
              fontSize: 9, fontWeight: 600,
              textTransform: 'uppercase', letterSpacing: '0.5px',
              fontFamily: '"JetBrains Mono", "Fira Code", monospace',
              background: activeTab === tab
                ? 'rgba(74, 122, 255, 0.15)'
                : 'transparent',
              color: activeTab === tab ? '#4a7aff' : 'var(--text-dim)',
              transition: 'background-color 150ms var(--ease-out), color 150ms var(--ease-out)',
            }}>
            {tab === 'gauges' ? 'Gauges' : tab === 'charts' ? 'Charts' : 'History'}
          </button>
        ))}
      </div>

      {activeTab === 'gauges' && (
        <div style={{ display: 'flex', justifyContent: 'space-around', gap: 8, marginBottom: 12 }}>
          <MiniGauge
            value={Math.abs(m.V1 || 0)}
            max={MAX_VOLTAGE_KV}
            color={ch1Color}
            label="V₁"
            unit="kV"
          />
          <MiniGauge
            value={Math.abs(m.V2 || 0)}
            max={MAX_VOLTAGE_KV}
            color={ch2Color}
            label="V₂"
            unit="kV"
          />
          <MiniGauge
            value={m.fieldStrength || 0}
            max={30}
            color="#ffcc44"
            label="Field"
            unit="kV/cm"
          />
          <MiniGauge
            value={m.sparkEnergy || 0}
            max={0.5}
            color="#44ddaa"
            label="Spark"
            unit="mJ"
          />
        </div>
      )}

      {activeTab === 'charts' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="live-metric">
            <span className="live-metric-label" style={{ color: ch1Color }}>CH1 V₁</span>
            <div style={{ flex: 1, margin: '0 8px' }}>
              <SparklineChart
                data={(history || []).map((h) => Math.abs(h.V1))}
                color={ch1Color}
                maxVal={MAX_VOLTAGE_KV}
              />
            </div>
            <span className="live-metric-value" style={{ color: ch1Color, fontSize: 11 }}>
              {(m.V1 || 0).toFixed(1)} <span style={{ color: 'var(--text-dim)', fontSize: 8 }}>kV</span>
            </span>
          </div>
          <div className="live-metric">
            <span className="live-metric-label" style={{ color: ch2Color }}>CH2 V₂</span>
            <div style={{ flex: 1, margin: '0 8px' }}>
              <SparklineChart
                data={(history || []).map((h) => Math.abs(h.V2))}
                color={ch2Color}
                maxVal={MAX_VOLTAGE_KV}
              />
            </div>
            <span className="live-metric-value" style={{ color: ch2Color, fontSize: 11 }}>
              {(m.V2 || 0).toFixed(1)} <span style={{ color: 'var(--text-dim)', fontSize: 8 }}>kV</span>
            </span>
          </div>
        </div>
      )}

      {activeTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div>
            <div style={{
              fontSize: 9, color: 'var(--text-dim)', marginBottom: 4,
              fontFamily: '"JetBrains Mono", "Fira Code", monospace',
            }}>
              Energy Dissipation History
            </div>
            <EnergyHistoryChart history={energyHistory || []} height={36} />
          </div>
          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr',
            gap: 4, marginTop: 4,
          }}>
            <div className="live-metric" style={{ padding: '4px 8px' }}>
              <span className="live-metric-label">Peak V</span>
              <span className="live-metric-value" style={{ color: '#ff4a5a', fontSize: 10 }}>
                {(m.peakVoltage || 0).toFixed(1)} kV
              </span>
            </div>
            <div className="live-metric" style={{ padding: '4px 8px' }}>
              <span className="live-metric-label">Tot. Energy</span>
              <span className="live-metric-value" style={{ color: '#44ddaa', fontSize: 10 }}>
                {(m.totalEnergy || 0).toFixed(2)} mJ
              </span>
            </div>
            <div className="live-metric" style={{ padding: '4px 8px' }}>
              <span className="live-metric-label">Drop Rate</span>
              <span className="live-metric-value" style={{ color: '#3ab0ff', fontSize: 10 }}>
                {(m.dropRate || 0).toFixed(1)} Hz
              </span>
            </div>
            <div className="live-metric" style={{ padding: '4px 8px' }}>
              <span className="live-metric-label">Capacitance</span>
              <span className="live-metric-value" style={{ color: '#a0a8d0', fontSize: 10 }}>
                {(m.capacitance || 0).toFixed(1)} pF
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Bottom status line */}
      <div style={{
        marginTop: 10, paddingTop: 8,
        borderTop: '1px solid var(--glass-divider)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        fontSize: 9, color: 'var(--text-dim)',
        fontFamily: '"JetBrains Mono", "Fira Code", monospace',
      }}>
        <span>
          Cycle <strong style={{ color: 'var(--text-secondary)' }}>{m.cycleCount || 0}</strong>
        </span>
        <span>
          ΔV <strong style={{ color: m.deltaV > m.breakdownVoltage ? '#ff4455' : 'var(--text-secondary)' }}>
            {(m.deltaV || 0).toFixed(2)} kV
          </strong>
        </span>
        <span>
          Q_L <strong style={{ color: '#ff4a5a' }}>
            {(m.Q_left || 0) > 0.001 ? (m.Q_left || 0).toExponential(1) : '—'}
          </strong>
        </span>
        <span>
          Q_R <strong style={{ color: '#3ab0ff' }}>
            {(m.Q_right || 0) > 0.001 ? (m.Q_right || 0).toExponential(1) : '—'}
          </strong>
        </span>
      </div>
    </div>
  );
}
