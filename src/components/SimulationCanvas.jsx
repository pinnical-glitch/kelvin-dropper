import React, { useRef, useEffect } from 'react';
import { PhysicsEngine } from '../engine/physics.js';
import { SparkSoundEngine } from '../engine/sparkSound.js';
import {
  COLORS,
  LAYOUT,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  MAX_VOLTAGE_KV,
  FIELD_LINE_COUNT,
  CHART_HISTORY_LENGTH,
  UNITS,
} from '../engine/constants.js';

// Dynamic render size. The canvas backing store tracks its on-screen size so the
// apparatus scales to fill the available viewport (crisp, not blurred) instead
// of staying pinned at the original 800×600 footprint. All drawing uses these
// dimensions for every coordinate, so the electrode towers, droplets, and
// buckets grow proportionally with the container.
const _view = { w: CANVAS_WIDTH, h: CANVAS_HEIGHT };

// ── Elevation / glow scale (Priority 4: consistent shadow scale) ───────────
// One scale for every shadowBlur in the renderer. GLOW_LG (heavy) is reserved
// strictly for the spark moment; everything else stays subtle (SM / MD).
const GLOW_SM = 8;
const GLOW_MD = 16;
const GLOW_LG = 28;

// ── RGB-component tokens (mirror COLORS.* in constants.js) ─────────────────
// Lets us write rgba(${RGB.glass}, a) instead of re-declaring the same rgb
// triplets as scattered inline literals across the drawing code.
const RGB = {
  glass:      '160,200,240',
  glassHi:    '200,230,255',
  glassEdge:  '120,160,200',
  brassHi:    '248,240,192',
  brassDark:  '122,94,40',
  copperDark: '153,85,51',
  woodLight:  '90,58,32',
  water:      '120,200,240',
  white:      '255,255,255',
  black:      '0,0,0',
};

// ═══════════════════════════════════════════════════════════════════════════
// Particle Classes
// ═══════════════════════════════════════════════════════════════════════════

class Droplet {
  constructor(startX, dropVolume) {
    this.startX = startX;
    this.x = startX;
    this.y = 0;
    this.progress = Math.random();
    // Radius scales with drop volume (μL): 14 μL → ~4px, 28 μL → ~6px
    this.radius = 2 + Math.min(dropVolume || 14, 30) * 0.15 + Math.random() * 0.5;
    this.timeOffset = Math.random() * 100;
    this.stretch = 1;
    this.wobblePhase = Math.random() * Math.PI * 2;
  }

  update(dt, streamTop, streamBottom, chargeMagnitude, visualSpeed, speedMult) {
    const effectiveSpeed = (visualSpeed || 130) * (speedMult || 1);
    this.progress += (effectiveSpeed / (streamBottom - streamTop)) * dt;
    if (this.progress > 1) this.progress = 0;
    this.y = streamTop + this.progress * (streamBottom - streamTop);
    this.wobblePhase += dt * 2.5;
    const wobble = Math.sin(this.progress * 18 + this.timeOffset) * 1.2;
    const harmonic = Math.sin(this.wobblePhase) * 0.4;
    this.x = this.startX + wobble + harmonic;
    this.stretch = 1 + chargeMagnitude * 0.6;
  }

