import type { ThreadWorkspaceAdapter } from '../../adapters';

/**
 * Interactive Plotly figures in chat (Plane GRAF-2).
 *
 * An assistant writes one workspace-relative `.plotly.json` path in a `plotly`
 * fence. The figure bytes stay in the thread workspace; the message carries
 * only the path. This is the same contract GraphChat renders.
 */

/** Largest figure file the chat loads. Larger figures belong in Files or as a PNG. */
export const MAX_PLOT_FILE_BYTES = 8 * 1024 * 1024;
/** Upper bound on traces, so one malformed file cannot stall the page. */
export const MAX_PLOT_TRACES = 500;

export type PlotTrace = Record<string, unknown>;
export type PlotFigure = { data: PlotTrace[]; layout: Record<string, unknown> };

export class PlotLoadError extends Error {
  constructor(
    readonly code: 'path' | 'missing' | 'too-large' | 'invalid' | 'unavailable' | 'read',
    message: string,
  ) {
    super(message);
    this.name = 'PlotLoadError';
  }
}

export function isPlotlyFenceLanguage(language: string) {
  return language.toLowerCase() === 'plotly';
}

/**
 * The fence body must be exactly one workspace-relative path ending in
 * `.plotly.json`. URLs, absolute or home paths, traversal and other file types
 * are rejected; the renderer never fetches a producer-chosen URL.
 */
export function parsePlotArtifactPath(text: string): string {
  const fail = () => new PlotLoadError('path', 'A plot must reference one workspace-relative .plotly.json file');
  const value = text.trim();
  if (!value || /[\r\n\0]/.test(value) || value.includes('\\')) throw fail();
  // Any URL scheme (https:, file:, data:, javascript:, C: ...) is rejected.
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/') || value.startsWith('~')) throw fail();
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { throw fail(); }
  if (/[\r\n\0\\]/.test(decoded) || decoded.startsWith('/')) throw fail();
  const segments = decoded.split('/');
  if (segments[0] === '.') segments.shift();
  if (!segments.length || segments.some(segment => !segment || segment === '.' || segment === '..')) throw fail();
  const path = segments.join('/');
  if (!path.toLowerCase().endsWith('.plotly.json') || path.toLowerCase() === '.plotly.json') throw fail();
  return path;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// These trace types load map tiles or topology from third-party servers.
const NETWORK_TRACE_TYPES = new Set([
  'scattergeo', 'choropleth',
  'scattermap', 'choroplethmap', 'densitymap',
  'scattermapbox', 'choroplethmapbox', 'densitymapbox',
]);

/** Layout images may only be inline data; a remote `source` would be fetched by the browser. */
function withoutRemoteImages(layout: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...layout };
  if (Array.isArray(next.images)) {
    next.images = next.images.filter(image => isObject(image)
      && typeof image.source === 'string' && /^data:image\/(png|jpe?g|gif|webp);/i.test(image.source));
  }
  if (isObject(next.template) && isObject(next.template.layout)) {
    next.template = { ...next.template, layout: withoutRemoteImages(next.template.layout) };
  }
  return next;
}

export function parsePlotFigure(value: unknown): PlotFigure {
  if (
    !isObject(value)
    || !Array.isArray(value.data)
    || !value.data.length
    || !value.data.every(isObject)
    || (value.layout !== undefined && !isObject(value.layout))
  ) {
    throw new PlotLoadError('invalid', 'Invalid Plotly figure: expected trace objects in data and an optional layout object');
  }
  if (value.data.length > MAX_PLOT_TRACES) {
    throw new PlotLoadError('invalid', `Invalid Plotly figure: more than ${MAX_PLOT_TRACES} traces`);
  }
  const network = value.data.find(trace => typeof trace.type === 'string' && NETWORK_TRACE_TYPES.has(trace.type));
  if (network) {
    throw new PlotLoadError('invalid', `Plot type "${String(network.type)}" needs external map data and is not shown in chat`);
  }
  return {
    data: value.data as PlotTrace[],
    layout: withoutRemoteImages(value.layout ?? {}),
  };
}

/** Reads one workspace file; the host's authenticated transport supplies credentials. */
export type WorkspaceFileReader = (path: string, signal: AbortSignal) => Promise<Blob>;

async function readLimited(response: Response, maxBytes: number, signal: AbortSignal): Promise<Blob> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    void response.body?.cancel().catch(() => undefined);
    throw new PlotLoadError('too-large', `Plot file is larger than ${formatMiB(maxBytes)}`);
  }
  if (!response.body) return response.blob();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    signal.throwIfAborted();
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      void reader.cancel().catch(() => undefined);
      throw new PlotLoadError('too-large', `Plot file is larger than ${formatMiB(maxBytes)}`);
    }
    chunks.push(value);
  }
  return new Blob(chunks as BlobPart[]);
}

/**
 * The host's own file transport: `readRawFile` (authenticated, abortable) when
 * offered, otherwise a same-origin fetch of `getRawFileUrl`, the URL inline
 * workspace images already use. Returns null when the host serves neither.
 */
export function createWorkspaceFileReader(
  workspace: Pick<ThreadWorkspaceAdapter, 'readRawFile' | 'getRawFileUrl'> | null | undefined,
  identity: { threadId: string; workspaceId?: string | null },
  maxBytes = MAX_PLOT_FILE_BYTES,
): WorkspaceFileReader | null {
  if (workspace?.readRawFile) {
    const readRawFile = workspace.readRawFile;
    return (path, signal) => readRawFile({ ...identity, path, signal });
  }
  if (workspace?.getRawFileUrl) {
    const getRawFileUrl = workspace.getRawFileUrl;
    return async (path, signal) => {
      const response = await fetch(getRawFileUrl({ ...identity, path }), {
        signal, credentials: 'same-origin', cache: 'no-store',
      });
      if (response.status === 404) throw new PlotLoadError('missing', `Plot file not found: ${path}`);
      if (!response.ok) throw new PlotLoadError('read', `Could not read plot file (HTTP ${response.status})`);
      return readLimited(response, maxBytes, signal);
    };
  }
  return null;
}

