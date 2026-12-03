import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkspaceFileReader,
  loadWorkspacePlot,
  parsePlotArtifactPath,
  parsePlotFigure,
  PlotLoadError,
  plotExportName,
  themePlotLayout,
} from './workspacePlot';

const figure = {
  data: [{ type: 'scatter', x: [1, 2], y: [2, 3] }],
  layout: { title: { text: 'Free energy' } },
};
const colors = { foreground: '#eee', muted: '#999', grid: '#333', panel: '#111' };
const blob = (value: unknown) => new Blob([typeof value === 'string' ? value : JSON.stringify(value)]);

afterEach(() => vi.unstubAllGlobals());

describe('plotly fence paths', () => {
  it('accepts exactly one workspace-relative .plotly.json path', () => {
    expect(parsePlotArtifactPath('results/md/thermo.plotly.json\n')).toBe('results/md/thermo.plotly.json');
    expect(parsePlotArtifactPath('./runs/partial%20rdf.plotly.json')).toBe('runs/partial rdf.plotly.json');
    expect(parsePlotArtifactPath('FIG.PLOTLY.JSON')).toBe('FIG.PLOTLY.JSON');
  });

  it.each([
    'https://example.com/rdf.plotly.json',
    'file:///tmp/rdf.plotly.json',
    'javascript:alert(1)//.plotly.json',
    '/app/rdf.plotly.json',
    '~/rdf.plotly.json',
    '../rdf.plotly.json',
    'runs/../../rdf.plotly.json',
    'runs/%2e%2e/rdf.plotly.json',
    'runs/%2Fetc/rdf.plotly.json',
    'runs\\rdf.plotly.json',
    'runs//rdf.plotly.json',
    'runs/rdf.html',
    'runs/rdf.json',
    '.plotly.json',
    'a.plotly.json\nb.plotly.json',
    'bad%zz.plotly.json',
    '',
  ])('rejects %j', value => {
    expect(() => parsePlotArtifactPath(value)).toThrow(/workspace-relative/);
  });
});

describe('plotly figure validation', () => {
  it('keeps traces and layout', () => {
    expect(parsePlotFigure(figure)).toEqual(figure);
    expect(parsePlotFigure({ data: figure.data })).toEqual({ data: figure.data, layout: {} });
  });

  it.each([null, [], {}, { data: [] }, { data: [null] }, { data: [1] }, { data: figure.data, layout: [] }])(
    'rejects %j', value => { expect(() => parsePlotFigure(value)).toThrow(/Plotly figure/); },
  );

  it('rejects trace types that fetch third-party map data and too many traces', () => {
    expect(() => parsePlotFigure({ data: [{ type: 'scattergeo' }] })).toThrow(/external map data/);
    expect(() => parsePlotFigure({ data: [{ type: 'scattermapbox' }] })).toThrow(/external map data/);
    expect(() => parsePlotFigure({ data: Array.from({ length: 501 }, () => ({})) })).toThrow(/500 traces/);
  });

  it('drops remote layout images, including template images, and keeps inline ones', () => {
    const inline = { source: 'data:image/png;base64,AAAA' };
    const parsed = parsePlotFigure({
      data: figure.data,
      layout: { images: [{ source: 'https://tracker.example/x.png' }, inline], template: { layout: { images: [{ source: '//x/y.png' }] } } },
    });
    expect(parsed.layout.images).toEqual([inline]);
    expect(parsed.layout.template).toEqual({ layout: { images: [] } });
  });
});

