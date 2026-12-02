// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThreadComposer, type ThreadComposerProps } from './ThreadComposer';

let root: Root, host: HTMLDivElement;

async function render(props: Partial<ThreadComposerProps> = {}) {
  await act(async () =>
    root.render(<ThreadComposer activeView="chat" onSubmit={vi.fn()} {...props} />),
  );
}
const placeholder = () => host.querySelector('.thread-composer-placeholder')?.textContent ?? '';
const action = () => host.querySelector<HTMLButtonElement>('.thread-composer-primary-action')!;
const prompt = () => host.querySelector<HTMLElement>('[role="textbox"]')!;

async function typePrompt(text: string) {
  await act(async () => {
    prompt().textContent = text;
    prompt().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(target: EventTarget, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  await act(async () => target.dispatchEvent(event));
  return event;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('composer run state', () => {
  it('uses the same button for an empty draft, sending and stopping while keeping the editor writable', async () => {
    const onSubmit = vi.fn();
    const onInterrupt = vi.fn();
    await render({ onSubmit });
    await typePrompt('  ');
    const button = action();
    expect(button.type).toBe('button');
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('Send message');
    await act(async () => button.click());
    expect((await press(prompt(), 'Enter')).defaultPrevented).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();

    await typePrompt('First message');
    expect(action()).toBe(button);
    expect(button.disabled).toBe(false);
    expect((await press(prompt(), 'Enter', { shiftKey: true })).defaultPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
    await act(async () => button.click());
    expect(onSubmit).toHaveBeenLastCalledWith({ prompt: 'First message' });

    // The hosted composer locks submission while the thread has an active turn.
    await render({ onSubmit, onInterrupt, canInterrupt: true, threadRunning: true, disabled: true });
    expect(action()).toBe(button);
    expect(button.title).toBe('Stop generating');
    expect(button.getAttribute('aria-label')).toBe('Stop generating');
    expect(button.disabled).toBe(false);
    expect(host.querySelectorAll('.thread-composer-primary-action')).toHaveLength(1);
    expect(prompt().getAttribute('contenteditable')).toBe('plaintext-only');
    await typePrompt('Next message');
    expect((await press(prompt(), 'Enter')).defaultPrevented).toBe(true);
    expect((await press(prompt(), 'Enter', { shiftKey: true })).defaultPrevented).toBe(false);
    await press(document.body, 'Escape');
    expect(onInterrupt).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => button.click());
    expect(onInterrupt).toHaveBeenCalledTimes(1);
    expect(prompt().textContent).toBe('Next message');

    await press(prompt(), 'Escape');
    expect(onInterrupt).toHaveBeenCalledTimes(2);
    expect(prompt().textContent).toBe('Next message');
    await render({ onSubmit, onInterrupt });
    expect(action()).toBe(button);
    expect(button.title).toBe('Send message');
    expect(button.disabled).toBe(false);
    await press(prompt(), 'Escape');
    expect(onInterrupt).toHaveBeenCalledTimes(2);
    await press(prompt(), 'Enter');
    expect(onSubmit).toHaveBeenLastCalledWith({ prompt: 'Next message' });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('keeps the draft editable while a backend without interrupt support is running', async () => {
    await render({ disabled: true, threadRunning: true });
    expect(prompt().getAttribute('contenteditable')).toBe('plaintext-only');
    expect(action().title).toBe('Stop generating');
    expect(action().disabled).toBe(true);
  });

  it('explains host locks when the editor is unavailable', async () => {
    await render({ disabled: true, threadConnected: false });
    expect(placeholder()).toBe('Reconnecting… you can send once connected');
    expect(prompt().getAttribute('contenteditable')).toBe('false');
    expect(action().disabled).toBe(true);
    await render({ disabled: true, disabledPlaceholder: 'Paused by host' });
    expect(placeholder()).toBe('Paused by host');
    expect(action().title).toBe('Send message');
  });
});
