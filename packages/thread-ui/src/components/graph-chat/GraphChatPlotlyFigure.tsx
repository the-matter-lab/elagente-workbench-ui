import { createContext, memo, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ChartLine, FolderOpen, ImageDown, Maximize2, RotateCw } from 'lucide-react';
import type { PlotlyEngine } from 'plotly.js-dist-min';
import { translate, useI18n } from '../../i18n';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../graph-ui/Dialog';
import { loadPlotlyEngine } from './plotlyEngine';
import {
  cachedPlot,
  forgetPlot,
  loadWorkspacePlot,
  parsePlotArtifactPath,
  PlotLoadError,
  plotExportName,
  rememberPlot,
  themePlotLayout,
  type PlotFigure,
  type PlotThemeColors,
  type WorkspaceFileReader,
} from './workspacePlot';

/**
 * The thread's workspace file transport. `scope` changes with the thread or
 * workspace, so a figure never shows another thread's file.
 */
export const WorkspacePlotContext = createContext<{ scope: string; read: WorkspaceFileReader } | null>(null);

function themeColors(node: HTMLElement, dark: boolean): PlotThemeColors {
  const style = getComputedStyle(node);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    foreground: read('--theme-fg', dark ? '#e6e6e6' : '#1f2328'),
    muted: read('--theme-fg-muted', dark ? '#9aa4b2' : '#59636e'),
    grid: read('--theme-border', dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'),
    panel: read('--theme-panel', dark ? '#0f1419' : '#ffffff'),
  };
}

type PlotHandle = { node: HTMLElement; engine: PlotlyEngine; background: string };