describe('loading figures', () => {
  it('reads through the host reader and parses the full file', async () => {
    const read = vi.fn(async () => blob(figure));
    const signal = new AbortController().signal;
    await expect(loadWorkspacePlot(read, './results/a.plotly.json', signal)).resolves.toEqual(figure);
    expect(read).toHaveBeenCalledWith('results/a.plotly.json', signal);
  });

  it('reports invalid paths without reading', async () => {
    const read = vi.fn();
    await expect(loadWorkspacePlot(read, '/etc/passwd', new AbortController().signal)).rejects.toMatchObject({ code: 'path' });
    expect(read).not.toHaveBeenCalled();
  });

  it('classifies missing, oversized and invalid files', async () => {
    const signal = new AbortController().signal;
    await expect(loadWorkspacePlot(async () => { throw Object.assign(new Error('nope'), { status: 404 }); }, 'a.plotly.json', signal))
      .rejects.toMatchObject({ code: 'missing' });
    await expect(loadWorkspacePlot(async () => { throw new Error('socket closed'); }, 'a.plotly.json', signal))
      .rejects.toMatchObject({ code: 'read', message: expect.stringContaining('socket closed') });
    await expect(loadWorkspacePlot(async () => blob('x'.repeat(11)), 'a.plotly.json', signal, 10))
      .rejects.toMatchObject({ code: 'too-large' });
    await expect(loadWorkspacePlot(async () => blob('{"data":'), 'a.plotly.json', signal))
      .rejects.toMatchObject({ code: 'invalid', message: 'Plot file is not valid JSON' });
    await expect(loadWorkspacePlot(async () => blob({ data: [] }), 'a.plotly.json', signal))
      .rejects.toBeInstanceOf(PlotLoadError);
  });

  it('prefers the host readRawFile transport', async () => {
    const readRawFile = vi.fn(async () => blob(figure));
    const getRawFileUrl = vi.fn(() => '/unused');
    const read = createWorkspaceFileReader({ readRawFile, getRawFileUrl }, { threadId: 't1', workspaceId: 'w1' })!;
    const signal = new AbortController().signal;
    await read('a.plotly.json', signal);
    expect(readRawFile).toHaveBeenCalledWith({ threadId: 't1', workspaceId: 'w1', path: 'a.plotly.json', signal });
    expect(getRawFileUrl).not.toHaveBeenCalled();
  });

  it('falls back to a same-origin fetch of the raw file URL with a streamed size cap', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(figure)));
    vi.stubGlobal('fetch', fetchMock);
    const read = createWorkspaceFileReader({ getRawFileUrl: ({ path }) => `/files/t1?path=${path}` }, { threadId: 't1' })!;
    const signal = new AbortController().signal;
    await expect(loadWorkspacePlot(read, 'a.plotly.json', signal)).resolves.toEqual(figure);
    expect(fetchMock).toHaveBeenCalledWith('/files/t1?path=a.plotly.json', { signal, credentials: 'same-origin', cache: 'no-store' });

    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(loadWorkspacePlot(read, 'a.plotly.json', signal)).rejects.toMatchObject({ code: 'missing' });
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(loadWorkspacePlot(read, 'a.plotly.json', signal)).rejects.toMatchObject({ code: 'read' });

    const small = createWorkspaceFileReader({ getRawFileUrl: () => '/f' }, { threadId: 't1' }, 8)!;
    fetchMock.mockResolvedValueOnce(new Response('x'.repeat(20)));
    await expect(small('a.plotly.json', signal)).rejects.toMatchObject({ code: 'too-large' });
    fetchMock.mockResolvedValueOnce(new Response('x', { headers: { 'content-length': '999' } }));
    await expect(small('a.plotly.json', signal)).rejects.toMatchObject({ code: 'too-large' });
  });

  it('has no reader when the host serves no workspace files', () => {
    expect(createWorkspaceFileReader(undefined, { threadId: 't1' })).toBeNull();
    expect(createWorkspaceFileReader({}, { threadId: 't1' })).toBeNull();
  });
});

describe('plot theming', () => {
  it('keeps producer colours in light mode, only clearing the paper', () => {
    const layout = { plot_bgcolor: '#E5ECF6', height: 900, xaxis: { gridcolor: 'white' } };
    const themed = themePlotLayout(layout, false, colors);
    expect(themed).toMatchObject({ plot_bgcolor: '#E5ECF6', paper_bgcolor: 'rgba(0,0,0,0)', autosize: true, height: undefined });
    expect(themed.xaxis).toEqual({ gridcolor: 'white' });
    expect(themed.margin).toEqual({ l: 56, r: 16, t: 16, b: 48 });
    expect(themePlotLayout({ title: { text: 'T' }, margin: { l: 90 } }, false, colors).margin).toEqual({ l: 90, r: 16, t: 48, b: 48 });
  });

  it('makes text, axes and the default template readable in dark mode without mutating input', () => {
    const layout = {
      font: { size: 14 },
      yaxis2: { title: { text: 'E' } },
      template: { layout: { plot_bgcolor: '#E5ECF6', paper_bgcolor: 'white', colorway: ['#636efa'] } },
    };
    const before = structuredClone(layout);
    const themed = themePlotLayout(layout, true, colors);
    expect(layout).toEqual(before);
    expect(themed.font).toEqual({ size: 14, color: '#eee' });
    expect(themed.yaxis2).toMatchObject({ title: { text: 'E' }, gridcolor: '#333', color: '#eee' });
    expect(themed.xaxis).toMatchObject({ gridcolor: '#333' });
    expect(themed.template).toEqual({ layout: { colorway: ['#636efa'] } });
    expect(themed.plot_bgcolor).toBe('rgba(0,0,0,0)');
  });

  it('names PNG exports after the figure file', () => {
    expect(plotExportName('results/md/thermo.plotly.json')).toBe('thermo');
  });
});
