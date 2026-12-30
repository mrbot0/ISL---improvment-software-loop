import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Tips from './Tips.jsx';

const wait = (ms) => act(() => { vi.advanceTimersByTime(ms); });
const over = (el, pointerType = 'mouse') => { const e = new MouseEvent('pointerover', { bubbles: true }); Object.defineProperty(e, 'pointerType', { value: pointerType }); act(() => { el.dispatchEvent(e); }); };
const press = (el, type, pointerType) => { const e = new MouseEvent(type, { bubbles: true }); Object.defineProperty(e, 'pointerType', { value: pointerType }); act(() => { el.dispatchEvent(e); }); };
const tip = () => screen.queryByRole('tooltip')?.textContent ?? null;

function show(page) { render(<>{page}<Tips /></>); }
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('what a control does', () => {
  it('is said to the pointer that stays, once, and the title of the browser does not come too', () => {
    show(<><button type="button" title="Starts everything again"><i data-testid="in">Again</i></button><p>Elsewhere</p></>);
    const button = screen.getByRole('button');
    over(screen.getByTestId('in'));
    expect(tip()).toBeNull();
    wait(400);
    expect(tip()).toBe('Starts everything again');
    expect(button.hasAttribute('title')).toBe(false);
    expect(button).toHaveAccessibleDescription('Starts everything again');
    over(screen.getByText('Elsewhere'));
    expect(tip()).toBeNull();
    expect([button.title, button.hasAttribute('aria-describedby')]).toEqual(['Starts everything again', false]);
  });

  it('is said to who comes with the keyboard, at once, also of a control whose only name it is', () => {
    show(<button type="button" title="Close"><svg /></button>);
    const button = screen.getByRole('button', { name: 'Close' });
    button.matches = (s) => s === ':focus-visible' || Element.prototype.matches.call(button, s);
    fireEvent.focusIn(button);
    expect(tip()).toBe('Close');
    expect(button).toHaveAccessibleName('Close'); // still
    fireEvent.focusOut(button);
    expect([tip(), button.title, button.hasAttribute('aria-label')]).toEqual([null, 'Close', false]);
  });

  it('is said to a finger that stays, and not to one that passes', () => {
    show(<button type="button" title="Starts everything again">Again</button>);
    const button = screen.getByRole('button');
    press(button, 'pointerdown', 'touch');
    press(button, 'pointerup', 'touch');
    wait(1000);
    expect(tip()).toBeNull();
    press(button, 'pointerdown', 'touch');
    wait(500);
    expect(tip()).toBe('Starts everything again');
  });

  it('goes away with Escape, together with the box it is in', () => {
    const outer = vi.fn();
    show(<div onKeyDown={outer}><button type="button" title="Why not">Now</button></div>);
    over(screen.getByRole('button'));
    wait(400);
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Escape' });
    expect([tip(), outer.mock.calls.length]).toEqual([null, 1]);
  });

  it('says whole what is cut, and nothing of what is read already', () => {
    show(<><p className="truncate">A very long name</p><p className="truncate">Short</p><p title="The same">The same</p></>);
    const cut = screen.getByText('A very long name');
    Object.defineProperties(cut, { scrollWidth: { value: 200 }, clientWidth: { value: 90 } });
    over(cut); wait(400);
    expect(tip()).toBe('A very long name');
    over(screen.getByText('Short')); wait(400);
    expect(tip()).toBeNull();
    over(screen.getByText('The same')); wait(400);
    expect(tip()).toBeNull();
  });
});