/** One Plotly view. Each view owns a copy of the figure: Plotly mutates its inputs. */
function PlotSurface({ figure, dark, colors: givenColors, exportName, expanded = false, onReady, onError }: {
  figure: PlotFigure;
  dark: boolean;
  /** Required where the shell's theme variables do not reach, such as the portalled dialog. */
  colors?: PlotThemeColors | undefined;
  exportName: string;
  expanded?: boolean;
  onReady?: (handle: PlotHandle | null) => void;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const failed = useRef(onError);
  failed.current = onError;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let cancelled = false;
    let engine: PlotlyEngine | null = null;
    let observer: ResizeObserver | null = null;
    const render = async () => {
      engine = await loadPlotlyEngine();
      if (cancelled) return;
      const colors = givenColors ?? themeColors(node, dark);
      const copy = structuredClone(figure);
      await engine.react(node, copy.data, themePlotLayout(copy.layout, dark, colors), {
        displaylogo: false,
        displayModeBar: true,
        showTips: false,
        // Inline, the wheel scrolls the conversation; the expanded view zooms.
        scrollZoom: expanded,
        toImageButtonOptions: { format: 'png', filename: exportName, scale: 2 },
      });
      if (cancelled) { engine.purge(node); return; }
      ready.current?.({ node, engine, background: colors.panel });
      if (typeof ResizeObserver !== 'undefined' && node.parentElement) {
        observer = new ResizeObserver(() => {
          if (node.clientWidth > 0 && engine) {
            Promise.resolve(engine.Plots.resize(node)).catch((error: unknown) => {
              if (!cancelled) failed.current(error instanceof Error ? error.message : String(error));
            });
          }
        });
        observer.observe(node.parentElement);
      }
    };
    render().catch((error: unknown) => {
      if (!cancelled) failed.current(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      ready.current?.(null);
      engine?.purge(node);
    };
  }, [figure, dark, givenColors, exportName, expanded]);

  return <div ref={ref} className="thread-graph-plotly-surface" data-testid="plotly-surface" />;
}

type PlotState =
  | { status: 'loading' }
  | { status: 'ready'; figure: PlotFigure }
  | { status: 'error'; message: string; retryable: boolean };

/**
 * A `plotly` fence: one workspace-relative `.plotly.json` path, rendered as an
 * interactive Plotly figure read through the host's workspace file transport.
 * Workspace HTML is never executed; only figure JSON is read.
 */
export const GraphChatPlotlyFigure = memo(function GraphChatPlotlyFigure({
  source, dark, pending = false, onOpenWorkspaceFile,
}: {
  source: string;
  dark: boolean;
  pending?: boolean;
  onOpenWorkspaceFile?: ((input: { path: string }) => void) | undefined;
}) {
  useI18n();
  const reader = useContext(WorkspacePlotContext);
  let path: string | null = null;
  let pathError: string | null = null;
  if (!pending) {
    try { path = parsePlotArtifactPath(source); } catch (error) { pathError = (error as Error).message; }
  }
  const cacheKey = reader && path ? `${reader.scope}\0${path}` : null;
  const [state, setState] = useState<PlotState>(() => {
    const cached = cacheKey ? cachedPlot(cacheKey) : undefined;
    return cached ? { status: 'ready', figure: cached } : { status: 'loading' };
  });
  const [attempt, setAttempt] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<PlotThemeColors | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const inline = useRef<PlotHandle | null>(null);
  const [canExport, setCanExport] = useState(false);

  useEffect(() => {
    if (pending || !path || !reader || !cacheKey) return;
    const cached = attempt === 0 ? cachedPlot(cacheKey) : undefined;
    if (cached) { setState({ status: 'ready', figure: cached }); return; }
    const controller = new AbortController();
    setState({ status: 'loading' });
    setRenderError(null);
    loadWorkspacePlot(reader.read, path, controller.signal).then(
      figure => {
        if (controller.signal.aborted) return;
        rememberPlot(cacheKey, figure);
        setState({ status: 'ready', figure });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const code = error instanceof PlotLoadError ? error.code : 'read';
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
          retryable: code !== 'path' && code !== 'too-large',
        });
      },
    );
    return () => controller.abort();
  }, [pending, path, reader, cacheKey, attempt]);

  const retry = useCallback(() => {
    if (cacheKey) forgetPlot(cacheKey);
    setRenderError(null);
    setAttempt(value => value + 1);
  }, [cacheKey]);

  const onInlineReady = useCallback((handle: PlotHandle | null) => {
    inline.current = handle;
    setCanExport(Boolean(handle));
  }, []);

  const exportName = path ? plotExportName(path) : 'plot';
  const exportPng = () => {
    const handle = inline.current;
    if (!handle) return;
    // Export the current view (zoom, hidden traces) on a solid background, so a
    // dark-theme figure stays readable outside the app.
    const gd = handle.node as HTMLElement & { data?: unknown[]; layout?: Record<string, unknown> };
    const figure = { data: gd.data ?? [], layout: { ...gd.layout, paper_bgcolor: handle.background } };
    void handle.engine
      .downloadImage(figure as unknown as HTMLElement, { format: 'png', filename: exportName, scale: 2 })
      .catch((error: unknown) => setRenderError(error instanceof Error ? error.message : String(error)));
  };

  const shown: PlotState | { status: 'pending' } = pending
    ? { status: 'pending' }
    : pathError
      ? { status: 'error', message: pathError, retryable: false }
      : !reader
        ? { status: 'error', message: translate('chat.plotUnavailable'), retryable: false }
        : state;
  const name = path?.split('/').pop() ?? translate('chat.plot');

  return (
    <section ref={sectionRef} className="thread-graph-plotly not-prose" data-state={renderError ? 'error' : shown.status}
      data-theme={dark ? 'dark' : 'light'} aria-label={translate('chat.plotLabel', { value1: name })}>
      <div className="thread-graph-mermaid-toolbar thread-graph-plotly-toolbar">
        <span className="thread-graph-mermaid-label thread-graph-plotly-label" title={path ?? undefined}>
          <ChartLine size={14} aria-hidden="true" /><span>{name}</span>
        </span>
        <div className="thread-graph-mermaid-actions">
          {shown.status === 'ready' && path && onOpenWorkspaceFile ? (
            <button type="button" onClick={() => onOpenWorkspaceFile({ path: path! })}
              aria-label={translate('chat.figureShowInFiles', { value1: name })} title={translate('chat.figureShowInFiles', { value1: name })}>
              <FolderOpen size={16} />
            </button>
          ) : null}
          {shown.status === 'ready' ? (
            <button type="button" onClick={exportPng} disabled={!canExport}
              aria-label={translate('chat.plotDownloadPng')} title={translate('chat.plotDownloadPng')}>
              <ImageDown size={16} />
            </button>
          ) : null}
          {shown.status === 'ready' ? (
            <button type="button" onClick={() => sectionRef.current && setExpanded(themeColors(sectionRef.current, dark))}
              aria-label={translate('chat.plotExpand')} title={translate('chat.plotExpand')}>
              <Maximize2 size={16} />
            </button>
          ) : null}
        </div>
      </div>
      {shown.status === 'pending' || shown.status === 'loading' ? (
        <p className="thread-graph-plotly-status" role="status">
          {translate(shown.status === 'pending' ? 'chat.plotPending' : 'chat.plotLoading')}
        </p>
      ) : null}
      {shown.status === 'error' ? (
        <div className="thread-graph-plotly-error" role="alert">
          <p>{translate('chat.plotLoadFailed', { value1: shown.message })}</p>
          {path ? <code>{path}</code> : <pre><code>{source}</code></pre>}
          {shown.retryable ? (
            <button type="button" className="thread-graph-plotly-retry" onClick={retry}>
              <RotateCw size={14} aria-hidden="true" />{translate('chat.plotRetry')}
            </button>
          ) : null}
        </div>
      ) : null}
      {shown.status === 'ready' ? (
        <>
          <div className="thread-graph-plotly-canvas">
            <PlotSurface figure={shown.figure} dark={dark} exportName={exportName} onReady={onInlineReady} onError={setRenderError} />
          </div>
          {renderError ? (
            <div className="thread-graph-plotly-error" role="alert">
              <p>{translate('chat.plotRenderFailed', { value1: renderError })}</p>
              <button type="button" className="thread-graph-plotly-retry" onClick={retry}>
                <RotateCw size={14} aria-hidden="true" />{translate('chat.plotRetry')}
              </button>
            </div>
          ) : null}
          <Dialog open={Boolean(expanded)} onOpenChange={open => { if (!open) setExpanded(null); }}>
            <DialogContent className="thread-graph-plotly-dialog" data-theme={dark ? 'dark' : 'light'}
              style={expanded ? { background: expanded.panel, color: expanded.foreground, borderColor: expanded.grid } : undefined}>
              <DialogTitle className="thread-graph-plotly-dialog-title">{name}</DialogTitle>
              <DialogDescription className="thread-graph-plotly-dialog-hint">{translate('chat.plotExpandedHint')}</DialogDescription>
              <div className="thread-graph-plotly-dialog-canvas">
                {expanded ? <PlotSurface figure={shown.figure} dark={dark} colors={expanded} exportName={exportName} expanded onError={setRenderError} /> : null}
              </div>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </section>
  );
});
