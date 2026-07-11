import React, { useState, useCallback, useEffect, useRef } from 'react';
import SimulationCanvas from './components/SimulationCanvas.jsx';
import ControlPanel from './components/ControlPanel.jsx';
import DashboardPanel from './components/DashboardPanel.jsx';
import OscilloscopePanel from './components/OscilloscopePanel.jsx';
import SweepPanel from './components/SweepPanel.jsx';
import EngineeringReadout from './components/EngineeringReadout.jsx';
import {
  DEFAULT_FLOW_RATE,
  DEFAULT_DROP_VOLUME,
  DEFAULT_GAP_DISTANCE,
  DEFAULT_BUCKET_CAPACITANCE,
  DEFAULT_PRESSURE,
  DEFAULT_HUMIDITY,
  K_INDUCTION_DEFAULT,
  MAX_VOLTAGE_KV,
} from './engine/constants.js';
import { optimizeParams, OPTIMIZE_MODES } from './engine/optimize.js';

const PARAM_KEYS = [
  'flowRate', 'dropVolume', 'gapDistance', 'bucketCapacitance',
  'inductionFactor', 'pressure', 'humidity', 'speedMultiplier', 'paused',
];

const DEFAULT_PARAMS = {
  flowRate: DEFAULT_FLOW_RATE,
  dropVolume: DEFAULT_DROP_VOLUME,
  gapDistance: DEFAULT_GAP_DISTANCE,
  bucketCapacitance: DEFAULT_BUCKET_CAPACITANCE,
  inductionFactor: K_INDUCTION_DEFAULT,
  pressure: DEFAULT_PRESSURE,
  humidity: DEFAULT_HUMIDITY,
  speedMultiplier: 1,
  paused: false,
};

function encodeParams(p) {
  const sp = new URLSearchParams();
  for (const k of PARAM_KEYS) {
    sp.set(k, k === 'paused' ? (p.paused ? '1' : '0') : String(p[k]));
  }
  return sp.toString();
}

