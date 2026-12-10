// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceExplorerRow } from './WorkspaceExplorerRow';
import type { WorkspaceExplorerRowProjection } from './workspaceExplorerTypes';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function renderRow(name: string, { hiddenByDefault = false } = {}) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  host.className = 'thread-ui-shell';
  document.body.append(host);
  root = createRoot(host);
  const path = `runs/liPF6/${name}`;
  const source = { id: path, name, path, kind: 'file' as const, children: [], ...(hiddenByDefault ? { hiddenByDefault } : {}),
    workspaceNode: { name, path, kind: 'file' as const } };
  const row = { id: path, parentId: null, depth: 2, posInSet: 1, setSize: 1, expanded: undefined,
    node: { id: path, parentId: null, name, path, kind: 'file', childIds: [], childrenState: 'unloaded', hasChildren: false,
      truncated: false, requestGeneration: 0, source } } as unknown as WorkspaceExplorerRowProjection;
  act(() => root!.render(<WorkspaceExplorerRow row={row} selected={false} focused={false} loading={false}
    onFocus={vi.fn()} onKeyDown={vi.fn()} onSelect={vi.fn()} onToggle={vi.fn()} onCopyPath={vi.fn()} />));
  return host.querySelector<HTMLElement>('[role="treeitem"]')!;
}

function hover(row: HTMLElement, pointerType = 'mouse') {
  const event = new MouseEvent('pointerover', { bubbles: true, relatedTarget: document.body });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  act(() => { row.dispatchEvent(event); });
}

/** jsdom has no layout: give the name's head a cut-off width. */
function clipNames(clipped: boolean) {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('middle-name-head') && clipped ? 120 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('middle-name-head') && clipped ? 40 : 0;
  });
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  vi.restoreAllMocks();
});

describe('WorkspaceRowNameHint', () => {
  it('shows a shortened name in full beside the row on mouse hover, then hides it', async () => {
    clipNames(true);
    const row = renderRow('electrolyte_composition_validate.py');
    hover(row);
    await vi.waitFor(() => expect(document.querySelector('.workspace-node-name-hint')).not.toBeNull());
    const hint = document.querySelector('.workspace-node-name-hint')!;
    expect(hint.textContent).toBe('electrolyte_composition_validate.py');
    expect(hint.getAttribute('aria-hidden')).toBe('true');
    // The row keeps the full accessible name; the label has no native title to double it.
    expect(row.getAttribute('aria-label')).toBe('electrolyte_composition_validate.py');
    expect(row.querySelector('.workspace-node-label')?.hasAttribute('title')).toBe(false);
    act(() => { row.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body })); });
    expect(document.querySelector('.workspace-node-name-hint')).toBeNull();
  });

  it('stays away when the name fits or the pointer is a touch', async () => {
    clipNames(false);
    const row = renderRow('a.py');
    hover(row);
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(document.querySelector('.workspace-node-name-hint')).toBeNull();
    vi.restoreAllMocks();
    clipNames(true);
    hover(row, 'touch');
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(document.querySelector('.workspace-node-name-hint')).toBeNull();
  });

  it('explains a hidden-by-default file even when its name fits', async () => {
    clipNames(false);
    const row = renderRow('a.py', { hiddenByDefault: true });
    hover(row);
    await vi.waitFor(() => expect(document.querySelector('.workspace-node-name-hint-note')?.textContent).toContain('hidden from the file list'));
  });
});