  draw(ctx, chargeColor, chargeIntensity) {
    const alpha = this.progress < 0.08 ? this.progress * 12 : 1;
    ctx.globalAlpha = alpha;

    const r = this.radius;
    const sy = r * this.stretch;
    const sx = r / Math.sqrt(this.stretch);

    // High-charge glow
    if (chargeIntensity > 0.12) {
      const ga = 0.2 * chargeIntensity;
      const glow = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, sy * 4);
      glow.addColorStop(0, hexToRgba(chargeColor, ga));
      glow.addColorStop(0.5, hexToRgba(chargeColor, ga * 0.3));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, sy * 4, sy * 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = chargeIntensity > 0.1 ? chargeColor : COLORS.water;
    ctx.beginPath();
    ctx.ellipse(this.x, this.y, sx, sy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Refraction highlight — a bent light streak through the body (not just a
    // specular dot), selling the droplet as a real refracting lens.
    ctx.strokeStyle = `rgba(${RGB.white}, 0.16)`;
    ctx.lineWidth = sx * 0.22;
    ctx.beginPath();
    ctx.moveTo(this.x - sx * 0.12, this.y - sy * 0.55);
    ctx.quadraticCurveTo(this.x + sx * 0.18, this.y, this.x - sx * 0.12, this.y + sy * 0.55);
    ctx.stroke();

    // Specular highlight
    ctx.fillStyle = `rgba(${RGB.white}, 0.25)`;
    ctx.beginPath();
    ctx.ellipse(this.x - sx * 0.25, this.y - sy * 0.25, sx * 0.35, sy * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
  }
}

class SparkParticle {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    const angle = Math.random() * Math.PI * 2;
    const speed = 80 + Math.random() * 250;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed - 30;
    this.life = 0.15 + Math.random() * 0.35;
    this.maxLife = this.life;
    this.radius = 1 + Math.random() * 2.5;
    this.color = Math.random() < 0.2 ? '#ffffff' : Math.random() < 0.5 ? '#ffffcc' : '#ffddaa';
    this.trail = [{ x: this.x, y: this.y }];
    this.trailLength = 4 + Math.floor(Math.random() * 3);
  }

  update(dt) {
    this.trail.unshift({ x: this.x, y: this.y });
    if (this.trail.length > this.trailLength) this.trail.pop();
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vx *= 0.92;
    this.vy *= 0.92;
    this.vy += 80 * dt;
    this.life -= dt;
  }

  draw(ctx) {
    if (this.life <= 0) return;
    const a = this.life / this.maxLife;

    if (this.trail.length > 1) {
      ctx.strokeStyle = this.color;
      ctx.lineWidth = this.radius * 0.6 * a;
      ctx.globalAlpha = a * 0.4;
      ctx.beginPath();
      ctx.moveTo(this.trail[0].x, this.trail[0].y);
      for (let i = 1; i < this.trail.length; i++) {
        ctx.lineTo(this.trail[i].x, this.trail[i].y);
      }
      ctx.stroke();
    }

    ctx.globalAlpha = a;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * (0.3 + 0.7 * a), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

class SplashParticle {
  constructor(x, y, color) {
    const angle = -Math.PI * 0.3 + Math.random() * Math.PI * 0.6 - Math.PI / 2;
    const speed = 15 + Math.random() * 40;
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.life = 0.15 + Math.random() * 0.2;
    this.maxLife = this.life;
    this.radius = 1 + Math.random() * 1.5;
    this.color = color;
  }

  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += 120 * dt;
    this.life -= dt;
  }

  draw(ctx) {
    if (this.life <= 0) return;
    const a = this.life / this.maxLife;
    ctx.globalAlpha = a * 0.7;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * a, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/**
 * Ambient ion particle — floats around highly charged components.
 */
class IonParticle {
  constructor(x, y, color) {
    this.baseX = x;
    this.baseY = y;
    this.x = x + (Math.random() - 0.5) * 50;
    this.y = y + (Math.random() - 0.5) * 40;
    this.vx = (Math.random() - 0.5) * 4;
    this.vy = -2 - Math.random() * 6;
    this.life = 1 + Math.random() * 2;
    this.maxLife = this.life;
    this.radius = 0.5 + Math.random() * 1.2;
    this.color = color;
    this.driftPhase = Math.random() * Math.PI * 2;
    this.driftFreq = 1 + Math.random() * 2;
  }

  update(dt) {
    this.driftPhase += dt * this.driftFreq;
    this.x += this.vx * dt + Math.sin(this.driftPhase) * 0.3;
    this.y += this.vy * dt;
    this.vx *= 0.995;
    this.vy *= 0.998;
    this.life -= dt;
  }

  draw(ctx, chargeNorm) {
    if (this.life <= 0) return;
    const fadeIn = Math.min(1, (this.maxLife - this.life) * 3);
    const fadeOut = Math.min(1, this.life * 2);
    const alpha = fadeIn * fadeOut * (0.15 + 0.35 * chargeNorm);
    if (alpha < 0.01) return;

    const glowRad = this.radius * 6;
    const glow = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, glowRad);
    glow.addColorStop(0, hexToRgba(this.color, alpha * 0.4));
    glow.addColorStop(0.5, hexToRgba(this.color, alpha * 0.1));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(this.x, this.y, glowRad, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Drawing Primitives
// ═══════════════════════════════════════════════════════════════════════════

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function roundRect(ctx, x, y, w, h, r) {
  const r2 = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r2, y);
  ctx.lineTo(x + w - r2, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r2);
  ctx.lineTo(x + w, y + h - r2);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r2, y + h);
  ctx.lineTo(x + r2, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r2);
  ctx.lineTo(x, y + r2);
  ctx.quadraticCurveTo(x, y, x + r2, y);
  ctx.closePath();
}

// ═══════════════════════════════════════════════════════════════════════════
// Authentic Apparatus Drawing Primitives
// ═══════════════════════════════════════════════════════════════════════════

/** Brushed-metal texture — thin noise-lines along the metal's long axis.
 *  Mirrors the wood-grain technique but reads as anisotropic machining marks
 *  on brass/copper rather than organic grain. clipFn, if given, sets a
 *  custom clip path (e.g. an ellipse or tapered bucket body). */
function drawBrushedMetal(ctx, x, y, w, h, axis, rgb, alpha, clipFn) {
  ctx.save();
  if (typeof ctx.clip === 'function') {
    if (clipFn) clipFn();
    else { roundRect(ctx, x, y, w, h, 1); ctx.clip(); }
  }
  ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
  ctx.lineWidth = 0.3;
  if (axis === 'v') {
    for (let i = 0; i < w; i += 2.2) {
      const off = Math.sin(i * 0.9) * 0.5;
      ctx.beginPath();
      ctx.moveTo(x + i + off, y);
      ctx.lineTo(x + i - off, y + h);
      ctx.stroke();
    }
  } else {
    for (let i = 0; i < h; i += 2.2) {
      const off = Math.sin(i * 0.9) * 0.5;
      ctx.beginPath();
      ctx.moveTo(x, y + i + off);
      ctx.lineTo(x + w, y + i - off);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Draw mahogany base with wood grain */
function drawMahoganyBase(ctx, x, y, w, h, time) {
  // Main base body
  ctx.fillStyle = COLORS.wood;
  roundRect(ctx, x, y, w, h, 4);
  ctx.fill();

  // Top edge highlight
  ctx.fillStyle = COLORS.woodLight;
  roundRect(ctx, x + 2, y + 2, w - 4, 3, 2);
  ctx.fill();

  // Bottom edge shadow
  ctx.fillStyle = COLORS.woodDark;
  roundRect(ctx, x + 1, y + h - 3, w - 2, 2, 1);
  ctx.fill();

  // Wood grain lines (horizontal)
  ctx.strokeStyle = `rgba(${RGB.woodLight}, 0.15)`;
  ctx.lineWidth = 0.5;
  for (let i = 0; i < h; i += 6 + Math.sin(i * 0.5 + time * 0.1) * 2) {
    const grainY = y + 4 + i % (h - 8);
    const wiggle = Math.sin(i * 0.3 + time * 0.05) * 2;
    ctx.beginPath();
    ctx.moveTo(x + 4, grainY);
    ctx.quadraticCurveTo(x + w / 2 + wiggle, grainY + Math.sin(i * 0.2) * 1.5, x + w - 4, grainY + Math.sin(i * 0.4) * 1);
    ctx.stroke();
  }

  // Bevel edge highlight
  ctx.strokeStyle = 'rgba(200, 180, 120, 0.06)';
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, 4);
  ctx.stroke();

  // Top surface highlight
  const topGrad = ctx.createLinearGradient(x, y, x, y + h);
  topGrad.addColorStop(0, 'rgba(200, 180, 120, 0.08)');
  topGrad.addColorStop(0.1, 'rgba(200, 180, 120, 0.04)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  roundRect(ctx, x, y, w, h, 4);
  ctx.fill();
}

/** Draw a glass support pillar */
function drawGlassPillar(ctx, x, y, pillarWidth, height) {
  // Pillar body (transparent glass)
  ctx.fillStyle = COLORS.glass;
  roundRect(ctx, x, y, pillarWidth, height, 2);
  ctx.fill();

  // Left specular highlight
  ctx.fillStyle = COLORS.glassHighlight;
  roundRect(ctx, x + 2, y + 2, pillarWidth * 0.3, height - 4, 1.5);
  ctx.fill();

  // Primary refraction lines
  ctx.strokeStyle = `rgba(${RGB.glass}, 0.06)`;
  ctx.lineWidth = 0.3;
  for (let i = 0; i < 3; i++) {
    const lineY = y + 8 + i * (height / 4);
    const offset = Math.sin(i * 1.2) * 2;
    ctx.beginPath();
    ctx.moveTo(x + 2 + offset, lineY);
    ctx.lineTo(x + pillarWidth - 2 + offset * 0.5, lineY + 2);
    ctx.stroke();
  }

  // Second, offset refraction layer — sells real glass (a second internal
  // reflection plane) rather than a single flat highlight.
  ctx.strokeStyle = `rgba(${RGB.glassHi}, 0.045)`;
  ctx.lineWidth = 0.3;
  for (let i = 0; i < 3; i++) {
    const lineY = y + 12 + i * (height / 4) + 3;
    const offset = Math.sin(i * 1.7 + 1) * 3 + 1;
    ctx.beginPath();
    ctx.moveTo(x + 2 + offset, lineY);
    ctx.lineTo(x + pillarWidth - 2 + offset * 0.5, lineY - 1.5);
    ctx.stroke();
  }

  // Right edge
  ctx.fillStyle = COLORS.glassEdge;
  ctx.lineWidth = 0.5;
  roundRect(ctx, x, y, pillarWidth, height, 2);
  ctx.stroke();

  // Chromatic-fringe rim — 1px cyan / magenta offset at the edge, the
  // classic refraction signature of real glass (no sparkle, just dispersion).
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = 'rgba(0, 220, 255, 0.32)';
  roundRect(ctx, x + 1, y + 1, pillarWidth - 1, height - 2, 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 0, 200, 0.28)';
  roundRect(ctx, x - 1, y - 1, pillarWidth + 1, height, 2);
  ctx.stroke();

  // Base flange (brass mounting ring at top and bottom)
  [y + 1, y + height - 4].forEach((fy) => {
    ctx.fillStyle = COLORS.brass;
    roundRect(ctx, x - 2, fy, pillarWidth + 4, 3, 1);
    ctx.fill();
    ctx.fillStyle = COLORS.brassHighlight;
    ctx.fillRect(x, fy + 1, pillarWidth, 1);
  });
}

/** Draw a brass nozzle */
function drawBrassNozzle(ctx, cx, cy) {
  // Nozzle body
  const w = 14;
  const h = 14;

  // Main body
  const grad = ctx.createLinearGradient(cx - w / 2, cy, cx + w / 2, cy);
  grad.addColorStop(0, COLORS.brassDark);
  grad.addColorStop(0.2, COLORS.brassHighlight);
  grad.addColorStop(0.4, COLORS.brass);
  grad.addColorStop(0.6, COLORS.brassHighlight);
  grad.addColorStop(0.8, COLORS.brass);
  grad.addColorStop(1, COLORS.brassDark);
  ctx.fillStyle = grad;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, 2);
  ctx.fill();

  // Brushed-metal machining marks along the body
  drawBrushedMetal(ctx, cx - w / 2, cy - h / 2, w, h, 'h', RGB.brassDark, 0.22);

  // Threads (horizontal lines)
  ctx.strokeStyle = 'rgba(60, 40, 10, 0.3)';
  ctx.lineWidth = 0.5;
  for (let i = 0; i < 4; i++) {
    const ty = cy - h / 2 + 2 + i * 3;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 + 2, ty);
    ctx.lineTo(cx + w / 2 - 2, ty);
    ctx.stroke();
  }

  // Top cap
  ctx.fillStyle = COLORS.brassDark;
  ctx.fillRect(cx - w / 2 - 2, cy - h / 2 - 3, w + 4, 4);
  ctx.fillStyle = COLORS.brassHighlight;
  ctx.fillRect(cx - w / 2 - 1, cy - h / 2 - 2, w + 2, 1);

  // Orifice (drop hole)
  ctx.fillStyle = '#0a0810';
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 1.5, 0, Math.PI * 2);
  ctx.fill();
}

/** Draw an induction ring as a 3D metallic cylinder */
function drawInductionCylinder(ctx, cx, cy, rx, ry, charge, glowIntensity, time) {
  const isPos = charge >= 0;
  const gClr = isPos ? COLORS.positiveChargeGlow : COLORS.negativeChargeGlow;
  const norm = Math.abs(charge) / MAX_VOLTAGE_KV;
  const breathe = norm > 0.3 ? 1 + Math.sin(time * 2.5 + cx * 0.1) * 0.15 * norm : 1;

  // Corona discharge glow (outer)
  if (norm > 0.1) {
    ctx.shadowColor = gClr;
    ctx.shadowBlur = GLOW_MD * norm * breathe;
  }

  // Cylinder body — metallic gradient
  const grad = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
  grad.addColorStop(0, COLORS.brassDark);
  grad.addColorStop(0.15, COLORS.brassHighlight);
  grad.addColorStop(0.35, COLORS.brass);
  grad.addColorStop(0.5, COLORS.brass);
  grad.addColorStop(0.65, COLORS.brass);
  grad.addColorStop(0.85, COLORS.brassHighlight);
  grad.addColorStop(0.95, COLORS.brassDark);
  grad.addColorStop(1, COLORS.brassDark);
  ctx.fillStyle = grad;

  // Cylinder top face (ellipse)
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = COLORS.brassDark;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Brushed-metal machining marks across the ring face
  drawBrushedMetal(ctx, cx - rx, cy - ry, rx * 2, ry * 2, 'h', RGB.brassDark, 0.18,
    () => { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.clip(); });

  // Inner hole (cutout)
  ctx.fillStyle = '#080714';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Inner rim highlight
  ctx.strokeStyle = COLORS.brass;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Specular highlight on top
  ctx.fillStyle = `rgba(${RGB.brassHi}, 0.15)`;
  ctx.beginPath();
  ctx.ellipse(cx - rx * 0.2, cy - ry * 0.2, rx * 0.3, ry * 0.3, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Charge glow (inner edge)
  if (norm > 0.05) {
    ctx.strokeStyle = gClr;
    ctx.globalAlpha = (0.15 + 0.25 * norm) * breathe;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.55, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.shadowBlur = 0;
}

/** Draw a brass collection bucket */
function drawBrassBucket(ctx, cx, cy, bucketW, bucketH, charge, time) {
  const isPos = charge >= 0;
  const norm = Math.abs(charge) / MAX_VOLTAGE_KV;
  const color = isPos ? COLORS.positiveCharge : COLORS.negativeCharge;
  const gClr = isPos ? COLORS.positiveChargeGlow : COLORS.negativeChargeGlow;

  const hw = bucketW / 2;
  const hh = bucketH / 2;
  const taper = 4; // slight taper at top

  // Bucket body (brass)
  const bodyGrad = ctx.createLinearGradient(cx - hw, cy, cx + hw, cy);
  bodyGrad.addColorStop(0, COLORS.brassDark);
  bodyGrad.addColorStop(0.1, COLORS.brass);
  bodyGrad.addColorStop(0.25, COLORS.brassHighlight);
  bodyGrad.addColorStop(0.4, COLORS.brass);
  bodyGrad.addColorStop(0.6, COLORS.brass);
  bodyGrad.addColorStop(0.75, COLORS.brassHighlight);
  bodyGrad.addColorStop(0.9, COLORS.brass);
  bodyGrad.addColorStop(1, COLORS.brassDark);
  ctx.fillStyle = bodyGrad;

  // Bucket shape (tapered cylinder)
  const bucketPath = () => {
    ctx.beginPath();
    ctx.moveTo(cx - hw - taper, cy - hh);
    ctx.lineTo(cx + hw + taper, cy - hh);
    ctx.lineTo(cx + hw, cy + hh);
    ctx.lineTo(cx - hw, cy + hh);
    ctx.closePath();
  };
  bucketPath();
  ctx.fill();

  // Brushed-metal machining marks down the tapered body
  drawBrushedMetal(ctx, cx - hw - taper - 2, cy - hh, (hw + taper) * 2 + 4, bucketH, 'v',
    RGB.brassDark, 0.2, bucketPath);

  // Rim (thick brass ring at top)
  ctx.fillStyle = COLORS.brassLight;
  ctx.beginPath();
  ctx.moveTo(cx - hw - taper - 2, cy - hh);
  ctx.lineTo(cx + hw + taper + 2, cy - hh);
  ctx.lineTo(cx + hw + taper + 1, cy - hh + 4);
  ctx.lineTo(cx - hw - taper - 1, cy - hh + 4);
  ctx.closePath();
  ctx.fill();

  // Rim highlight
  ctx.fillStyle = COLORS.brassHighlight;
  ctx.fillRect(cx - hw - taper, cy - hh, 2, 3);
  ctx.fillRect(cx + hw + taper - 1, cy - hh, 2, 3);

  // Interior (dark)
  ctx.fillStyle = 'rgba(6, 4, 10, 0.6)';
  ctx.beginPath();
  ctx.moveTo(cx - hw - taper + 2, cy - hh + 4);
  ctx.lineTo(cx + hw + taper - 2, cy - hh + 4);
  ctx.lineTo(cx + hw - 2, cy + hh - 2);
  ctx.lineTo(cx - hw + 2, cy + hh - 2);
  ctx.closePath();
  ctx.fill();

  // Charge fill level
  if (norm > 0.02) {
    const fillH = norm * bucketH * 0.65;
    const fillY = (cy + hh - 2) - fillH;
    const fillAlpha = 0.15 + 0.45 * norm;
    ctx.fillStyle = color;
    ctx.globalAlpha = fillAlpha;

    ctx.beginPath();
    ctx.moveTo(cx - hw - taper + 4, fillY);
    ctx.lineTo(cx + hw + taper - 4, fillY);
    ctx.lineTo(cx + hw - 4, cy + hh - 2);
    ctx.lineTo(cx - hw + 4, cy + hh - 2);
    ctx.closePath();
    ctx.fill();

    // Wave surface
    const waveAmp = 2 * norm;
    const waveY = fillY + Math.sin(time * 3 + cx * 0.1) * waveAmp
                  + Math.sin(time * 4.7 + cx * 0.07) * waveAmp * 0.6;
    ctx.globalAlpha = 0.5 + 0.4 * norm;
    ctx.beginPath();
    ctx.moveTo(cx - hw - taper + 4, waveY);
    ctx.quadraticCurveTo(cx - 6, waveY + Math.sin(time * 4 + cx) * waveAmp * 0.5,
      cx, waveY + Math.sin(time * 4.2) * waveAmp * 0.3);
    ctx.quadraticCurveTo(cx + 6, waveY + Math.sin(time * 3.8 + cx * 0.5) * waveAmp * 0.5,
      cx + hw + taper - 4, waveY);
    ctx.lineTo(cx + hw + taper - 4, waveY + 3);
    ctx.lineTo(cx - hw - taper + 4, waveY + 3);
    ctx.closePath();
    ctx.fill();

    // Specular highlight on surface
    ctx.globalAlpha = 0.1 * norm;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    const specX = cx - 6 + Math.sin(time * 5) * 4;
    ctx.beginPath();
    ctx.ellipse(specX, waveY - 1, 4, 1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
  }

  // Outer glow at high charge
  if (norm > 0.1) {
    const breathe = 1 + Math.sin(time * 2) * 0.12 * norm;
    ctx.shadowColor = gClr;
    ctx.shadowBlur = GLOW_MD * norm * breathe;
    ctx.strokeStyle = 'transparent';
    ctx.beginPath();
    ctx.moveTo(cx - hw - taper, cy - hh);
    ctx.lineTo(cx + hw + taper, cy - hh);
    ctx.lineTo(cx + hw, cy + hh);
    ctx.lineTo(cx - hw, cy + hh);
    ctx.closePath();
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Voltage label
  ctx.fillStyle = color;
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const sign = charge > 0 ? '+' : charge < 0 ? '−' : ' ';
  ctx.fillText(`${sign}${Math.abs(charge).toFixed(1)} ${UNITS.voltage}`, cx, cy - hh - 8);

  // Polarity label
  ctx.font = '7px monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = hexToRgba(color, 0.5 + 0.3 * norm);
  ctx.fillText(isPos ? '⊕ POSITIVE' : '⊖ NEGATIVE', cx, cy + hh + 4);
}

/** Draw a polished brass ball electrode */
function drawBallElectrode(ctx, cx, cy, radius, charge, norm, time) {
  // Shadow
  ctx.fillStyle = `rgba(${RGB.black}, 0.3)`;
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + radius + 4, radius * 0.8, radius * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ball body with 3D shading
  const ballGrad = ctx.createRadialGradient(
    cx - radius * 0.3, cy - radius * 0.3, radius * 0.1,
    cx, cy, radius
  );
  ballGrad.addColorStop(0, COLORS.ballHighlight);
  ballGrad.addColorStop(0.3, COLORS.ball);
  ballGrad.addColorStop(0.7, COLORS.brass);
  ballGrad.addColorStop(0.9, COLORS.brassDark);
  ballGrad.addColorStop(1, COLORS.ballShadow);
  ctx.fillStyle = ballGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Brushed-metal lathe marks on the sphere (vertical, clipped to the ball)
  drawBrushedMetal(ctx, cx - radius, cy - radius, radius * 2, radius * 2, 'v',
    RGB.brassDark, 0.16, () => { ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.clip(); });

  // Highlight dot
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.3, cy - radius * 0.3, radius * 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Second smaller highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.15, cy - radius * 0.4, radius * 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Charge glow
  if (norm > 0.15) {
    const breathe = 1 + Math.sin(time * 2.8 + cx * 0.1) * 0.15;
    const gClr = charge >= 0 ? COLORS.positiveChargeGlow : COLORS.negativeChargeGlow;
    const glowAlpha = (norm - 0.15) * 0.3 * breathe;
    ctx.shadowColor = gClr;
    ctx.shadowBlur = GLOW_MD * norm * breathe;
    ctx.fillStyle = hexToRgba(gClr, glowAlpha);
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

/** Draw a copper wire terminal post */
function drawTerminalPost(ctx, cx, cy, label) {
  // Post body
  ctx.fillStyle = COLORS.copper;
  roundRect(ctx, cx - 4, cy - 6, 8, 12, 1.5);
  ctx.fill();

  // Highlight
  ctx.fillStyle = COLORS.copperLight;
  roundRect(ctx, cx - 3, cy - 5, 3, 10, 1);
  ctx.fill();

  // Shadow side
  ctx.fillStyle = COLORS.copperDark;
  roundRect(ctx, cx + 1, cy - 5, 2, 10, 1);
  ctx.fill();

  // Brushed-copper machining marks along the post
  drawBrushedMetal(ctx, cx - 4, cy - 6, 8, 12, 'h', RGB.copperDark, 0.25);

  // Terminal screw head (top)
  ctx.fillStyle = COLORS.ballShadow;
  ctx.beginPath();
  ctx.arc(cx, cy - 7, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.brassHighlight;
  ctx.beginPath();
  ctx.arc(cx - 1, cy - 8, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Label
  if (label) {
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = '5px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, cx, cy + 8);
  }
}

/** Draw an authentic copper cross-wire */
function drawCopperWire(ctx, x1, y1, x2, y2, tension = 0) {
  // Slight sag for wire realism
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2 + tension;

  // Wire shadow
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1 + 1, y1 + 1);
  ctx.quadraticCurveTo(midX + 1, midY + 1, x2 + 1, y2 + 1);
  ctx.stroke();

  // Copper wire body
  ctx.strokeStyle = COLORS.copper;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(midX, midY, x2, y2);
  ctx.stroke();

  // Highlight
  ctx.strokeStyle = COLORS.copperLight;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(x1 - 0.5, y1 - 0.5);
  ctx.quadraticCurveTo(midX - 0.5, midY - 0.5, x2, y2);
  ctx.stroke();
}

/** Draw spark leader/streamer — thin pre-discharge channels */
function drawSparkLeaders(ctx, x1, y1, x2, y2, intensity, time) {
  if (intensity < 0.3) return;
  const count = 2 + Math.floor(intensity * 3);
  for (let s = 0; s < count; s++) {
    const t = 0.2 + Math.random() * 0.6;
    const mx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * 30;
    const my = y1 + (y2 - y1) * t + (Math.random() - 0.5) * 20;
    const len = 5 + Math.random() * 20 * intensity;
    const angle = Math.random() * Math.PI * 2;
    const ex = mx + Math.cos(angle) * len;
    const ey = my + Math.sin(angle) * len;

    ctx.strokeStyle = `rgba(180, 200, 255, ${0.15 * intensity})`;
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + (ex - mx) * 0.3 + (Math.random() - 0.5) * 5, my + (ey - my) * 0.3 + (Math.random() - 0.5) * 3);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Scientific Visualization Functions
// ═══════════════════════════════════════════════════════════════════════════

function drawLightningBolt(ctx, x1, y1, x2, y2, intensity, branches = 5) {
  const segments = 10 + Math.floor(intensity * 8);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const pts = [];

  // Ionization channel (outer glow) — the one place GLOW_LG is allowed
  ctx.strokeStyle = `rgba(200, 200, 255, ${0.15 * intensity})`;
  ctx.lineWidth = 18 * intensity;
  ctx.shadowColor = '#aaccff';
  ctx.shadowBlur = GLOW_LG * intensity;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const jit = (1 - Math.abs(t - 0.5) * 2) * 20 * intensity;
    const px = x1 + dx * t + (Math.random() - 0.5) * jit;
    const py = y1 + dy * t + (Math.random() - 0.5) * jit * 0.4;
    pts.push({ x: px, y: py, t });
    ctx.lineTo(px, py);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Core (bright white)
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.95 * intensity})`;
  ctx.lineWidth = 2.5 * intensity;
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (const p of pts) {
    ctx.lineTo(p.x + (Math.random() - 0.5) * 2, p.y + (Math.random() - 0.5) * 1);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Blue-violet aura
  ctx.strokeStyle = `rgba(160, 140, 255, ${0.5 * intensity})`;
  ctx.lineWidth = 6 * intensity;
  ctx.shadowColor = '#8866ff';
  ctx.shadowBlur = GLOW_MD * intensity;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (const p of pts) ctx.lineTo(p.x, p.y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Fractal branches — 2 levels total (primary + sub-branches), capped.
  const drawBranch = (sx, sy, angle, len, depth) => {
    const segs = 3 + Math.floor(Math.random() * 3);
    let px = sx, py = sy;
    const bpts = [];
    for (let i = 1; i <= segs; i++) {
      const a = angle + (Math.random() - 0.5) * 0.5;
      const step = (len / segs) * (1 + (Math.random() - 0.5) * 0.3);
      px += Math.cos(a) * step;
      py += Math.sin(a) * step;
      bpts.push([px, py]);
    }
    ctx.strokeStyle = `rgba(180, 160, 255, ${0.3 * intensity / depth})`;
    ctx.lineWidth = Math.max(0.4, 1.5 * intensity / depth);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    for (const bp of bpts) ctx.lineTo(bp[0], bp[1]);
    ctx.stroke();

    // Sub-branches of branches (recursion capped at depth 2 → 2 levels)
    if (depth < 2) {
      const kids = 1 + Math.floor(Math.random() * 2);
      for (let k = 0; k < kids; k++) {
        const ip = bpts[Math.floor(Math.random() * (bpts.length - 1)) + 1];
        const na = angle + (Math.random() - 0.5) * 1.2;
        drawBranch(ip[0], ip[1], na, len * 0.5, depth + 1);
      }
    }
  };

  for (let b = 0; b < branches; b++) {
    const idx = Math.floor(Math.random() * (pts.length - 2)) + 1;
    const p = pts[idx];
    const angle = Math.random() * Math.PI - Math.PI / 2;
    const len = 10 + Math.random() * 40 * intensity;
    drawBranch(p.x, p.y, angle, len, 1);
  }
  ctx.shadowBlur = 0;
}

function drawFieldLines(ctx, x1, y1, x2, y2, charge1, charge2, time) {
  if (Math.abs(charge1) < 0.1 && Math.abs(charge2) < 0.1) return;
  if (Math.sign(charge1) === Math.sign(charge2) && Math.abs(charge1) > 0.05 && Math.abs(charge2) > 0.05) return;

  const intensity = (Math.abs(charge1) + Math.abs(charge2)) / (2 * MAX_VOLTAGE_KV);
  const alpha = 0.08 + 0.18 * intensity;

  for (let i = 0; i < Math.floor(FIELD_LINE_COUNT * Math.min(1, intensity)); i++) {
    const t = (i + 0.5) / FIELD_LINE_COUNT;
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const spread = 30 + 40 * (1 - Math.min(1, intensity));

    ctx.strokeStyle = hexToRgba(COLORS.fieldLine, alpha);
    ctx.lineWidth = 1.2 * Math.min(1, intensity);
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = time * 20 + i * 5;

    ctx.beginPath();
    ctx.moveTo(x1 + Math.cos(t * Math.PI * 2) * 10, y1 + Math.sin(t * Math.PI * 2) * 8);
    ctx.quadraticCurveTo(
      midX + Math.cos(t * Math.PI * 2) * spread,
      (y1 + midY) / 2,
      x2 + Math.cos(t * Math.PI + Math.PI) * 12,
      y2 + Math.sin(t * Math.PI + Math.PI) * 10
    );
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}

/** Draw precision digital voltmeter display */
function drawDigitalVoltmeter(ctx, x, y, voltage, label, polarity) {
  const w = 80;
  const h = 48;
  const isPos = voltage >= 0;
  const color = isPos ? COLORS.positiveCharge : COLORS.negativeCharge;

  ctx.fillStyle = 'rgba(4, 4, 12, 0.85)';
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 4);
  ctx.fill();

  ctx.strokeStyle = hexToRgba(color, 0.3);
  ctx.lineWidth = 1.5;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 4);
  ctx.stroke();

  ctx.fillStyle = COLORS.textSecondary;
  ctx.font = '7px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(label, x, y - h / 2 + 3);

  ctx.fillStyle = color;
  ctx.font = 'bold 16px "JetBrains Mono", "Fira Code", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const sign = voltage > 0 ? '+' : voltage < 0 ? '−' : ' ';
  const valStr = `${sign}${Math.abs(voltage).toFixed(2)}`;
  ctx.fillText(valStr, x + 12, y + 2);

  ctx.fillStyle = COLORS.textMuted;
  ctx.font = '9px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(UNITS.voltage, x + 16, y + 2);

  ctx.fillStyle = hexToRgba(color, 0.5);
  ctx.font = '6px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(polarity, x, y + h / 2 - 3);
}

/** Draw oscilloscope-style voltage trace */
function drawOscilloscope(ctx, x, y, w, h, history, maxVal) {
  // CRT bezel
  ctx.fillStyle = 'rgba(4, 6, 12, 0.88)';
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();

  // Screen area
  ctx.fillStyle = 'rgba(6, 10, 18, 0.92)';
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 4);
  ctx.fill();

  // Phosphor glow overlay
  const phosphor = ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, w * 0.5);
  phosphor.addColorStop(0, 'rgba(68, 221, 170, 0.02)');
  phosphor.addColorStop(0.5, 'rgba(68, 221, 170, 0.01)');
  phosphor.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = phosphor;
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 4);
  ctx.fill();

  // Grid
  ctx.strokeStyle = COLORS.scopeGrid;
  ctx.lineWidth = 0.5;
  const gridX = 10, gridY = 8;
  for (let i = 1; i < gridX; i++) {
    const gx = x + 4 + (i / gridX) * (w - 8);
    ctx.beginPath(); ctx.moveTo(gx, y + 4); ctx.lineTo(gx, y + h - 4); ctx.stroke();
  }
  for (let i = 1; i < gridY; i++) {
    const gy = y + 4 + (i / gridY) * (h - 8);
    ctx.beginPath(); ctx.moveTo(x + 4, gy); ctx.lineTo(x + w - 4, gy); ctx.stroke();
  }

  // Zero line
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  const zeroY = y + 4 + h / 2 - 4;
  ctx.beginPath(); ctx.moveTo(x + 4, zeroY); ctx.lineTo(x + w - 4, zeroY); ctx.stroke();

  const drawTrace = (data, color, scale, glow) => {
    if (data.length < 2) return;

    // Glow trace
    ctx.strokeStyle = hexToRgba(color, 0.15);
    ctx.lineWidth = 6;
    ctx.shadowColor = color;
    ctx.shadowBlur = glow || GLOW_SM;
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const px = x + w - 4 - ((data.length - 1 - i) / (data.length - 1)) * (w - 8);
      const py = zeroY - (data[i] / maxVal) * ((h - 8) / 2 * 0.85);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Core trace
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const px = x + w - 4 - ((data.length - 1 - i) / (data.length - 1)) * (w - 8);
      const py = zeroY - (data[i] / maxVal) * ((h - 8) / 2 * 0.85);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
  };

  drawTrace(history.map(v => v[0]), COLORS.positiveCharge, MAX_VOLTAGE_KV, 8);
  drawTrace(history.map(v => v[1]), COLORS.negativeCharge, MAX_VOLTAGE_KV, 8);

  // Channel labels
  ctx.fillStyle = COLORS.scopeLabel;
  ctx.font = '6px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('CH1 ⊕ ' + COLORS.positiveCharge.slice(1, 4), x + 8, y + 8);
  ctx.fillText('CH2 ⊖ ' + COLORS.negativeCharge.slice(1, 4), x + 8, y + 16);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('0.5s/div', x + w - 8, y + h - 8);
}

/** Draw analog-style field strength meter */
function drawFieldStrengthMeter(ctx, x, y, fieldStrength_kvcm, maxField) {
  const w = 60;
  const h = 14;
  const norm = Math.min(1, fieldStrength_kvcm / maxField);

  ctx.fillStyle = 'rgba(4, 4, 12, 0.7)';
  roundRect(ctx, x, y, w, h, 3);
  ctx.fill();

  if (typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, '#3ab0ff');
    grad.addColorStop(0.5, '#ffcc44');
    grad.addColorStop(1, '#ff4a5a');
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = '#ff4a5a';
  }
  ctx.globalAlpha = 0.6;
  roundRect(ctx, x + 1, y + 1, (w - 2) * norm, h - 2, 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = COLORS.textPrimary;
  ctx.font = '7px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${fieldStrength_kvcm.toFixed(1)} ${UNITS.field}`, x + w / 2, y + h / 2);
}

/** Draw corona discharge glow around a point at high voltage */
function drawCoronaDischarge(ctx, cx, cy, radius, voltage, time, maxKV) {
  const norm = Math.abs(voltage) / maxKV;
  if (norm < 0.25) return;

  const color = voltage >= 0 ? COLORS.positiveChargeGlow : COLORS.negativeChargeGlow;
  const breathe = 1 + Math.sin(time * 3 + cx * 0.05) * 0.15;
  const spread = radius * (1.5 + norm * 2.5) * breathe;

  // Outer halo — Rayleigh-style shift: warm (white-shifted) core fading to a
  // blue-shifted rim, instead of a flat single-hue radial gradient.
  const warmCore = voltage >= 0 ? '255,235,215' : '205,238,255';
  const blueEdge = '120,165,255';
  const grad = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, spread);
  const alpha = (norm - 0.25) * 0.3;
  grad.addColorStop(0, `rgba(${warmCore}, ${alpha * 0.7})`);
  grad.addColorStop(0.25, hexToRgba(color, alpha * 0.6));
  grad.addColorStop(0.6, `rgba(${blueEdge}, ${alpha * 0.18})`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, spread, 0, Math.PI * 2);
  ctx.fill();

  // Corona streamers (tiny radial lines) at very high voltage
  if (norm > 0.6) {
    const scount = 4 + Math.floor(norm * 8);
    ctx.strokeStyle = hexToRgba(color, (norm - 0.6) * 0.15);
    ctx.lineWidth = 0.5;
    for (let i = 0; i < scount; i++) {
      const angle = (i / scount) * Math.PI * 2 + time * 2 + cx * 0.03;
      const sr = radius * (1 + (norm - 0.5) * 0.8);
      const se = radius * (1.2 + (norm - 0.5) * 1.5);
      const sx = cx + Math.cos(angle) * sr;
      const sy = cy + Math.sin(angle) * sr;
      const ex = cx + Math.cos(angle) * se;
      const ey = cy + Math.sin(angle) * se;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex + (Math.random() - 0.5) * 3, ey + (Math.random() - 0.5) * 2);
      ctx.stroke();
    }
  }
}

/** Draw enhanced water reservoir with animated ripples */
function drawReservoir(ctx, x, y, w, h, time) {
  // Reservoir body (glass vessel)
  ctx.fillStyle = '#1a2240';
  ctx.strokeStyle = '#3a4a6a';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 6);
  ctx.fill();
  ctx.stroke();

  // Water fill
  ctx.fillStyle = COLORS.water;
  ctx.globalAlpha = 0.25;
  roundRect(ctx, x - w / 2 + 3, y - h / 2 + 3, w - 6, h - 9, 4);
  ctx.fill();

  // Ripple rings
  for (let i = 0; i < 3; i++) {
    const phase = (time * 0.6 + i * 0.7) % 1;
    const ripx = x + Math.sin(time * 0.4 + i * 2) * 8;
    const ripy = y + 2 + Math.sin(time * 0.5 + i * 1.7) * 2;
    const rad = 4 + phase * (w * 0.35);
    const ripAlpha = (1 - phase) * 0.08;
    ctx.strokeStyle = `rgba(180, 220, 255, ${ripAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(ripx, ripy, rad, rad * 0.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Shimmer highlight
  const shimmerX = x - w / 2 + 5 + Math.sin(time * 1.2) * (w * 0.3);
  ctx.fillStyle = 'rgba(180, 220, 255, 0.06)';
  roundRect(ctx, shimmerX, y + 1, w * 0.25, 2, 1);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.textPrimary;
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WATER RESERVOIR', x, y);

  ctx.fillStyle = COLORS.textMuted;
  ctx.font = '7px monospace';
  ctx.textBaseline = 'top';
}

// ═══════════════════════════════════════════════════════════════════════════
// Droplet Factory — creates visuals that respond to simulation parameters
// ═══════════════════════════════════════════════════════════════════════════

/** Number of visible droplets per stream, derived from the flow rate (1-15 → 5-18 droplets) */
function computeDropletCount(flowRate) {
  return Math.max(4, Math.min(18, Math.round(4 + flowRate * 0.93)));
}

/** Visual fall speed (px/s) derived from the flow rate (1-15 → 85-220 px/s) */
function computeVisualSpeed(flowRate) {
  return 70 + flowRate * 10;
}

/** Create droplets for both streams with param-dependent count and size */
function createDroplets(flowRate, dropVolume) {
  const w = _view.w;
  const h = _view.h;
  const lx = (f) => f * w;
  const ringY = LAYOUT.leftRing.y * h;
  const bucketY = LAYOUT.leftBucket.y * h;
  const streamTop = ringY - 22;
  const streamBottom = bucketY - 25;
  const range = streamBottom - streamTop;
  const count = computeDropletCount(flowRate);

  const drops = [];
  const make = (startX) => {
    for (let i = 0; i < count; i++) {
      const d = new Droplet(startX, dropVolume);
      d.progress = count > 1 ? i / (count - 1) : 0.5;
      d.y = streamTop + d.progress * range;
      drops.push(d);
    }
  };
  make(lx(LAYOUT.leftStream.x));
  make(lx(LAYOUT.rightStream.x));
  return { drops, count };
}

// ═══════════════════════════════════════════════════════════════════════════
// Main Component
// ═══════════════════════════════════════════════════════════════════════════

export default function SimulationCanvas({ params, resetSignal, glowClass = '', pauseClass = '', soundEnabled = true }) {
  const canvasRef = useRef(null);
  const engineRef = useRef(new PhysicsEngine());
  const particlesRef = useRef([]);
  const splashesRef = useRef([]);
  const ionsRef = useRef([]);
  const dropletsRef = useRef(null);
  const dropletsPerStreamRef = useRef(10);
  const paramsRef = useRef(params);
  const animRef = useRef(null);
  const chartHistoryRef = useRef([]);
  const flashRef = useRef({ active: false, intensity: 0, decay: 0, expansion: 0 });
  const lastSparkRef = useRef(false);
  const timeRef = useRef(0);
  const soundRef = useRef(null);

  paramsRef.current = params;

  // Helper to ensure droplets exist and match current params
  const ensureDroplets = (flowRate, dropVolume) => {
    if (!dropletsRef.current) {
      const { drops, count } = createDroplets(flowRate, dropVolume);
      dropletsRef.current = drops;
      dropletsPerStreamRef.current = count;
    }
  };

  // Initialize droplets on mount
  if (!dropletsRef.current) {
    ensureDroplets(params.flowRate, params.dropVolume);
  }

  // Handle reset
  useEffect(() => {
    if (resetSignal > 0) {
      engineRef.current.reset();
      particlesRef.current = [];
      splashesRef.current = [];
      ionsRef.current = [];
      chartHistoryRef.current = [];
      flashRef.current = { active: false, intensity: 0, decay: 0, expansion: 0 };
      lastSparkRef.current = false;
    }
  }, [resetSignal]);

  // Initialize spark sound engine
  useEffect(() => {
    soundRef.current = new SparkSoundEngine();
    return () => {
      if (soundRef.current) soundRef.current.dispose();
    };
  }, []);

  useEffect(() => {
    if (soundRef.current) {
      soundRef.current.enabled = soundEnabled;
    }
  }, [soundEnabled]);

  // Spawn ambient ions around charged components
  const spawnIons = (engine, time) => {
    const ions = ionsRef.current;
    const charge = (Math.abs(engine.V1) + Math.abs(engine.V2)) / (2 * MAX_VOLTAGE_KV);
    if (charge < 0.2 || ions.length > 30) return;

    const w = _view.w;
    const h = _view.h;
    const lStreamX = w * LAYOUT.leftStream.x;
    const rStreamX = w * LAYOUT.rightStream.x;
    const ringY = h * LAYOUT.leftRing.y;
    const bucketY = h * LAYOUT.leftBucket.y;
    const rodY = h * LAYOUT.leftRod.y;

    const sources = [
      { x: lStreamX, y: ringY, v: engine.V1 },
      { x: rStreamX, y: ringY, v: engine.V2 },
      { x: lStreamX, y: bucketY, v: engine.V1 },
      { x: rStreamX, y: bucketY, v: engine.V2 },
      { x: lStreamX - 12, y: rodY + 2, v: (engine.V1 + engine.V2) / 2 },
      { x: rStreamX + 12, y: rodY + 2, v: (engine.V1 + engine.V2) / 2 },
    ];

    for (const src of sources) {
      const srcNorm = Math.abs(src.v) / MAX_VOLTAGE_KV;
      if (srcNorm > 0.3 && Math.random() < 0.03 * srcNorm) {
        const color = src.v >= 0 ? COLORS.positiveCharge : COLORS.negativeCharge;
        ions.push(new IonParticle(src.x, src.y, color));
      }
    }

    for (let i = ions.length - 1; i >= 0; i--) {
      ions[i].update(1 / 60);
      if (ions[i].life <= 0) ions.splice(i, 1);
    }
  };

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;

    // Track droplet-recreation inputs so the resize handler below can remap
    // droplets to the new pixel space without fighting the flow/drop-volume
    // recreation logic further down.
    let lastDropletFlowRate = params.flowRate;
    let lastDropletDropVol = params.dropVolume;

    // Scale the backing store to the rendered size so the apparatus fills the
    // enlarged canvas area crisply. Every coord in the renderer uses _view.w /
    // _view.h, so it scales proportionally with the container.
    const fitCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      _view.w = Math.max(1, rect.width);
      _view.h = Math.max(1, rect.height);
      canvas.width = Math.round(_view.w * dpr);
      canvas.height = Math.round(_view.h * dpr);
      if (typeof ctx.setTransform === 'function') ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { drops, count } = createDroplets(lastDropletFlowRate, lastDropletDropVol);
      dropletsRef.current = drops;
      dropletsPerStreamRef.current = count;
    };
    fitCanvas();
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(fitCanvas);
      resizeObserver.observe(canvas);
    }

    if (typeof ctx.imageSmoothingEnabled !== 'undefined') {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }

    let lastTime = performance.now();
    let chartTimer = 0;
    let voltageTimer = 0;
    let lastPolarity = null;

    const loop = (now) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      timeRef.current += dt;

      const engine = engineRef.current;
      const particles = particlesRef.current;
      const splashes = splashesRef.current;
      const p = paramsRef.current;

      engine.setParams({
        flowRate: p.flowRate,
        dropVolume: p.dropVolume,
        gapDistance: p.gapDistance,
        bucketCapacitance: p.bucketCapacitance,
        leakConductance: p.leakConductance,
        inductionFactor: p.inductionFactor,
        speedMultiplier: p.speedMultiplier,
        paused: p.paused,
      });
      engine.step(dt);

      // Recreate droplets if flow rate or drop volume changed significantly
      const flowRateChanged = Math.abs(p.flowRate - lastDropletFlowRate) > 0.4;
      const dropVolChanged = p.dropVolume !== lastDropletDropVol;
      if (flowRateChanged || dropVolChanged) {
        const { drops, count } = createDroplets(p.flowRate, p.dropVolume);
        dropletsRef.current = drops;
        dropletsPerStreamRef.current = count;
        lastDropletFlowRate = p.flowRate;
        lastDropletDropVol = p.dropVolume;
      }

      const droplets = dropletsRef.current;
      const perStreamCount = dropletsPerStreamRef.current;

      // Polarity dispatch
      const polarity = engine.getDominantPolarity();
      if (polarity !== lastPolarity) {
        lastPolarity = polarity;
        window.dispatchEvent(new CustomEvent('kelvin-polarity', {
          detail: polarity > 0 ? 'pos' : 'neg'
        }));
      }

      // Spark detection
      if (engine.sparkActive && !lastSparkRef.current) {
        flashRef.current = { active: true, intensity: 1.0, decay: 0, expansion: 0 };
        if (soundRef.current) {
          soundRef.current.play(Math.min(1, engine.getVoltageDiff() / MAX_VOLTAGE_KV));
        }
      }
      lastSparkRef.current = engine.sparkActive;

      if (flashRef.current.active) {
        flashRef.current.expansion += dt * 3;
        if (!engine.sparkActive) {
          flashRef.current.intensity *= 0.85;
          if (flashRef.current.intensity < 0.01) flashRef.current.active = false;
        }
      }

      chartTimer += dt;
      if (chartTimer > 0.08) {
        chartTimer = 0;
        const hist = chartHistoryRef.current;
        hist.push([engine.V1, engine.V2]);
        if (hist.length > CHART_HISTORY_LENGTH) hist.shift();
      }

      voltageTimer += dt;
      if (voltageTimer > 0.15) {
        voltageTimer = 0;
        const charge = (Math.abs(engine.V1) + Math.abs(engine.V2)) / (2 * MAX_VOLTAGE_KV);
        window.dispatchEvent(new CustomEvent('kelvin-voltage', { detail: charge }));
        window.dispatchEvent(new CustomEvent('kelvin-measurements', {
          detail: engine.getMeasurements()
        }));
      }

      // Spawn splashes
      const streamBottom = LAYOUT.leftBucket.y * CANVAS_HEIGHT - 25;
      for (let i = 0; i < droplets.length; i++) {
        const d = droplets[i];
        if (d.progress > 0.95 && Math.random() < 0.15) {
          const isLeft = i < perStreamCount;
          const charge = isLeft ? engine.V1 : engine.V2;
          const color = charge > 0 ? COLORS.positiveCharge : COLORS.negativeCharge;
          splashes.push(new SplashParticle(
            d.x, streamBottom,
            Math.abs(charge) / MAX_VOLTAGE_KV > 0.1 ? color : COLORS.water
          ));
        }
      }

      spawnIons(engine, timeRef.current);

      const visualSpeed = computeVisualSpeed(p.flowRate);
      drawFrame(ctx, engine, droplets, particles, splashes, ionsRef.current, dt,
        chartHistoryRef.current, timeRef.current, flashRef.current,
        visualSpeed, p.speedMultiplier, perStreamCount);
      animRef.current = requestAnimationFrame(loop);
    };

    animRef.current = requestAnimationFrame(loop);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, []);

  const classNames = ['canvas-sim', glowClass, pauseClass].filter(Boolean).join(' ');

  return (
    <canvas
      ref={canvasRef}
      className={classNames}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        aspectRatio: 'auto',
        borderRadius: 12,
        border: '1px solid var(--canvas-border-color, rgba(80,100,180,0.25))',
        boxShadow: '0 0 var(--canvas-neon-glow, 0px transparent)',
      }}
    />
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Scientific detail helpers — richer, more instrument-like apparatus
// ═══════════════════════════════════════════════════════════════════════════

/** Leader-line callout label for a labelled apparatus component */
function drawCallout(ctx, ax, ay, lx, ly, text, sub, align) {
  ctx.save();
  ctx.strokeStyle = 'rgba(120,150,220,0.32)';
  ctx.lineWidth = 0.5;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(lx, ly);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(120,150,220,0.6)';
  ctx.beginPath();
  ctx.arc(ax, ay, 1.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.font = '6.5px monospace';
  ctx.fillStyle = COLORS.textSecondary;
  ctx.fillText(text, lx, ly - (sub ? 3.5 : 0));
  if (sub) {
    ctx.font = '5px monospace';
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText(sub, lx, ly + 3.5);
  }
  ctx.restore();
}

/** Induction-ring coil windings + polarity badge (more detailed machine) */
function drawInductionCoil(ctx, cx, cy, rx, ry, charge) {
  const isPos = charge >= 0;
  const clr = isPos ? COLORS.positiveCharge : COLORS.negativeCharge;
  ctx.save();
  // Winding turns around the ring circumference
  ctx.strokeStyle = 'rgba(200,165,95,0.55)';
  ctx.lineWidth = 0.5;
  const turns = 12;
  for (let i = 0; i < turns; i++) {
    const a = (i / turns) * Math.PI * 2;
    const wx = cx + Math.cos(a) * (rx + 3);
    const wy = cy + Math.sin(a) * (ry + 1.6);
    ctx.beginPath();
    ctx.arc(wx, wy, 1.1, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Polarity badge above the ring
  ctx.fillStyle = clr;
  ctx.font = 'bold 9px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isPos ? '⊕' : '⊖', cx, cy - ry - 9);
  ctx.restore();
}

/** Equipotential contours across the sphere-gap electrode pair */
function drawEquipotentialArcs(ctx, x1, y1, x2, y2, intensity, time) {
  if (intensity < 0.04) return;
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  const count = Math.min(6, 2 + Math.floor(intensity * 5));
  ctx.save();
  ctx.globalAlpha = Math.min(0.55, 0.12 + intensity * 0.4);
  for (let i = 1; i <= count; i++) {
    const r = 6 * i + intensity * 4 + Math.sin(time * 2 + i) * 0.6;
    ctx.strokeStyle = i % 2 ? 'rgba(110,150,255,0.55)' : 'rgba(255,150,80,0.5)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.arc(midX, midY, r, Math.PI * 0.12, Math.PI * 0.88);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(midX, midY, r, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  }
  ctx.restore();
}

/** Vertical kV magnitude scale ruler on the left margin */
function drawVoltageScaleRuler(ctx, x, topY, bottomY, maxKV, v1, v2) {
  ctx.save();
  const ticks = 8;
  ctx.strokeStyle = 'rgba(120,150,220,0.25)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(x, topY);
  ctx.lineTo(x, bottomY);
  ctx.stroke();
  ctx.font = '5px monospace';
  ctx.fillStyle = COLORS.textMuted;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= ticks; i++) {
    const t = i / ticks;
    const y = topY + (bottomY - topY) * t;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4, y);
    ctx.stroke();
    ctx.fillText(`${(maxKV * (1 - t)).toFixed(0)}`, x + 7, y);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('kV', x + 2, topY - 3);

  // Magnitude indicator triangles for each bucket
  const drawMarker = (v, color) => {
    const mag = Math.min(1, Math.abs(v) / maxKV);
    const y = bottomY - (bottomY - topY) * mag;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 3, y);
    ctx.lineTo(x - 7, y - 3);
    ctx.lineTo(x - 7, y + 3);
    ctx.closePath();
    ctx.fill();
  };
  drawMarker(v1, COLORS.positiveCharge);
  drawMarker(v2, COLORS.negativeCharge);
  ctx.restore();
}

/** Direction arrow midway along a wire (shows charge-flow direction) */
function drawCrossWireArrow(ctx, x1, y1, x2, y2) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const size = 4;
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(ang);
  ctx.fillStyle = 'rgba(238,136,68,0.85)';
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size, -size * 0.7);
  ctx.lineTo(-size, size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ═══════════════════════════════════════════════════════════════════════════
// Main Frame Renderer
// ═══════════════════════════════════════════════════════════════════════════

function drawFrame(ctx, engine, droplets, particles, splashes, ions, dt, chartHistory, time, flash, visualSpeed, speedMultiplier, perStreamCount) {
    const w = _view.w;
    const h = _view.h;
    const s = (f) => f * w;
  const sy = (f) => f * h;

  const V1 = engine.V1;
  const V2 = engine.V2;
  const diff = engine.getVoltageDiff();
  const meas = engine.getMeasurements();

  const resX = s(LAYOUT.reservoir.x);
  const resY = sy(LAYOUT.reservoir.y);
  const lNozX = s(LAYOUT.leftNozzle.x);
  const rNozX = s(LAYOUT.rightNozzle.x);
  const lStreamX = s(LAYOUT.leftStream.x);
  const rStreamX = s(LAYOUT.rightStream.x);
  const ringY = sy(LAYOUT.leftRing.y);
  const bucketY = sy(LAYOUT.leftBucket.y);
  const rodY = sy(LAYOUT.leftRod.y);
  const baseY = sy(LAYOUT.supportBase.y);
  const tableY = sy(LAYOUT.table.y);

  const streamTop = ringY - 22;
  const streamBottom = bucketY - 25;
  const totalCharge = (Math.abs(V1) + Math.abs(V2)) / (2 * MAX_VOLTAGE_KV);

  const norm1 = Math.abs(V1) / MAX_VOLTAGE_KV;
  const norm2 = Math.abs(V2) / MAX_VOLTAGE_KV;
  const rodCharge = (norm1 + norm2) / 2;

  // ── Background ──────────────────────────────────────────────────────────
  const bg = ctx.createRadialGradient(w / 2, h * 0.3, 80, w / 2, h * 0.3, w * 0.8);
  bg.addColorStop(0, totalCharge > 0.3 ? '#141038' : '#0e0c22');
  bg.addColorStop(0.5, '#080718');
  bg.addColorStop(1, '#04030c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // ── Scientific grid overlay ─────────────────────────────────────────────
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 0.4;
  for (let x = 0; x < w; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y < h; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  // ── Mahogany Base ───────────────────────────────────────────────────────
  const baseTop = baseY - 6;
  const baseH = h - baseTop;
  drawMahoganyBase(ctx, 4, baseTop, w - 8, baseH, time);

  // ── Glass Support Pillars ──────────────────────────────────────────────
  // Two pillars per side: front and back
  const pillarW = 10;
  const pillarH = baseTop - bucketY - 16;
  const pillarTop = bucketY + 16;

  // Left front and back pillars
  drawGlassPillar(ctx, lStreamX - 18, pillarTop, pillarW, pillarH);
  drawGlassPillar(ctx, lStreamX + 8, pillarTop, pillarW, pillarH);
  // Right front and back pillars
  drawGlassPillar(ctx, rStreamX - 18, pillarTop, pillarW, pillarH);
  drawGlassPillar(ctx, rStreamX + 8, pillarTop, pillarW, pillarH);

  // ── Corona discharges (behind everything) ──────────────────────────────
  drawCoronaDischarge(ctx, lStreamX, ringY, 22, V1, time, MAX_VOLTAGE_KV);
  drawCoronaDischarge(ctx, rStreamX, ringY, 22, V2, time, MAX_VOLTAGE_KV);
  drawCoronaDischarge(ctx, lStreamX, bucketY, 30, V1, time, MAX_VOLTAGE_KV);
  drawCoronaDischarge(ctx, rStreamX, bucketY, 30, V2, time, MAX_VOLTAGE_KV);
  if (rodCharge > 0.3) {
    drawCoronaDischarge(ctx, lStreamX - 12, rodY + 2, 8, diff / 2, time, MAX_VOLTAGE_KV);
    drawCoronaDischarge(ctx, rStreamX + 12, rodY + 2, 8, diff / 2, time, MAX_VOLTAGE_KV);
  }

  // ── Pre-spark leaders (visible just before breakdown) ──────────────────
  if (diff > meas.breakdownVoltage * 0.85 && !engine.sparkActive) {
    drawSparkLeaders(ctx, lStreamX - 12, rodY + 2, rStreamX + 12, rodY + 2,
      (diff - meas.breakdownVoltage * 0.85) / (meas.breakdownVoltage * 0.15), time);
  }

  // ── Cross-wiring (copper wires behind the apparatus) ───────────────────
  // Left ring → Right bucket (through ring connector)
  const ringConnY = ringY - 15;
  drawCopperWire(ctx, lStreamX, ringConnY, rStreamX, bucketY - 35, 8);
  // Right ring → Left bucket
  drawCopperWire(ctx, rStreamX, ringConnY, lStreamX, bucketY - 35, 8);

  // Terminals on rings
  drawTerminalPost(ctx, lStreamX, ringConnY);
  drawTerminalPost(ctx, rStreamX, ringConnY);
  // Terminals on buckets
  drawTerminalPost(ctx, rStreamX, bucketY - 35, '→RIGHT');
  drawTerminalPost(ctx, lStreamX, bucketY - 35, '→LEFT');

  // ── Cross-wire labels ──────────────────────────────────────────────────
  ctx.fillStyle = COLORS.wireCross;
  ctx.globalAlpha = 0.35;
  ctx.font = '6px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('L RING → R BUCKET', (lStreamX + rStreamX) / 2 - 20, (ringConnY + bucketY - 35) / 2 - 5);
  ctx.fillText('R RING → L BUCKET', (rStreamX + lStreamX) / 2 + 20, (ringConnY + bucketY - 35) / 2 + 15);
  ctx.globalAlpha = 1;

  // Charge-flow direction arrows along each cross-wire (the feedback loop)
  drawCrossWireArrow(ctx, lStreamX, ringConnY, rStreamX, bucketY - 35);
  drawCrossWireArrow(ctx, rStreamX, ringConnY, lStreamX, bucketY - 35);

  // ── Electric field lines ────────────────────────────────────────────────
  drawFieldLines(ctx, lStreamX, ringY, rStreamX, bucketY, V1, V2, time);
  drawFieldLines(ctx, rStreamX, ringY, lStreamX, bucketY, V2, V1, time);

  // ── Water streams with deflection ───────────────────────────────────────
  const leftDeflect = engine.getStreamDeflection(0);
  const rightDeflect = engine.getStreamDeflection(1);

  // Stream body
  ctx.strokeStyle = COLORS.waterStream;
  ctx.lineWidth = 3;

  // Left stream
  ctx.beginPath();
  ctx.moveTo(lNozX, resY + 22);
  ctx.quadraticCurveTo(lNozX + leftDeflect * 0.3, (resY + 22 + streamTop) / 2,
    lStreamX + leftDeflect * 0.5, streamTop);
  ctx.stroke();

  // Right stream
  ctx.beginPath();
  ctx.moveTo(rNozX, resY + 22);
  ctx.quadraticCurveTo(rNozX + rightDeflect * 0.3, (resY + 22 + streamTop) / 2,
    rStreamX + rightDeflect * 0.5, streamTop);
  ctx.stroke();

  // ── Brass Nozzles ─────────────────────────────────────────────────────
  drawBrassNozzle(ctx, lNozX, resY + 22);
  drawBrassNozzle(ctx, rNozX, resY + 22);

  // ── Induction Cylinders ──────────────────────────────────────────────────
  drawInductionCylinder(ctx, lStreamX, ringY, 22, 13, V1, norm1, time);
  drawInductionCylinder(ctx, rStreamX, ringY, 22, 13, V2, norm2, time);
  drawInductionCoil(ctx, lStreamX, ringY, 22, 13, V1);
  drawInductionCoil(ctx, rStreamX, ringY, 22, 13, V2);

  // ── Droplets ────────────────────────────────────────────────────────────
  const leftChargeClr = V1 > 0 ? COLORS.positiveCharge : COLORS.negativeCharge;
  const rightChargeClr = V2 > 0 ? COLORS.positiveCharge : COLORS.negativeCharge;

  for (let i = 0; i < droplets.length; i++) {
    const d = droplets[i];
    const isLeft = i < perStreamCount;
    const charge = isLeft ? V1 : V2;
    const magnitude = Math.abs(charge) / MAX_VOLTAGE_KV;
    const deflect = isLeft ? leftDeflect : rightDeflect;

    d.update(dt, streamTop, streamBottom, magnitude, visualSpeed, speedMultiplier);
    // Stream deflection + droplet fanning at high charge
    const fanAmount = isLeft ? norm1 * 1.5 : norm2 * 1.5;
    const fanOffset = (Math.random() - 0.5) * fanAmount;
    d.x = d.startX + deflect * 0.5 + fanOffset
      + Math.sin(d.progress * 18 + d.timeOffset) * 1.2
      + Math.sin(d.wobblePhase) * 0.4;
    d.draw(ctx, isLeft ? leftChargeClr : rightChargeClr, magnitude);
  }

  // ── Collection Buckets ──────────────────────────────────────────────────
  const bW = 50;
  const bH = 70;
  drawBrassBucket(ctx, lStreamX, bucketY, bW, bH, V1, time);
  drawBrassBucket(ctx, rStreamX, bucketY, bW, bH, V2, time);

  // ── Faint caustics where droplets land on the bucket rims ───────────────
  for (let i = 0; i < droplets.length; i++) {
    const d = droplets[i];
    if (d.progress <= 0.85) continue;
    const bx = (i < perStreamCount) ? lStreamX : rStreamX;
    const rimY = bucketY - bH / 2 + 3;
    const ca = 0.05 * (1 - (d.progress - 0.85) / 0.15);
    const cr = 9 * d.radius;
    const cg = ctx.createRadialGradient(bx, rimY, 0, bx, rimY, cr);
    cg.addColorStop(0, `rgba(${RGB.white}, ${ca})`);
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(bx, rimY, cr, cr * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── Discharge Rods with Ball Electrodes ─────────────────────────────────
  const leftRodX = s(LAYOUT.leftRod.x);
  const rightRodX = s(LAYOUT.rightRod.x);

  // Rod stems
  ctx.strokeStyle = COLORS.rod;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(leftRodX, rodY - 14);
  ctx.lineTo(leftRodX - 12, rodY + 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(rightRodX, rodY - 14);
  ctx.lineTo(rightRodX + 12, rodY + 2);
  ctx.stroke();

  // Ball electrodes
  const ballR = 7;
  drawBallElectrode(ctx, leftRodX - 12, rodY + 2, ballR, diff, rodCharge, time);
  drawBallElectrode(ctx, rightRodX + 12, rodY + 2, ballR, diff, rodCharge, time);

  // Gap dimension annotation
  const leftBallX = leftRodX - 12;
  const rightBallX = rightRodX + 12;
  const gapPx = rightBallX - leftBallX;
  ctx.strokeStyle = 'rgba(100,130,220,0.15)';
  ctx.lineWidth = 0.8;
  ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(leftBallX, rodY + ballR + 6);
  ctx.lineTo(rightBallX, rodY + ballR + 6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.textMuted;
  ctx.font = '7px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(`gap: ${meas.gapDistance.toFixed(1)} ${UNITS.gap}`, (leftBallX + rightBallX) / 2, rodY + ballR + 8);

  // Equipotential contours across the sphere gap
  drawEquipotentialArcs(ctx, leftBallX, rodY + 2, rightBallX, rodY + 2, rodCharge, time);

  // Spark gap adjustment arrows
  if (rodCharge < 0.3) {
    ctx.fillStyle = 'rgba(100,130,220,0.1)';
    ctx.font = '12px sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    ctx.fillText('⟷', (leftBallX + rightBallX) / 2, rodY + ballR + 20);
    ctx.font = '6px monospace';
    ctx.fillStyle = 'rgba(100,130,220,0.15)';
    ctx.fillText('ADJUST GAP', (leftBallX + rightBallX) / 2, rodY + ballR + 32);
  }

  // ── Spark discharge ─────────────────────────────────────────────────────
  if (engine.sparkActive) {
    const intensity = engine.sparkIntensity;
    const sx1 = leftBallX, sy1 = rodY + 2;
    const sx2 = rightBallX, sy2 = rodY + 2;

    drawLightningBolt(ctx, sx1, sy1, sx2, sy2, intensity);

    const mx = (sx1 + sx2) / 2, my = (sy1 + sy2) / 2;

    // Flash illumination
    const flash1 = ctx.createRadialGradient(mx, my, 0, mx, my, 100 * intensity);
    flash1.addColorStop(0, `rgba(255,255,220,${0.35 * intensity})`);
    flash1.addColorStop(0.2, `rgba(255,255,180,${0.15 * intensity})`);
    flash1.addColorStop(0.5, `rgba(200,200,120,${0.05 * intensity})`);
    flash1.addColorStop(1, 'rgba(255,255,200,0)');
    ctx.fillStyle = flash1;
    ctx.beginPath(); ctx.arc(mx, my, 100 * intensity, 0, Math.PI * 2); ctx.fill();

    const flash2 = ctx.createRadialGradient(mx, my, 0, mx, my, 30 * intensity);
    flash2.addColorStop(0, `rgba(255,255,255,${0.6 * intensity})`);
    flash2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = flash2;
    ctx.beginPath(); ctx.arc(mx, my, 30 * intensity, 0, Math.PI * 2); ctx.fill();

    // Spark particles
    if (Math.random() < 0.6) {
      const count = 2 + Math.floor(Math.random() * 5);
      for (let i = 0; i < count; i++) {
        particles.push(new SparkParticle(sx1 + Math.random() * (sx2 - sx1),
          sy1 + (Math.random() - 0.5) * 8));
      }
    }
  }

  // ── Screen flash overlay ──────────────────────────────────────────────
  if (flash.active && flash.intensity > 0.01) {
    const fi = flash.intensity * 0.12;
    const expand = flash.expansion || 0;
    const flashGrad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.7 * Math.min(1, expand));
    flashGrad.addColorStop(0, `rgba(255,255,240,${fi * 0.8})`);
    flashGrad.addColorStop(0.3, `rgba(255,255,240,${fi * 0.4})`);
    flashGrad.addColorStop(1, 'rgba(255,255,240,0)');
    ctx.fillStyle = flashGrad;
    ctx.fillRect(0, 0, w, h);
  }

  // ── Spark particles ─────────────────────────────────────────────────────
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.update(dt);
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.draw(ctx);
  }

  // ── Splash particles ────────────────────────────────────────────────────
  for (let i = splashes.length - 1; i >= 0; i--) {
    const sp = splashes[i];
    sp.update(dt);
    if (sp.life <= 0) { splashes.splice(i, 1); continue; }
    sp.draw(ctx);
  }

  // ── Ambient ion particles ──────────────────────────────────────────────
  for (let i = 0; i < ions.length; i++) {
    ions[i].draw(ctx, totalCharge);
  }

  // ── Reservoir ───────────────────────────────────────────────────────────
  const resW = 140, resH = 24;
  drawReservoir(ctx, resX, resY, resW, resH, time);

  ctx.fillStyle = COLORS.textMuted;
  ctx.font = '7px monospace';
  ctx.textBaseline = 'top';
  ctx.fillText(`${meas.flowRate.toFixed(1)} ${UNITS.flowRate}  |  ${meas.dropRate.toFixed(1)} Hz`, resX, resY + resH / 2 + 2);

  // ═══════════════════════════════════════════════════════════════════════
  // Scientific Instrumentation Overlays
  // ═══════════════════════════════════════════════════════════════════════

  const vmY = bucketY + bH / 2 + 55;
  drawDigitalVoltmeter(ctx, lStreamX, vmY, V1, 'CH1 — LEFT BUCKET', V1 >= 0 ? '⊕ POS' : '⊖ NEG');
  drawDigitalVoltmeter(ctx, rStreamX, vmY, V2, 'CH2 — RIGHT BUCKET', V2 >= 0 ? '⊕ POS' : '⊖ NEG');

  const scopeX = 130;
  const scopeY = h - 100;
  const scopeW = w - 260;
  const scopeH = 55;
  drawOscilloscope(ctx, scopeX, scopeY, scopeW, scopeH, chartHistory, MAX_VOLTAGE_KV);

  const fieldMeterX = (leftRodX - 12 + rightRodX + 12) / 2 - 30;
  const fieldMeterY = rodY + ballR + 46;
  drawFieldStrengthMeter(ctx, fieldMeterX, fieldMeterY, meas.fieldStrength, 30);

  // ── Vertical kV scale ruler (left margin) ──────────────────────────────
  drawVoltageScaleRuler(ctx, 14, resY + 28, h - 130, MAX_VOLTAGE_KV, V1, V2);

  // ── Component callouts (scientific apparatus diagram) ──────────────────
  const callLX = lStreamX - 100;
  const callRX = rStreamX + 100;
  // Left column
  drawCallout(ctx, lNozX, resY + 22, callLX, resY + 22, 'BRASS NOZZLE L', null, 'right');
  drawCallout(ctx, lStreamX, ringY, callLX, ringY - 4, 'INDUCTION RING L', 'V_ring = V₂', 'right');
  drawCallout(ctx, lStreamX, bucketY, callLX, bucketY + 6, 'COLLECTION BUCKET L', 'V₁', 'right');
  drawCallout(ctx, leftBallX, rodY + 2, callLX, rodY - 4, 'SPHERE ELECTRODE L', `d=${meas.gapDistance.toFixed(1)} mm`, 'right');
  drawCallout(ctx, lStreamX - 18, pillarTop + 20, callLX, pillarTop + 20, 'GLASS INSULATOR', null, 'right');
  // Right column
  drawCallout(ctx, rNozX, resY + 22, callRX, resY + 22, 'BRASS NOZZLE R', null, 'left');
  drawCallout(ctx, rStreamX, ringY, callRX, ringY - 4, 'INDUCTION RING R', 'V_ring = V₁', 'left');
  drawCallout(ctx, rStreamX, bucketY, callRX, bucketY + 6, 'COLLECTION BUCKET R', 'V₂', 'left');
  drawCallout(ctx, rightBallX, rodY + 2, callRX, rodY - 4, 'SPHERE ELECTRODE R', `d=${meas.gapDistance.toFixed(1)} mm`, 'left');
  drawCallout(ctx, rStreamX + 8, pillarTop + 20, callRX, pillarTop + 20, 'GLASS INSULATOR', null, 'left');

  // ── Governing-relation annotations ─────────────────────────────────────
  const eqY = (resY + ringY) / 2;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '6.5px monospace';
  ctx.fillStyle = COLORS.textMuted;
  ctx.fillText('q = k·4π·ε₀·r·V_ring', w / 2, eqY - 5);
  ctx.fillStyle = 'rgba(255,150,80,0.55)';
  ctx.fillText('V_brk = E_brk · d_gap', w / 2, eqY + 5);
  ctx.restore();

  // High voltage warning indicator
  if (rodCharge > 0.5) {
    const pulse = Math.sin(time * 4) * 0.3 + 0.7;
    ctx.fillStyle = `rgba(255, 60, 40, ${0.08 * pulse})`;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(255, 60, 40, ${0.6 * pulse})`;
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('HIGH VOLTAGE', w / 2, 4);
  }

  // Status bar
  ctx.fillStyle = COLORS.textSecondary;
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';

  const statusParts = [
    `Cycle ${engine.cycleCount}`,
    `|ΔV| ${diff.toFixed(2)} ${UNITS.voltage}`,
    `Peak ${meas.peakVoltage.toFixed(1)} ${UNITS.voltage}`,
    `E ${meas.sparkEnergy.toFixed(2)} ${UNITS.energy}`,
    `f ${meas.sparkRate.toFixed(2)} Hz`,
  ];
  if (engine.sparkActive) statusParts.push('DISCHARGE');
  if (engine.paused) statusParts.push('PAUSED');

  ctx.fillText(statusParts.join('  ·  '), w / 2, h - 4);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.font = '7px monospace';
  ctx.fillStyle = COLORS.textMuted;
  ctx.fillText(
    `Q_L=${meas.Q_left?.toExponential(2)}C  Q_R=${meas.Q_right?.toExponential(2)}C  ` +
    `V_brk=${meas.breakdownVoltage?.toFixed(1)} ${UNITS.voltage}  ` +
    `f=${meas.dropRate?.toFixed(1)} Hz  ` +
    `C_bucket=${meas.capacitance?.toFixed(1)} ${UNITS.capacitance}`,
    10, h - 4
  );
}
// ═══════════════════════════════════════════════════════════════════════════