function decodeParams(search) {
  const sp = new URLSearchParams(search);
  const out = {};
  for (const k of PARAM_KEYS) {
    if (!sp.has(k)) continue;
    if (k === 'paused') out.paused = sp.get(k) === '1';
    else {
      const v = parseFloat(sp.get(k));
      if (Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

function loadParams() {
  const base = { ...DEFAULT_PARAMS };
  try {
    const stored = localStorage.getItem('kelvin-params');
    if (stored) Object.assign(base, JSON.parse(stored));
  } catch {}
  try {
    if (window.location.search) {
      const q = decodeParams(window.location.search);
      if (Object.keys(q).length) Object.assign(base, q);
    }
  } catch {}
  return base;
}

export default function App() {
  const [params, setParams] = useState(loadParams);
  const [resetSignal, setResetSignal] = useState(0);
  const [isResetting, setIsResetting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('kelvin-theme') || 'dark'; } catch { return 'dark'; }
  });
  const [totalCharge, setTotalCharge] = useState(0);
  const [latestMeas, setLatestMeas] = useState(null);
  const [logExpanded, setLogExpanded] = useState(false);
  const [logCount, setLogCount] = useState(0);
  const dataLogRef = useRef([]);
  const [chartHistory, setChartHistory] = useState([]);
  const [energyHistory, setEnergyHistory] = useState([]);
  const [sparkActive, setSparkActive] = useState(false);
  const [sparkFlash, setSparkFlash] = useState(0);
  const prevSparkRef = useRef(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutsRef = useRef(null);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeResult, setOptimizeResult] = useState(null);
  const [optimizeMode, setOptimizeMode] = useState('efficiency');
  const [optimizeMenuOpen, setOptimizeMenuOpen] = useState(false);
  const optimizeMenuRef = useRef(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try { return !localStorage.getItem('kelvin-onboarded'); } catch { return false; }
  });
  const [onboardStep, setOnboardStep] = useState(0);

  const handleReset = useCallback(() => {
    setResetSignal((s) => s + 1);
    setIsResetting(true);
    setTotalCharge(0);
    setTimeout(() => setIsResetting(false), 400);
  }, []);

  const handleParamChange = useCallback((newParams) => {
    setParams(newParams);
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => !prev);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('kelvin-theme', next); } catch {}
      return next;
    });
  }, []);

  const dismissOnboarding = useCallback(() => {
    try { localStorage.setItem('kelvin-onboarded', '1'); } catch {}
    setShowOnboarding(false);
  }, []);

  const handleSavePNG = useCallback(() => {
    const canvas = document.querySelector('.canvas-wrapper canvas');
    if (!canvas) return;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `kelvin-dropper-${Date.now()}.png`;
      a.click();
    } catch {}
    setExportMenuOpen(false);
  }, []);

  const handleCopyShareLink = useCallback(() => {
    const url = `${window.location.origin}${window.location.pathname}?${encodeParams(params)}`;
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url)
          .then(() => {
            setShareCopied(true);
            setTimeout(() => setShareCopied(false), 1500);
          })
          .catch(() => {});
      }
    } catch {}
    setExportMenuOpen(false);
  }, [params]);

  useEffect(() => {
    document.body.classList.toggle('theme-light', theme === 'light');
  }, [theme]);

  // Persist tuned parameters so the setup survives a reload
  useEffect(() => {
    try { localStorage.setItem('kelvin-params', JSON.stringify(params)); } catch {}
  }, [params]);

  const handleOptimize = useCallback((mode) => {
    if (optimizing) return;
    const useMode = mode || optimizeMode;
    setOptimizing(true);
    setOptimizeMenuOpen(false);
    // Defer so the "optimizing" state paints before the (synchronous) search runs.
    setTimeout(() => {
      const best = optimizeParams({ mode: useMode });
      setParams((prev) => ({ ...prev, ...best.params, paused: false }));
      setOptimizeResult({
        mode: best.mode,
        power: best.power,
        cost: best.cost,
        score: best.score,
        peakVoltage: best.metrics.peakVoltage,
        sparkRate: best.metrics.sparkRate,
      });
      setOptimizing(false);
      handleReset();
    }, 30);
  }, [optimizing, optimizeMode, handleReset]);

  useEffect(() => {
    if (!optimizeMenuOpen) return;
    const handleDown = (e) => {
      if (optimizeMenuRef.current && !optimizeMenuRef.current.contains(e.target)) {
        setOptimizeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDown);
    return () => document.removeEventListener('mousedown', handleDown);
  }, [optimizeMenuOpen]);

  useEffect(() => {
    if (!optimizeResult) return;
    const id = setTimeout(() => setOptimizeResult(null), 6000);
    return () => clearTimeout(id);
  }, [optimizeResult]);

  // Keyboard shortcuts
  const togglePause = useCallback(() => {
    setParams((prev) => ({ ...prev, paused: !prev.paused }));
  }, []);

  const adjustParam = useCallback((key, delta) => {
    setParams((prev) => {
      const ranges = {
        flowRate: { min: 1, max: 15, step: 0.5 },
        gapDistance: { min: 1.5, max: 12, step: 0.5 },
        inductionFactor: { min: 0.5, max: 12, step: 0.25 },
        speedMultiplier: { min: 0.25, max: 4, step: 0.25 },
        dropVolume: { min: 4, max: 30, step: 1 },
        bucketCapacitance: { min: 3, max: 40, step: 0.5 },
        pressure: { min: 5, max: 1520, step: 5 },
        humidity: { min: 0, max: 1, step: 0.01 },
      };
      const r = ranges[key];
      if (!r) return prev;
      const raw = prev[key] + delta;
      const clamped = Math.max(r.min, Math.min(r.max, raw));
      const snapped = Math.round(clamped / r.step) * r.step;
      return { ...prev, [key]: parseFloat(snapped.toFixed(4)) };
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          togglePause();
          break;
        case 'KeyR':
          e.preventDefault();
          handleReset();
          break;
        case 'ArrowUp':
          e.preventDefault();
          adjustParam('flowRate', 0.5);
          break;
        case 'ArrowDown':
          e.preventDefault();
          adjustParam('flowRate', -0.5);
          break;
        case 'ArrowRight':
          e.preventDefault();
          adjustParam('gapDistance', 0.5);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          adjustParam('gapDistance', -0.5);
          break;
        case 'KeyI':
          e.preventDefault();
          adjustParam('inductionFactor', 0.25);
          break;
        case 'KeyK':
          e.preventDefault();
          adjustParam('inductionFactor', -0.25);
          break;
        case 'BracketRight':
          e.preventDefault();
          adjustParam('speedMultiplier', 0.25);
          break;
        case 'BracketLeft':
          e.preventDefault();
          adjustParam('speedMultiplier', -0.25);
          break;
        case 'Digit1':
          e.preventDefault();
          adjustParam('dropVolume', 1);
          break;
        case 'Digit2':
          e.preventDefault();
          adjustParam('dropVolume', -1);
          break;
        case 'Digit3':
          e.preventDefault();
          adjustParam('bucketCapacitance', 0.5);
          break;
        case 'Digit4':
          e.preventDefault();
          adjustParam('bucketCapacitance', -0.5);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePause, handleReset, adjustParam]);

  // Close the shortcuts popover on outside click
  useEffect(() => {
    if (!shortcutsOpen) return;
    const handleDown = (e) => {
      if (shortcutsRef.current && !shortcutsRef.current.contains(e.target)) {
        setShortcutsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDown);
    return () => document.removeEventListener('mousedown', handleDown);
  }, [shortcutsOpen]);

  // Close the export popover on outside click
  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleDown = (e) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDown);
    return () => document.removeEventListener('mousedown', handleDown);
  }, [exportMenuOpen]);

  // Listen for voltage updates
  useEffect(() => {
    const handler = (e) => setTotalCharge(e.detail);
    window.addEventListener('kelvin-voltage', handler);
    return () => window.removeEventListener('kelvin-voltage', handler);
  }, []);

  // Listen for measurements
  useEffect(() => {
    const handler = (e) => {
      const m = e.detail;
      setLatestMeas(m);

      // Log data point with timestamp
      const log = dataLogRef.current;
      const entry = {
        t: performance.now(),
        V1: m.V1,
        V2: m.V2,
        deltaV: m.deltaV,
        peakVoltage: m.peakVoltage,
        fieldStrength: m.fieldStrength,
        sparkEnergy: m.sparkEnergy,
        totalEnergy: m.totalEnergy,
        sparkRate: m.sparkRate,
        cycleCount: m.cycleCount,
        dropRate: m.dropRate,
        gapDistance: m.gapDistance,
        flowRate: m.flowRate,
        capacitance: m.capacitance,
        Q_left: m.Q_left,
        Q_right: m.Q_right,
        isSparking: m.isSparking,
        breakdownVoltage: m.breakdownVoltage,
      };
      log.push(entry);
      // Cap at 10,000 entries to avoid memory issues
      if (log.length > 10000) {
        log.splice(0, log.length - 10000);
      }
      setLogCount(log.length);
      setSparkActive(m.isSparking);
      if (m.isSparking && !prevSparkRef.current) {
        setSparkFlash((k) => k + 1);
      }
      prevSparkRef.current = m.isSparking;

      // Update chart history (sampled)
      setChartHistory((prev) => {
        const next = [...prev, {
          V1: m.V1,
          V2: m.V2,
          dV: m.deltaV,
          spark: m.isSparking,
          breakdown: m.breakdownVoltage,
        }];
        if (next.length > 200) next.splice(0, next.length - 200);
        return next;
      });

      // Update energy history on spark
      if (m.isSparking && m.sparkEnergy > 0) {
        setEnergyHistory((prev) => {
          const next = [...prev, m.sparkEnergy];
          if (next.length > 100) next.splice(0, next.length - 100);
          return next;
        });
      }
    };
    window.addEventListener('kelvin-measurements', handler);
    return () => window.removeEventListener('kelvin-measurements', handler);
  }, []);

  // Cursor glow
  useEffect(() => {
    const glowEl = document.querySelector('.cursor-glow');
    if (!glowEl) return;
    const voltageEl = document.querySelector('.cursor-glow-voltage');

    const handleMove = (e) => {
      document.documentElement.style.setProperty('--cursor-x', `${e.clientX}px`);
      document.documentElement.style.setProperty('--cursor-y', `${e.clientY}px`);
      if (!glowEl.classList.contains('is-active')) glowEl.classList.add('is-active');
      if (voltageEl && !voltageEl.classList.contains('is-active')) voltageEl.classList.add('is-active');
    };

    const handleLeave = () => {
      glowEl.classList.remove('is-active');
      if (voltageEl) voltageEl.classList.remove('is-active');
    };

    const mq = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    if (!mq || mq.matches) {
      document.addEventListener('mousemove', handleMove, { passive: true });
      document.addEventListener('mouseleave', handleLeave);
    }
    return () => {
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, []);

  const glowClass = totalCharge > 0.7 ? 'canvas-glow-high'
    : totalCharge > 0.35 ? 'canvas-glow-med' : 'canvas-glow-low';

  useEffect(() => {
    const glowAlpha = totalCharge > 0.7 ? 0.08 : totalCharge > 0.35 ? 0.06 : 0.05;
    const chargeColor = totalCharge > 0.7
      ? 'rgba(255, 80, 40, ' + glowAlpha + ')'
      : totalCharge > 0.35
        ? 'rgba(255, 160, 40, ' + glowAlpha + ')'
        : 'rgba(100, 140, 255, ' + glowAlpha + ')';
    document.documentElement.style.setProperty('--charge-color', chargeColor);

    // Border glow — more vivid neon color for the canvas frame
    const borderColor = totalCharge > 0.7
      ? 'rgba(255, 60, 40, 0.45)'
      : totalCharge > 0.35
        ? 'rgba(255, 180, 60, 0.4)'
        : 'rgba(80, 120, 255, 0.3)';
    document.documentElement.style.setProperty('--canvas-border-color', borderColor);

    // Neon glow intensity (for box-shadow)
    const glowSize = totalCharge > 0.7 ? '24px' : totalCharge > 0.35 ? '16px' : '8px';
    const glowColor = totalCharge > 0.7
      ? 'rgba(255, 60, 40, 0.15)'
      : totalCharge > 0.35
        ? 'rgba(255, 180, 60, 0.12)'
        : 'rgba(80, 120, 255, 0.1)';
    document.documentElement.style.setProperty('--canvas-neon-glow', `${glowSize} ${glowColor}`);
  }, [totalCharge]);

  const pauseClass = params.paused ? 'canvas-paused' : 'canvas-running';

  const m = latestMeas || {};

  return (
    <>
      {/* Aurora background layers */}
      <div className="aurora-bg">
        <div className="aurora-layer" />
        <div className="aurora-layer" />
        <div className="aurora-layer" />
      </div>

      {/* Floating bg particles */}
      <BgParticles />

      <div className="cursor-glow" />
      <div className="cursor-glow-voltage" />

      <div className={`dashboard-wrapper ${theme === 'light' ? 'theme-light' : ''}`}>

        {/* ── First-run onboarding ─────────────────────────────────── */}
        {showOnboarding && (
          <div className="onboarding-overlay" role="dialog" aria-modal="true" aria-label="Getting started">
            <div className="onboarding-card glass-surface">
              {onboardStep === 0 ? (
                <div className="onboarding-creator">
                  <div className="onboarding-creator-label">Creator</div>
                  <div className="onboarding-creator-name">Andrew Fady</div>
                  <button onClick={() => setOnboardStep(1)} className="btn btn-onboard-ok">
                    Next
                  </button>
                  <button onClick={dismissOnboarding} className="onboarding-skip">
                    Skip
                  </button>
                </div>
              ) : (
                <>
                  <div className="onboarding-title">Welcome to the Kelvin Dropper</div>
                  <p className="onboarding-lead">
                    A live simulation of Kelvin's 1867 water-drop electrostatic generator.
                    Tune the apparatus and watch charge build until a spark jumps the gap.
                  </p>
                  <ul className="onboarding-list">
                    <li><strong>Sliders (right)</strong> — adjust flow, gap, capacitance &amp; more. Changes apply live.</li>
                    <li><strong>Potential bar</strong> — climbs as induction feedback charges the buckets.</li>
                    <li><strong>Spark</strong> — once voltage beats air's breakdown, a discharge fires between the spheres.</li>
                    <li><strong>OPTIMIZE</strong> auto-tunes for max power or efficiency; <strong>PAUSE</strong> / <strong>RESET</strong> steer the run.</li>
                    <li>Press <kbd>⌨</kbd> any time for the full keyboard shortcut list.</li>
                  </ul>
                  <button onClick={dismissOnboarding} className="btn btn-onboard-ok">
                    Start exploring
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Top Navigation Bar ────────────────────────────────────── */}
        <nav className="top-nav header-nav">
          <div className="nav-brand">
            <div className="nav-logo">⚡</div>
            <div>
              <div className="nav-title">Kelvin Dropper</div>
              <div className="nav-subtitle">Andrew Fady</div>
            </div>
          </div>

          <NavMetrics
            V1={m.V1}
            V2={m.V2}
            deltaV={m.deltaV}
            sparkRate={m.sparkRate}
            cycleCount={m.cycleCount}
            sparkActive={sparkActive}
            paused={params.paused}
          />

          <div className="nav-actions">
            <div ref={optimizeMenuRef} style={{ position: 'relative' }}>
              <div className="optimize-split">
                <button onClick={() => handleOptimize()} disabled={optimizing}
                  className={`btn btn-optimize ${optimizing ? 'is-optimizing' : ''}`}
                  title={`Auto-tune parameters — objective: ${OPTIMIZE_MODES[optimizeMode].label}`}>
                  {optimizing ? '◌ TUNING…' : '✦ OPTIMIZE'}
                </button>
                <button onClick={() => setOptimizeMenuOpen((v) => !v)} disabled={optimizing}
                  className="btn btn-optimize btn-optimize-caret"
                  title="Choose optimization objective" aria-expanded={optimizeMenuOpen}>
                  ▾
                </button>
              </div>
              {optimizeMenuOpen && (
                <div className="optimize-menu glass-surface">
                  <div className="optimize-result-title">✦ Optimize for…</div>
                  {Object.entries(OPTIMIZE_MODES).map(([key, mode]) => (
                    <button key={key}
                      onClick={() => { setOptimizeMode(key); handleOptimize(key); }}
                      className={`optimize-menu-item ${key === optimizeMode ? 'is-active' : ''}`}>
                      <span className="optimize-menu-label">{mode.label}</span>
                      <span className="optimize-menu-desc">{mode.description}</span>
                    </button>
                  ))}
                </div>
              )}
              {optimizeResult && !optimizeMenuOpen && (
                <div className="optimize-result glass-surface">
                  <div className="optimize-result-title">
                    ✦ {OPTIMIZE_MODES[optimizeResult.mode]?.label || 'Optimized'}
                  </div>
                  <div className="optimize-result-row">
                    <span>Power output</span>
                    <strong style={{ color: 'var(--accent-green)' }}>
                      {optimizeResult.power.toFixed(2)} mW
                    </strong>
                  </div>
                  <div className="optimize-result-row">
                    <span>Peak voltage</span>
                    <strong style={{ color: 'var(--accent-red)' }}>
                      {optimizeResult.peakVoltage.toFixed(1)} kV
                    </strong>
                  </div>
                  <div className="optimize-result-row">
                    <span>Spark rate</span>
                    <strong style={{ color: 'var(--accent-cyan)' }}>
                      {optimizeResult.sparkRate.toFixed(2)} Hz
                    </strong>
                  </div>
                  <div className="optimize-result-row">
                    <span>Efficiency (output/cost)</span>
                    <strong style={{ color: 'var(--accent-blue)' }}>
                      {optimizeResult.score.toFixed(2)}
                    </strong>
                  </div>
                </div>
              )}
            </div>
            <div ref={exportMenuRef} style={{ position: 'relative' }}>
              <button onClick={() => setExportMenuOpen((v) => !v)} className="btn btn-export"
                title="Export a snapshot or copy a shareable link"
                aria-expanded={exportMenuOpen}>
                ⇪ EXPORT
              </button>
              {exportMenuOpen && (
                <div className="export-menu glass-surface">
                  <button onClick={handleSavePNG} className="export-menu-item">
                    Save PNG snapshot
                  </button>
                  <button onClick={handleCopyShareLink} className="export-menu-item">
                    {shareCopied ? 'Link copied!' : 'Copy share link'}
                  </button>
                </div>
              )}
            </div>
            <button onClick={() => { setOnboardStep(0); setShowOnboarding(true); }} className="btn-icon"
              title="How to use the simulator" aria-label="Show help">
              ?
            </button>
            <button onClick={handleToggleTheme} className="btn-icon"
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
            <button onClick={handleToggleSound} className="btn-icon"
              title={soundEnabled ? 'Mute' : 'Unmute'}>
              {soundEnabled ? '🔊' : '🔇'}
            </button>
            <div ref={shortcutsRef} style={{ position: 'relative' }}>
              <button onClick={() => setShortcutsOpen((v) => !v)} className="btn-icon"
                title="Keyboard shortcuts" aria-expanded={shortcutsOpen}
                style={shortcutsOpen ? {
                  background: 'rgba(60, 80, 140, 0.22)',
                  borderColor: 'var(--border-glass-strong)',
                } : undefined}>
                ⌨
              </button>
              {shortcutsOpen && (
                <div className="shortcuts-popover glass-surface">
                  <div className="shortcuts-popover-title">⌨ Keyboard Shortcuts</div>
                  <div className="shortcuts-row"><kbd>Space</kbd><span>Pause / Resume</span></div>
                  <div className="shortcuts-row"><kbd>R</kbd><span>Reset</span></div>
                  <div className="shortcuts-row"><kbd>↑</kbd> <kbd>↓</kbd><span>Flow Rate</span></div>
                  <div className="shortcuts-row"><kbd>←</kbd> <kbd>→</kbd><span>Spark Gap</span></div>
                  <div className="shortcuts-row"><kbd>I</kbd> <kbd>K</kbd><span>Coupling</span></div>
                  <div className="shortcuts-row"><kbd>[</kbd> <kbd>]</kbd><span>Sim Speed</span></div>
                  <div className="shortcuts-row"><kbd>1</kbd> <kbd>2</kbd><span>Drop Volume</span></div>
                  <div className="shortcuts-row"><kbd>3</kbd> <kbd>4</kbd><span>Capacitance</span></div>
                </div>
              )}
            </div>
            <button
              onClick={() => handleParamChange({ ...params, paused: !params.paused })}
              className={`btn btn-pause ${params.paused ? 'is-paused' : ''}`}>
              {params.paused ? '▶ RUN' : '⏸ PAUSE'}
            </button>
            <button onClick={handleReset}
              className={`btn btn-reset ${isResetting ? 'is-resetting' : ''}`}>
              ⚡ RESET
            </button>
          </div>
        </nav>

        {/* ── Power Meter Bar ───────────────────────────────────────── */}
        <div className="power-meter-section" style={{ marginBottom: 12 }}>
          <div className="power-meter-header">
            <span className="power-meter-label">ELECTROSTATIC POTENTIAL</span>
            <span className="power-meter-value" style={{ color: chargeColor(totalCharge) }}>
              {Math.round(totalCharge * 100)}%
            </span>
          </div>
          <div className="power-meter-track">
            <div className={`power-meter-glow ${totalCharge > 0.3 ? 'is-active' : ''}`} />
            <div className="power-meter-fill"
              style={{ clipPath: `inset(0 ${100 - Math.round(totalCharge * 100)}% 0 0)` }} />
          </div>
        </div>

        {/* ── Main Dashboard Grid ──────────────────────────────────── */}
        <div className={`dashboard-grid ${latestMeas ? 'with-data-panel' : ''}`}>
          {/* Left: Canvas */}
          <div className="dashboard-left">
            <div className="canvas-wrapper">
              {sparkFlash > 0 && (
                <div key={sparkFlash} className="spark-flash" aria-hidden="true" />
              )}
              <SimulationCanvas
                params={params}
                resetSignal={resetSignal}
                glowClass={glowClass}
                pauseClass={pauseClass}
                soundEnabled={soundEnabled}
                theme={theme}
              />
            </div>

            {/* Oscilloscope */}
            {latestMeas && (
              <OscilloscopePanel history={chartHistory} maxKV={MAX_VOLTAGE_KV} />
            )}

            {/* Data log */}
            {latestMeas && (
              <div className="glass-surface" style={{ padding: '12px 16px' }}>
                <div
                  onClick={() => setLogExpanded((v) => !v)}
                  style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    cursor: 'pointer', userSelect: 'none',
                  }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-secondary)', fontSize: 11 }}>
                    📋 Data Log
                  </span>
                  <span style={{ fontSize: 9, color: 'var(--text-dim)', fontFamily: 'monospace' }}>
                    {logCount.toLocaleString()} samples {logExpanded ? '▲' : '▼'}
                  </span>
                </div>

                <div className={`physics-tip-content ${logExpanded ? 'is-expanded' : 'is-collapsed'}`}
                  style={{ maxHeight: logExpanded ? 320 : 0 }}>
                  <div className="glass-divider" />

                  <div style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    marginBottom: 8, fontSize: 9,
                  }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        onClick={(e) => { e.stopPropagation(); downloadCSV(dataLogRef.current); }}
                        className="btn"
                        style={{
                          padding: '3px 8px', fontSize: 9,
                          color: '#44ddaa',
                          border: '1px solid rgba(68,221,170,0.25)',
                          background: 'rgba(68,221,170,0.06)',
                        }}>
                        📥 CSV
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); dataLogRef.current = []; setLogCount(0); }}
                        className="btn"
                        style={{
                          padding: '3px 8px', fontSize: 9,
                          color: '#ff6666',
                          border: '1px solid rgba(255,100,100,0.25)',
                          background: 'rgba(255,60,60,0.06)',
                        }}>
                        🗑 Clear
                      </button>
                    </div>
                  </div>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                    gap: '4px 16px', fontFamily: 'monospace', fontSize: 9, marginTop: 4,
                  }}>
                    <DataRow label="Peak Voltage" value={`${m.peakVoltage?.toFixed(2)} kV`} color="#ff4a5a" />
                    <DataRow label="Current ΔV" value={`${m.deltaV?.toFixed(2)} kV`} color="#ee8844" />
                    <DataRow label="Field Strength" value={`${m.fieldStrength?.toFixed(2)} kV/cm`} color="#ffcc44" />
                    <DataRow label="Spark Energy" value={`${m.sparkEnergy?.toFixed(4)} mJ`} color="#44ddaa" />
                    <DataRow label="Total Energy" value={`${m.totalEnergy?.toFixed(3)} mJ`} color="#8890c0" />
                    <DataRow label="Spark Rate" value={`${m.sparkRate?.toFixed(3)} Hz`} color="#3ab0ff" />
                    <DataRow label="Capacitance" value={`${m.capacitance?.toFixed(1)} pF`} color="#a0a8d0" />
                    <DataRow label="Q Left" value={`${m.Q_left?.toExponential(2)} C`} color="#ff4a5a" />
                    <DataRow label="Q Right" value={`${m.Q_right?.toExponential(2)} C`} color="#3ab0ff" />
                    <DataRow label="Drop Rate" value={`${m.dropRate?.toFixed(1)} Hz`} color="#44ddaa" />
                    <DataRow label="V_breakdown" value={`${m.breakdownVoltage?.toFixed(1)} kV`} color="#a0a8d0" />
                    <DataRow label="Gap Distance" value={`${m.gapDistance?.toFixed(1)} mm`} color="#a0a8d0" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right: Control Panel */}
          <div className="dashboard-panels">
            <ControlPanel
              params={params}
              onChange={handleParamChange}
            />

            {/* Dashboard Monitor */}
            {latestMeas && (
              <DashboardPanel
                measurements={latestMeas}
                history={chartHistory}
                energyHistory={energyHistory}
                sparkActive={sparkActive}
              />
            )}

            {latestMeas && <SweepPanel params={params} />}

            {latestMeas && <EngineeringReadout measurements={latestMeas} />}
          </div>
        </div>

        {/* Equation reference */}
        <div className="glass-surface equations-panel" style={{
          marginTop: 12, padding: '10px 16px',
          fontSize: 9, color: 'var(--text-dim)', lineHeight: 1.5, fontFamily: 'monospace',
        }}>
          <div style={{ fontWeight: 600, color: 'var(--text-muted)', marginBottom: 3, fontSize: 9 }}>
            GOVERNING EQUATIONS
          </div>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
            <span>Q<sub>L</sub>, Q<sub>R</sub> — bucket charge (C)</span>
            <span>V<sub>bucket</sub> = Q / C<sub>bucket</sub></span>
            <span>V<sub>ring_L</sub> = V<sub>R</sub>, V<sub>ring_R</sub> = V<sub>L</sub></span>
            <span>q = k·4π·ε₀·r·V<sub>ring</sub></span>
            <span>V<sub>brk</sub> = E<sub>brk</sub> · d<sub>gap</sub></span>
            <span>E⛭ = ½·C·(ΔV)²</span>
          </div>
        </div>

        {/* Footer */}
        <footer className="dashboard-footer">
          Based on Lord Kelvin's 1867 electrostatic generator. Water droplets pass through cross-wired induction rings creating positive feedback, driving exponential charge growth until dielectric breakdown of air produces a spark discharge between the ball electrodes.
        </footer>
      </div>
    </>
  );
}

