// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MiddleName } from './MiddleName';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let resize: (() => void) | null = null;

function render(name: string, room: number, tail: number) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const width = this.classList.contains('middle-name-tail') ? tail : this.classList.contains('middle-name') ? room : 0;
    return { width, height: 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect;
  });
  host = document.createElement('div');
  host.style.fontSize = '14px';
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<MiddleName name={name} />));
  return host.querySelector<HTMLElement>('.middle-name')!;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  resize = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MiddleName', () => {
  it('cuts the middle and keeps the end when a few leading letters still fit', () => {
    const name = render('validate_electrolyte_composition.py', 120, 60);
    expect(name.classList.contains('is-tight')).toBe(false);
    expect(name.querySelector('.middle-name-tail')?.textContent).toBe('ition.py');
  });

  it('shortens the whole name at its end when the kept end leaves no room for the start', () => {
    const name = render('validate_electrolyte_composition.py', 50, 60);
    expect(name.classList.contains('is-tight')).toBe(true);
    // Text is unchanged; only the layout differs.
    expect(name.textContent).toBe('validate_electrolyte_composition.py');
  });

  it('goes back to the middle cut when the room grows', () => {
    const name = render('validate_electrolyte_composition.py', 50, 60);
    expect(name.classList.contains('is-tight')).toBe(true);
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      const width = this.classList.contains('middle-name-tail') ? 60 : this.classList.contains('middle-name') ? 200 : 0;
      return { width, height: 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect;
    });
    act(() => resize?.());
    expect(name.classList.contains('is-tight')).toBe(false);
  });
});
