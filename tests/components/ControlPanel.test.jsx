// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import React from 'react';
import ControlPanel from '../../src/components/ControlPanel.jsx';
import { DEFAULT_FLOW_RATE, DEFAULT_GAP_DISTANCE, K_INDUCTION_DEFAULT, DEFAULT_PRESSURE, DEFAULT_HUMIDITY } from '../../src/engine/constants.js';

const defaultParams = {
  flowRate: DEFAULT_FLOW_RATE,
  dropVolume: 14,
  gapDistance: DEFAULT_GAP_DISTANCE,
  bucketCapacitance: 15,
  inductionFactor: K_INDUCTION_DEFAULT,
  pressure: DEFAULT_PRESSURE,
  humidity: DEFAULT_HUMIDITY,
  speedMultiplier: 1,
  paused: false,
};

describe('ControlPanel', () => {
  let onChange;
  let onReset;

  beforeEach(() => {
    onChange = vi.fn();
    onReset = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the title and all sections', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    expect(screen.getByText('Controls')).toBeInTheDocument();
    // Default tab is Params, click Metrics to see polarity
    fireEvent.click(screen.getByText('Metrics'));
    expect(screen.getByText('Polarity')).toBeInTheDocument();
    expect(screen.getByText('— RANDOM —')).toBeInTheDocument();
  });

  it('renders all slider controls with correct labels', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    expect(screen.getByText('Flow Rate')).toBeInTheDocument();
    expect(screen.getByText('Spark Gap')).toBeInTheDocument();
    expect(screen.getByText('Coupling (k_ind)')).toBeInTheDocument();
    expect(screen.getByText('Sim Speed')).toBeInTheDocument();
    expect(screen.getByText('Air Pressure')).toBeInTheDocument();
    expect(screen.getByText('Humidity')).toBeInTheDocument();
  });

  it('renders sliders with correct default values', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    const sliders = screen.getAllByRole('slider');
    expect(sliders).toHaveLength(8);
    const val = (i) => Number(sliders[i].value);
    expect(val(0)).toBe(DEFAULT_FLOW_RATE);
    expect(val(1)).toBe(DEFAULT_GAP_DISTANCE);
    expect(val(2)).toBe(K_INDUCTION_DEFAULT);
    expect(val(3)).toBe(1);
    expect(val(4)).toBe(14);
    expect(val(5)).toBe(15);
    expect(val(6)).toBe(DEFAULT_PRESSURE);
    expect(val(7)).toBeCloseTo(DEFAULT_HUMIDITY, 2);
  });

  it('shows display values for each slider', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    expect(screen.getByText(new RegExp(DEFAULT_FLOW_RATE.toFixed(1) + ' ' + 'mL'))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(DEFAULT_GAP_DISTANCE.toFixed(1) + ' mm'))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(K_INDUCTION_DEFAULT.toFixed(2) + ' η'))).toBeInTheDocument();
    expect(screen.getByText('14 μL')).toBeInTheDocument();
    expect(screen.getByText('15.0 pF')).toBeInTheDocument();
  });

  it('does not render duplicate Pause/Reset/Sound controls in the panel', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    expect(screen.queryByText('⏸ PAUSE')).not.toBeInTheDocument();
    expect(screen.queryByText('⚡ RESET')).not.toBeInTheDocument();
    expect(screen.queryByText('🔊')).not.toBeInTheDocument();
  });

  it('does not render a RESUME button when paused (controls live in top bar)', () => {
    render(<ControlPanel params={{ ...defaultParams, paused: true }} onChange={onChange} onReset={onReset} />);
    expect(screen.queryByText('▶ RESUME')).not.toBeInTheDocument();
  });

  it('does not render a keyboard-shortcuts card inside the Params tab', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    expect(screen.queryByText('⌨ Shortcuts')).not.toBeInTheDocument();
  });

  it('calls onChange when Flow Rate slider is adjusted', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    const sliders = screen.getAllByRole('slider');
    fireEvent.change(sliders[0], { target: { value: '10' } });
    expect(onChange).toHaveBeenCalledWith({ ...defaultParams, flowRate: 10 });
  });

  it('displays polarity as POSITIVE when custom event fires with "pos"', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    // Click Metrics tab to see polarity indicator
    fireEvent.click(screen.getByText('Metrics'));
    expect(screen.getByText('— RANDOM —')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent('kelvin-polarity', { detail: 'pos' }));
    });
    expect(screen.getByText('⊕ POSITIVE')).toBeInTheDocument();
  });

  it('displays polarity as NEGATIVE when custom event fires with "neg"', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    // Click Metrics tab to see polarity indicator
    fireEvent.click(screen.getByText('Metrics'));
    expect(screen.getByText('— RANDOM —')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent('kelvin-polarity', { detail: 'neg' }));
    });
    expect(screen.getByText('⊖ NEGATIVE')).toBeInTheDocument();
  });

  it('shows the physics section', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    // Click Circuit tab to see physics section
    fireEvent.click(screen.getByText('Circuit'));
    expect(screen.getByText(/Physics/)).toBeInTheDocument();
  });

  it('renders sliders with correct min/max attributes', () => {
    render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    const sliders = screen.getAllByRole('slider');
    expect(sliders[0]).toHaveAttribute('min', '1');
    expect(sliders[0]).toHaveAttribute('max', '15');
    expect(sliders[1]).toHaveAttribute('min', '1.5');
    expect(sliders[1]).toHaveAttribute('max', '12');
    expect(sliders[2]).toHaveAttribute('min', '0.5');
    expect(sliders[2]).toHaveAttribute('max', '12');
    expect(sliders[4]).toHaveAttribute('min', '4');
    expect(sliders[4]).toHaveAttribute('max', '30');
    expect(sliders[5]).toHaveAttribute('min', '3');
    expect(sliders[5]).toHaveAttribute('max', '40');
  });

  it('cleans up event listener on unmount', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('kelvin-polarity', expect.any(Function));
    removeSpy.mockRestore();
  });

  it('renders with correct CSS classes for animations', () => {
    const { container } = render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    const panel = container.querySelector('.control-panel');
    expect(panel).toBeInTheDocument();
    expect(panel.querySelector('.control-item')).toBeInTheDocument();
    // Click Metrics tab to see polarity badge
    fireEvent.click(screen.getByText('Metrics'));
    expect(container.querySelector('.polarity-badge')).toBeInTheDocument();
  });

  it('applies stagger entrance delays via data attributes', () => {
    const { container } = render(<ControlPanel params={defaultParams} onChange={onChange} onReset={onReset} />);
    const items = container.querySelectorAll('.control-item[data-entrance-delay]');
    expect(items.length).toBe(8);
    expect(items[0].getAttribute('data-entrance-delay')).toBe('0');
    expect(items[5].getAttribute('data-entrance-delay')).toBe('5');
    expect(items[6].getAttribute('data-entrance-delay')).toBe('6');
    expect(items[7].getAttribute('data-entrance-delay')).toBe('7');
  });
});