// ─── CSV Export ────────────────────────────────────────────────────────────

function downloadCSV(log) {
  if (log.length === 0) return;

  const headers = [
    'timestamp_ms',
    'V1_kV',
    'V2_kV',
    'deltaV_kV',
    'peakVoltage_kV',
    'fieldStrength_kVcm',
    'sparkEnergy_mJ',
    'totalEnergy_mJ',
    'sparkRate_Hz',
    'cycleCount',
    'dropRate_Hz',
    'gapDistance_mm',
    'flowRate_mLmin',
    'capacitance_pF',
    'Q_left_C',
    'Q_right_C',
    'isSparking',
    'breakdownVoltage_kV',
  ];

  const rows = log.map((r) => [
    r.t.toFixed(1),
    r.V1?.toFixed(6) ?? '',
    r.V2?.toFixed(6) ?? '',
    r.deltaV?.toFixed(6) ?? '',
    r.peakVoltage?.toFixed(6) ?? '',
    r.fieldStrength?.toFixed(6) ?? '',
    r.sparkEnergy?.toFixed(8) ?? '',
    r.totalEnergy?.toFixed(8) ?? '',
    r.sparkRate?.toFixed(6) ?? '',
    r.cycleCount ?? '',
    r.dropRate?.toFixed(4) ?? '',
    r.gapDistance?.toFixed(2) ?? '',
    r.flowRate?.toFixed(2) ?? '',
    r.capacitance?.toFixed(2) ?? '',
    r.Q_left?.toExponential(4) ?? '',
    r.Q_right?.toExponential(4) ?? '',
    r.isSparking ? '1' : '0',
    r.breakdownVoltage?.toFixed(4) ?? '',
  ]);

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kelvin-dropper-${new Date().toISOString().slice(0, 19).replace(/[:-]/g, '')}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Data Row ─────────────────────────────────────────────────────────────

function DataRow({ label, value, color = '#7880a8' }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
      <span style={{ color: '#586080' }}>{label}</span>
      <span style={{ color, fontWeight: 600 }}>{value}</span>
    </div>
  );
}

