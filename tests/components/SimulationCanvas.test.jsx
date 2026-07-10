// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import SimulationCanvas from '../../src/components/SimulationCanvas.jsx';
import { DEFAULT_FLOW_RATE, DEFAULT_GAP_DISTANCE, DEFAULT_LEAK_CONDUCTANCE, DEFAULT_INDUCTION_FACTOR } from '../../src/engine/constants.js';

// Mock Canvas API methods used by the simulation
beforeEach(() => {
  const mockContext = {
    canvas: { width: 800, height: 600 },
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    lineCap: 'butt',
    setLineDash: vi.fn(),
    lineDashOffset: 0,
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    closePath: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 10 })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
    putImageData: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
  };

  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockContext);

  vi.spyOn(performance, 'now').mockReturnValue(0);

  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const id = setTimeout(() => cb(performance.now()), 16);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    clearTimeout(id);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const defaultParams = {
  flowRate: DEFAULT_FLOW_RATE,
  dropVolume: 14,
  gapDistance: DEFAULT_GAP_DISTANCE,
  bucketCapacitance: 15,
  leakConductance: DEFAULT_LEAK_CONDUCTANCE,
  inductionFactor: DEFAULT_INDUCTION_FACTOR,
  speedMultiplier: 1,
  paused: false,
};

describe('SimulationCanvas', () => {
  it('renders a canvas element', () => {
    const { container } = render(<SimulationCanvas params={defaultParams} resetSignal={0} />);
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeInTheDocument();
  });

  it('applies correct inline styles to the canvas', () => {
    const { container } = render(<SimulationCanvas params={defaultParams} resetSignal={0} />);
    const canvas = container.querySelector('canvas');
    expect(canvas.style.borderRadius).toBe('12px');
    expect(canvas.style.display).toBe('block');
  });

  it('starts animation loop on mount', () => {
    render(<SimulationCanvas params={defaultParams} resetSignal={0} />);
    expect(window.requestAnimationFrame).toHaveBeenCalled();
  });

  it('cancels animation loop on unmount', () => {
    const { unmount } = render(<SimulationCanvas params={defaultParams} resetSignal={0} />);
    unmount();
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
  });

  it('renders without crashing with a non-zero resetSignal', () => {
    const { container } = render(<SimulationCanvas params={defaultParams} resetSignal={5} />);
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeInTheDocument();
  });

  it('renders without crashing with extreme params', () => {
    const extremeParams = {
      ...defaultParams,
      flowRate: 15,
      inductionFactor: 0.08,
      speedMultiplier: 4,
    };
    expect(() => render(<SimulationCanvas params={extremeParams} resetSignal={0} />)).not.toThrow();
  });
});