function formatMiB(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} MiB`;
}

function blobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read plot file'));
    reader.readAsText(blob);
  });
}

function isNotFound(error: unknown) {
  if (!isObject(error) && !(error instanceof Error)) return false;
  const record = error as unknown as Record<string, unknown>;
  return record.status === 404 || record.code === 'not_found' || record.code === 'ENOENT'
    || /\bnot[ _-]?found\b|\b404\b/i.test(String(record.message ?? ''));
}

/** Loads, size-checks and validates a figure. Errors are always PlotLoadError (or AbortError). */
export async function loadWorkspacePlot(
  read: WorkspaceFileReader,
  rawPath: string,
  signal: AbortSignal,
  maxBytes = MAX_PLOT_FILE_BYTES,
): Promise<PlotFigure> {
  const path = parsePlotArtifactPath(rawPath);
  let blob: Blob;
  try {
    blob = await read(path, signal);
  } catch (error) {
    if (signal.aborted || error instanceof PlotLoadError) throw error;
    if (isNotFound(error)) throw new PlotLoadError('missing', `Plot file not found: ${path}`);
    throw new PlotLoadError('read', `Could not read plot file: ${error instanceof Error ? error.message : String(error)}`);
  }
  signal.throwIfAborted();
  if (blob.size > maxBytes) throw new PlotLoadError('too-large', `Plot file is larger than ${formatMiB(maxBytes)}`);
  let json: unknown;
  try {
    json = JSON.parse(await blobText(blob));
  } catch {
    throw new PlotLoadError('invalid', 'Plot file is not valid JSON');
  }
  signal.throwIfAborted();
  return parsePlotFigure(json);
}

/** Theme colours read from the shell's CSS variables. */
export type PlotThemeColors = { foreground: string; muted: string; grid: string; panel: string };

const AXIS_KEY = /^(x|y)axis\d*$/;

/**
 * Fits the producer's figure to the chat surface: a transparent background in
 * both themes; in dark mode, readable text, axes and grid. Trace colours and
 * data are never changed. The input is not mutated.
 */
export function themePlotLayout(
  layout: Record<string, unknown>,
  dark: boolean,
  colors: PlotThemeColors,
): Record<string, unknown> {
  const next: Record<string, unknown> = {
    ...layout,
    paper_bgcolor: 'rgba(0,0,0,0)',
    // Compact defaults for the chat card; a producer's own margins win.
    margin: { l: 56, r: 16, t: layout.title ? 48 : 16, b: 48, ...(isObject(layout.margin) ? layout.margin : {}) },
    autosize: true,
    width: undefined,
    height: undefined,
  };
  if (!dark) return next;
  const font = isObject(layout.font) ? layout.font : {};
  next.font = { ...font, color: colors.foreground };
  next.plot_bgcolor = 'rgba(0,0,0,0)';
  const axisKeys = new Set(['xaxis', 'yaxis', ...Object.keys(layout).filter(key => AXIS_KEY.test(key))]);
  for (const key of axisKeys) {
    const axis = isObject(layout[key]) ? layout[key] : {};
    next[key] = { ...axis, color: colors.foreground, gridcolor: colors.grid, linecolor: colors.muted, zerolinecolor: colors.muted };
  }
  const legend = isObject(layout.legend) ? layout.legend : {};
  next.legend = { ...legend, bgcolor: 'rgba(0,0,0,0)', font: { ...(isObject(legend.font) ? legend.font : {}), color: colors.foreground } };
  const hover = isObject(layout.hoverlabel) ? layout.hoverlabel : {};
  next.hoverlabel = { ...hover, bgcolor: colors.panel, bordercolor: colors.muted, font: { ...(isObject(hover.font) ? hover.font : {}), color: colors.foreground } };
  // Python's default "plotly" template paints a light plot area; drop its backgrounds only.
  if (isObject(layout.template) && isObject(layout.template.layout)) {
    const templateLayout = { ...layout.template.layout };
    delete templateLayout.plot_bgcolor;
    delete templateLayout.paper_bgcolor;
    next.template = { ...layout.template, layout: templateLayout };
  }
  return next;
}

/** `results/md/thermo.plotly.json` -> `thermo`, the name used for PNG export. */
export function plotExportName(path: string) {
  const name = path.split('/').pop() ?? path;
  return name.replace(/\.plotly\.json$/i, '') || 'plot';
}

// Virtualised transcripts unmount off-screen messages; keep recent figures so
// scrolling back does not refetch. Retry always bypasses the cache.
const CACHE_LIMIT = 12;
const figureCache = new Map<string, PlotFigure>();

export function cachedPlot(key: string) {
  const figure = figureCache.get(key);
  if (figure) { figureCache.delete(key); figureCache.set(key, figure); }
  return figure;
}

export function rememberPlot(key: string, figure: PlotFigure) {
  figureCache.delete(key);
  figureCache.set(key, figure);
  while (figureCache.size > CACHE_LIMIT) figureCache.delete(figureCache.keys().next().value!);
}

export function forgetPlot(key: string) {
  figureCache.delete(key);
}