// ─── Nav Metrics ────────────────────────────────────────────────────────────

function NavMetrics({ V1, V2, deltaV, sparkRate, cycleCount, sparkActive, paused }) {
  return (
    <div className="nav-metrics">
      <div className="nav-metric">
        <span className="nav-metric-label">V₁</span>
        <span className="nav-metric-value" style={{ color: '#ff4a5a' }}>
          {V1 != null ? `${V1.toFixed(1)} kV` : '—'}
        </span>
      </div>
      <div className="nav-metric">
        <span className="nav-metric-label">V₂</span>
        <span className="nav-metric-value" style={{ color: '#3ab0ff' }}>
          {V2 != null ? `${V2.toFixed(1)} kV` : '—'}
        </span>
      </div>
      <div className="nav-metric">
        <span className="nav-metric-label">ΔV</span>
        <span className="nav-metric-value" style={{ color: '#ff9944' }}>
          {deltaV != null ? `${deltaV.toFixed(1)} kV` : '—'}
        </span>
      </div>
      <div className="nav-metric">
        <span className="nav-metric-label">spark rate</span>
        <span className="nav-metric-value" style={{ color: '#44ddaa' }}>
          {sparkRate != null ? `${sparkRate.toFixed(1)} Hz` : '—'}
        </span>
      </div>
      <div className="nav-metric">
        <span className="nav-metric-label">status</span>
        <span className="nav-metric-value" style={{ fontSize: 10, display: 'flex', alignItems: 'center', gap: 4 }}>
          <span className={`status-dot ${sparkActive ? 'danger' : paused ? 'off' : 'active'}`} />
          {sparkActive ? 'DISCHARGE' : paused ? 'PAUSED' : 'CHARGING'}
        </span>
      </div>
      <div className="nav-metric">
        <span className="nav-metric-label">cycle</span>
        <span className="nav-metric-value" style={{ color: 'var(--text-secondary)' }}>
          #{cycleCount || 0}
        </span>
      </div>
    </div>
  );
}

// ─── Background Particles ────────────────────────────────────────────────────

function BgParticles() {
  const particles = React.useMemo(() => {
    return Array.from({ length: 20 }, (_, i) => ({
      id: i,
      left: `${Math.random() * 100}%`,
      size: 1 + Math.random() * 2,
      duration: 15 + Math.random() * 25,
      delay: Math.random() * 20,
      opacity: 0.15 + Math.random() * 0.25,
      angle: Math.random() * Math.PI * 2,
    }));
  }, []);

  return (
    <div className="bg-particles">
      {particles.map((p) => (
        <div
          key={p.id}
          className="bg-particle"
          style={{
            '--p-angle': `${p.angle}rad`,
            left: p.left,
            width: p.size,
            height: p.size,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            opacity: p.opacity,
          }}
        />
      ))}
    </div>
  );
}

// ─── Charge Color Helper ─────────────────────────────────────────────────────

function chargeColor(charge) {
  if (charge > 0.7) return '#ff4455';
  if (charge > 0.35) return '#ff9944';
  return '#4a7aff';
}

