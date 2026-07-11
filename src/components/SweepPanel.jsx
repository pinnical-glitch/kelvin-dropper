import React, { useEffect, useRef, useState } from 'react';
import { sweepParameter, SWEEP_PARAMS, SWEEP_METRICS } from '../engine/sweep.js';

const W = 360, H = 150;
const PAD = { l: 36, r: 10, t: 12, b: 22 };
const PLOT_W = W - PAD.l - PAD.r;
const PLOT_H = H - PAD.t - PAD.b;

/**
 * Parameter sweep explorer: varies one parameter across its range and plots a
 * chosen output metric, so the underlying physics (e.g. the Paschen curve or
 * the quadratic power–gap scaling) becomes a visible curve. The current live
 * setting is marked so you can see where you sit on the curve.
 */
export default function SweepPanel({ params }) {
  const [param, setParam] = useState('gapDistance');
  const [metric, setMetric] = useState('power');
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [runToken, setRunToken] = useState(0);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  useEffect(() => {
    setRunning(true);
    const id = setTimeout(() => {
      const res = sweepParameter({ param, metric, baseParams: paramsRef.current });
      setResult(res);
      setRunning(false);
    }, 20);
    return () => clearTimeout(id);
  }, [param, metric, runToken]);

  const meta = SWEEP_PARAMS[param];
  const metricDef = SWEEP_METRICS[metric];

  // ── Build the SVG geometry ───────────────────────────────────────────────
  let pathD = '';
  let areaD = '';
  let bestPt = null;
  let currentX = null;
  if (result && result.points.length) {
    const yTop = result.yMax > 0 ? result.yMax * 1.1 : 1;
    const xOf = (x) => PAD.l + ((x - meta.min) / (meta.max - meta.min)) * PLOT_W;
    const yOf = (y) => PAD.t + PLOT_H - (y / yTop) * PLOT_H;

    let started = false;
    for (const p of result.points) {
      if (p.y === null) { started = false; continue; }
      const px = xOf(p.x), py = yOf(p.y);
      pathD += `${started ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)} `;
      started = true;
    }
    // Area fill (only if a continuous path exists).
    const finite = result.points.filter((p) => p.y !== null);
    if (finite.length > 1) {
      areaD = `M${xOf(finite[0].x).toFixed(1)},${(PAD.t + PLOT_H).toFixed(1)} `
        + finite.map((p) => `L${xOf(p.x).toFixed(1)},${yOf(p.y).toFixed(1)}`).join(' ')
        + ` L${xOf(finite[finite.length - 1].x).toFixed(1)},${(PAD.t + PLOT_H).toFixed(1)} Z`;
    }
    if (result.best) bestPt = { x: xOf(result.best.x), y: yOf(result.best.y), ...result.best };

    const cv = params[param];
    if (cv >= meta.min && cv <= meta.max) currentX = xOf(cv);
  }

  const color = metricDef.optimum === 'min' ? '#ff9944' : '#44ddaa';
  const optLabel = metricDef.optimum === 'min' ? 'min' : 'max';

  return (
    <div className="glass-surface sweep-panel">
      <div className="sweep-header">
        <span className="sweep-title">🧪 Parameter Sweep</span>
        <button className="sweep-refresh" onClick={() => setRunToken((t) => t + 1)}
          title="Re-run at current settings" disabled={running}>
          {running ? '◌' : '↻'}
        </button>
      </div>

      <div className="sweep-selectors">
        <label className="sweep-field">
          <span>Vary</span>
          <select value={param} onChange={(e) => setParam(e.target.value)} className="sweep-select">
            {Object.entries(SWEEP_PARAMS).map(([k, m]) => (
              <option key={k} value={k}>{m.label}</option>
            ))}
          </select>
        </label>
        <label className="sweep-field">
          <span>Measure</span>
          <select value={metric} onChange={(e) => setMetric(e.target.value)} className="sweep-select">
            {Object.entries(SWEEP_METRICS).map(([k, m]) => (
              <option key={k} value={k}>{m.label}</option>
            ))}
          </select>
        </label>
      </div>

      <svg className="sweep-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none"
        style={{ width: '100%', height: H }}>
        {/* Grid */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = PAD.t + PLOT_H * f;
          return <line key={`h${f}`} x1={PAD.l} y1={y} x2={W - PAD.r} y2={y}
            stroke="rgba(80,110,200,0.12)" strokeWidth="1" />;
        })}

        {/* Area + line */}
        {areaD && <path d={areaD} fill={color} opacity="0.12" />}
        {pathD && <path d={pathD} fill="none" stroke={color} strokeWidth="1.75"
          strokeLinejoin="round" strokeLinecap="round" />}

        {/* Current live setting marker */}
        {currentX !== null && (
          <>
            <line x1={currentX} y1={PAD.t} x2={currentX} y2={PAD.t + PLOT_H}
              stroke="rgba(200,210,240,0.35)" strokeWidth="1" strokeDasharray="3,3" />
            <text x={currentX} y={PAD.t - 2} fill="rgba(200,210,240,0.6)"
              fontSize="8" textAnchor="middle" fontFamily="monospace">now</text>
          </>
        )}

        {/* Best (optimum) point */}
        {bestPt && (
          <>
            <circle className="sweep-best-pt" cx={bestPt.x} cy={bestPt.y} r="3.5" fill={color} stroke="#0a0a16" strokeWidth="1" />
            <text x={Math.min(Math.max(bestPt.x, PAD.l + 18), W - PAD.r - 18)}
              y={Math.max(bestPt.y - 7, PAD.t + 8)}
              fill={color} fontSize="8.5" textAnchor="middle" fontFamily="monospace">
              {optLabel} {bestPt.y.toFixed(bestPt.y < 10 ? 2 : 0)} @ {bestPt.x.toFixed(bestPt.x < 10 ? 1 : 0)}
            </text>
          </>
        )}

        {/* Y axis labels */}
        <text x={PAD.l - 4} y={PAD.t + 4} fill="var(--text-dim)" fontSize="8"
          textAnchor="end" fontFamily="monospace">
          {result ? (result.yMax > 0 ? (result.yMax * 1.1).toFixed(result.yMax < 10 ? 1 : 0) : '1') : ''}
        </text>
        <text x={PAD.l - 4} y={PAD.t + PLOT_H} fill="var(--text-dim)" fontSize="8"
          textAnchor="end" fontFamily="monospace">0</text>

        {/* X axis labels */}
        <text x={PAD.l} y={H - 6} fill="var(--text-dim)" fontSize="8"
          textAnchor="start" fontFamily="monospace">{meta.min}</text>
        <text x={W - PAD.r} y={H - 6} fill="var(--text-dim)" fontSize="8"
          textAnchor="end" fontFamily="monospace">{meta.max}</text>
        <text x={PAD.l + PLOT_W / 2} y={H - 6} fill="var(--text-secondary)" fontSize="8.5"
          textAnchor="middle" fontFamily="monospace">{meta.label} ({meta.unit})</text>
      </svg>

      <div className="sweep-caption">
        {metricDef.label} <span style={{ color: 'var(--text-dim)' }}>({metricDef.unit})</span>
        {' '}vs {meta.label}
      </div>
    </div>
  );
}
