import React, { useEffect, useRef, useState } from 'react';
import { MAX_VOLTAGE_KV, CHART_HISTORY_LENGTH, COLORS } from '../engine/constants.js';

const TRACES = [
  { key: 'V1', label: 'V₁', color: '#ff4a5a' },
  { key: 'V2', label: 'V₂', color: '#3ab0ff' },
  { key: 'dV', label: 'ΔV', color: '#44ddaa' },
];

const HEIGHT = 168;         // CSS px
const TIME_BASE = CHART_HISTORY_LENGTH; // samples across full width (fixed x-scale)
const TRIGGER_X = 0.82;     // where a triggered spark is pinned (fraction of width)

/**
 * Interactive oscilloscope: time-domain traces of V₁, V₂ and ΔV with a
 * spark trigger (pins the latest discharge to a stable screen position) and a
 * freeze/hold control. Rendered on a device-pixel-ratio-aware canvas.
 */
export default function OscilloscopePanel({ history, maxKV = MAX_VOLTAGE_KV }) {
  const canvasRef = useRef(null);
  const frozenRef = useRef(null);
  const [freeze, setFreeze] = useState(false);
  const [trigger, setTrigger] = useState(true);
  const [visible, setVisible] = useState({ V1: true, V2: true, dV: true });

  // Snapshot the buffer the moment HOLD is engaged.
  useEffect(() => {
    if (freeze) frozenRef.current = (history || []).slice();
    else frozenRef.current = null;
  }, [freeze]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const data = (freeze ? frozenRef.current : history) || [];
      const dpr = window.devicePixelRatio || 1;
      const cssW = canvas.clientWidth || 360;
      const cssH = HEIGHT;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const padL = 30, padR = 8, padT = 10, padB = 16;
      const plotW = cssW - padL - padR;
      const plotH = cssH - padT - padB;
      const centerY = padT + plotH / 2;

      // ── Background ─────────────────────────────────────────────────────
      ctx.fillStyle = 'rgba(4, 10, 8, 0.55)';
      ctx.fillRect(padL, padT, plotW, plotH);

      // ── Grid ───────────────────────────────────────────────────────────
      ctx.strokeStyle = COLORS.scopeGrid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const x = padL + (plotW * i) / 8;
        ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH);
      }
      for (let i = 0; i <= 4; i++) {
        const y = padT + (plotH * i) / 4;
        ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y);
      }
      ctx.stroke();

      // Zero line
      ctx.strokeStyle = 'rgba(120, 160, 140, 0.4)';
      ctx.beginPath();
      ctx.moveTo(padL, centerY); ctx.lineTo(padL + plotW, centerY);
      ctx.stroke();

      // ── Axis labels (kV) ───────────────────────────────────────────────
      ctx.fillStyle = COLORS.scopeLabel;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${maxKV}`, padL - 4, padT + 4);
      ctx.fillText('0', padL - 4, centerY);
      ctx.fillText(`-${maxKV}`, padL - 4, padT + plotH - 4);

      const yOf = (v) => centerY - (v / maxKV) * (plotH / 2);
      const clampY = (y) => Math.max(padT, Math.min(padT + plotH, y));

      // ── Trigger alignment ──────────────────────────────────────────────
      const n = data.length;
      const xStep = plotW / (TIME_BASE - 1);
      // Free-run: newest sample sits at the right edge.
      let baseShift = 0;
      let sparkScreenX = null;
      if (trigger && n > 0) {
        let lastSpark = -1;
        for (let i = n - 1; i >= 0; i--) {
          if (data[i].spark) { lastSpark = i; break; }
        }
        if (lastSpark >= 0) {
          const freeRunX = padL + plotW - (n - 1 - lastSpark) * xStep;
          baseShift = padL + plotW * TRIGGER_X - freeRunX;
          sparkScreenX = padL + plotW * TRIGGER_X;
        }
      }
      const xOf = (i) => padL + plotW - (n - 1 - i) * xStep + baseShift;

      // ── Breakdown threshold line (from newest sample) ──────────────────
      const breakdown = n > 0 ? data[n - 1].breakdown : 0;
      if (breakdown > 0) {
        const by = clampY(yOf(breakdown));
        ctx.strokeStyle = 'rgba(255, 153, 68, 0.5)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padL, by); ctx.lineTo(padL + plotW, by);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255, 153, 68, 0.8)';
        ctx.textAlign = 'left';
        ctx.fillText(`V_brk ${breakdown.toFixed(0)}`, padL + 4, by - 6);
      }

      // ── Trigger marker ─────────────────────────────────────────────────
      if (sparkScreenX !== null) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(sparkScreenX, padT); ctx.lineTo(sparkScreenX, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.beginPath();
        ctx.moveTo(sparkScreenX - 3, padT - 1);
        ctx.lineTo(sparkScreenX + 3, padT - 1);
        ctx.lineTo(sparkScreenX, padT + 5);
        ctx.closePath();
        ctx.fill();
      }

      // ── Traces ─────────────────────────────────────────────────────────
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();
      for (const t of TRACES) {
        if (!visible[t.key]) continue;
        ctx.strokeStyle = t.color;
        ctx.lineWidth = 1.5;
        ctx.shadowColor = t.color;
        ctx.shadowBlur = 4;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          const x = xOf(i);
          if (x < padL - 2 || x > padL + plotW + 2) { started = false; continue; }
          const y = clampY(yOf(data[i][t.key]));
          if (!started) { ctx.moveTo(x, y); started = true; }
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
      ctx.shadowBlur = 0;

      // ── Empty / hold state ─────────────────────────────────────────────
      if (n === 0) {
        ctx.fillStyle = 'rgba(120, 160, 140, 0.5)';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('no signal', padL + plotW / 2, centerY);
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [history, freeze, trigger, visible, maxKV]);

  const toggleTrace = (key) => setVisible((v) => ({ ...v, [key]: !v[key] }));

  return (
    <div className="glass-surface scope-panel">
      <div className="scope-header">
        <span className="scope-title">📈 Oscilloscope</span>
        <div className="scope-controls">
          {TRACES.map((t) => (
            <button key={t.key}
              onClick={() => toggleTrace(t.key)}
              className={`scope-trace-btn ${visible[t.key] ? 'is-on' : ''}`}
              style={visible[t.key] ? { color: t.color, borderColor: t.color } : undefined}
              title={`Toggle ${t.label} trace`}>
              {t.label}
            </button>
          ))}
          <button
            onClick={() => setTrigger((v) => !v)}
            className={`scope-toggle ${trigger ? 'is-on' : ''}`}
            title="Pin the latest spark to a stable position">
            TRIG
          </button>
          <button
            onClick={() => setFreeze((v) => !v)}
            className={`scope-toggle ${freeze ? 'is-hold' : ''}`}
            title={freeze ? 'Resume live trace' : 'Freeze the trace'}>
            {freeze ? '❚❚ HOLD' : '▶ RUN'}
          </button>
        </div>
      </div>
      <canvas ref={canvasRef} className="scope-canvas" style={{ width: '100%', height: HEIGHT }} />
    </div>
  );
}
