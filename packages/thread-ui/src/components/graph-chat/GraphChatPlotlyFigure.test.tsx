// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphChatMessageContent } from './GraphChatMessageContent';
import { WorkspacePlotContext } from './GraphChatPlotlyFigure';
import { loadPlotlyEngine } from './plotlyEngine';

vi.mock('./plotlyEngine', () => ({ loadPlotlyEngine: vi.fn() }));

const figure = { data: [{ type: 'scatter', x: [1, 2], y: [3, 4], name: 'G' }], layout: { title: { text: 'Free energy' } } };
const engine = {
  react: vi.fn(async (...args: [node: HTMLElement & { data?: unknown; layout?: unknown }, data: unknown, layout: unknown, config?: unknown]) => {
    const [node, data, layout] = args;
    node.data = data;
    node.layout = layout;
    return node;
  }),
  purge: vi.fn(),
  downloadImage: vi.fn(async () => 'ok'),
  Plots: { resize: vi.fn() },
};

let root: Root;
let container: HTMLDivElement;
let scopeCounter = 0;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.mocked(loadPlotlyEngine).mockReset().mockResolvedValue(engine as never);
  Object.values(engine).forEach(fn => typeof fn === 'function' && vi.mocked(fn).mockClear());
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(element: ReactNode) {
  await act(async () => { root.render(element); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

function withReader(read: (path: string, signal: AbortSignal) => Promise<Blob>, children: ReactNode, scope = `scope-${++scopeCounter}`) {
  return <WorkspacePlotContext.Provider value={{ scope, read }}>{children}</WorkspacePlotContext.Provider>;
}

const fence = (body: string, close = true) => `Results:\n\n\`\`\`plotly\n${body}\n${close ? '```\n' : ''}`;
const ok = () => vi.fn(async () => new Blob([JSON.stringify(figure)]));

describe('chat Plotly figures', () => {
  it('renders an interactive figure from the workspace, with PNG export and expand', async () => {
    const read = ok();
    const open = vi.fn();
    await render(withReader(read, <GraphChatMessageContent content={fence('results/md/thermo.plotly.json')} onOpenWorkspaceFile={open} />));
    expect(read).toHaveBeenCalledWith('results/md/thermo.plotly.json', expect.any(AbortSignal));
    const section = container.querySelector('.thread-graph-plotly')!;
    expect(section.getAttribute('data-state')).toBe('ready');
    expect(container.querySelector('pre .thread-graph-plotly')).toBeNull();
    expect(engine.react).toHaveBeenCalledTimes(1);
    const [, data, layout, config] = engine.react.mock.calls[0]! as unknown as [unknown, unknown, Record<string, unknown>, Record<string, unknown>];
    expect(data).toEqual(figure.data);
    expect(layout).toMatchObject({ title: { text: 'Free energy' }, paper_bgcolor: 'rgba(0,0,0,0)' });
    expect(config).toMatchObject({ displaylogo: false, scrollZoom: false, toImageButtonOptions: { format: 'png', filename: 'thermo' } });

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Download plot as PNG"]')!.click());
    expect(engine.downloadImage).toHaveBeenCalledWith(
      expect.objectContaining({ data: figure.data, layout: expect.objectContaining({ paper_bgcolor: expect.any(String) }) }),
      { format: 'png', filename: 'thermo', scale: 2 },
    );

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Show thermo.plotly.json in Files"]')!.click());
    expect(open).toHaveBeenCalledWith({ path: 'results/md/thermo.plotly.json' });

    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Expand plot"]')!.click());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(document.querySelector('.thread-graph-plotly-dialog [data-testid="plotly-surface"]')).not.toBeNull();
    expect(engine.react).toHaveBeenCalledTimes(2);
    expect(engine.react.mock.calls[1]![3]).toMatchObject({ scrollZoom: true });
  });

  it('waits while the fence is still streaming', async () => {
    const read = ok();
    await render(withReader(read, <GraphChatMessageContent streaming content={fence('results/md/the', false)} />));
    expect(container.querySelector('.thread-graph-plotly')?.getAttribute('data-state')).toBe('pending');
    expect(read).not.toHaveBeenCalled();
    await render(withReader(read, <GraphChatMessageContent streaming content={fence('results/md/thermo.plotly.json')} />, `scope-${scopeCounter}`));
    expect(read).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.thread-graph-plotly')?.getAttribute('data-state')).toBe('ready');
  });

  it('shows a visible error with retry for a missing file, then recovers', async () => {
    const read = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 }))
      .mockResolvedValue(new Blob([JSON.stringify(figure)]));
    await render(withReader(read, <GraphChatMessageContent content={fence('missing.plotly.json')} />));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain('Plot file not found: missing.plotly.json');
    expect(engine.react).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('.thread-graph-plotly-retry')!.click());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(read).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.thread-graph-plotly')?.getAttribute('data-state')).toBe('ready');
  });

  it('rejects unsafe paths without reading and invalid JSON with a retry', async () => {
    const read = vi.fn(async () => new Blob(['<html><script>alert(1)</script>']));
    await render(withReader(read, <GraphChatMessageContent content={fence('https://evil.example/x.plotly.json')} />));
    expect(read).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('workspace-relative');
    expect(container.querySelector('.thread-graph-plotly-retry')).toBeNull();

    await render(withReader(read, <GraphChatMessageContent content={fence('page.plotly.json')} />));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('not valid JSON');
    expect(container.querySelector('.thread-graph-plotly-retry')).not.toBeNull();
    expect(document.querySelector('script')).toBeNull();
  });

  it('keeps the path as code in read-only transcripts and without a workspace reader', async () => {
    await render(withReader(ok(), <GraphChatMessageContent readOnly content={fence('a.plotly.json')} />));
    expect(container.querySelector('.thread-graph-plotly')).toBeNull();
    expect(container.querySelector('.thread-graph-code-block')?.textContent).toContain('a.plotly.json');
    await render(<GraphChatMessageContent content={fence('a.plotly.json')} />);
    expect(container.querySelector('.thread-graph-plotly')).toBeNull();
    expect(container.querySelector('.thread-graph-code-block')?.textContent).toContain('a.plotly.json');
  });

  it('reuses a loaded figure when the message remounts in the same thread', async () => {
    const read = ok();
    await render(withReader(read, <GraphChatMessageContent content={fence('cached.plotly.json')} />, 'stable'));
    await render(<div />);
    await render(withReader(read, <GraphChatMessageContent content={fence('cached.plotly.json')} />, 'stable'));
    expect(read).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.thread-graph-plotly')?.getAttribute('data-state')).toBe('ready');
  });
});
