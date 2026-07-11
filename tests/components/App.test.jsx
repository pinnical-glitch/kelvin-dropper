// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React from 'react';
import App from '../../src/App.jsx';

describe('App', () => {
  let rafCount = 0;
  beforeAll(() => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      if (rafCount++ < 2) {
        cb(performance.now());
      }
      return rafCount;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    // Mock canvas context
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
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      arc: vi.fn(),
      arcTo: vi.fn(),
      ellipse: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      closePath: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      setTransform: vi.fn(),
      measureText: vi.fn(() => ({ width: 10 })),
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
      putImageData: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn(() => mockContext);
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the header with title', () => {
    render(<App />);
    expect(screen.getByText('Kelvin Dropper')).toBeInTheDocument();
    expect(screen.getAllByText('Andrew Fady').length).toBeGreaterThan(0);
  });

  it('shows the creator layer first in onboarding', () => {
    render(<App />);
    expect(screen.getByText('Creator')).toBeInTheDocument();
    expect(screen.getAllByText('Andrew Fady').length).toBeGreaterThan(0);
  });

  it('renders a canvas element for the simulation', () => {
    render(<App />);
    const canvas = document.querySelector('canvas');
    expect(canvas).toBeInTheDocument();
    expect(canvas).toHaveClass('canvas-sim');
  });

  it('renders the footer with attribution', () => {
    render(<App />);
    expect(screen.getByText(/Lord Kelvin's 1867/)).toBeInTheDocument();
  });

  it('renders the governing equations section', () => {
    render(<App />);
    expect(screen.getByText('GOVERNING EQUATIONS')).toBeInTheDocument();
  });

  it('renders without errors', () => {
    expect(() => render(<App />)).not.toThrow();
  });
});
