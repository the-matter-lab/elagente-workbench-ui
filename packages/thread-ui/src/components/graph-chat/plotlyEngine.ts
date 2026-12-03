import type { PlotlyEngine } from 'plotly.js-dist-min';

let engine: Promise<PlotlyEngine> | undefined;

/**
 * plotly.js is large (~4.6 MB minified), so it is only fetched when a chat
 * message first shows a figure. A failed load can be retried.
 */
export function loadPlotlyEngine(): Promise<PlotlyEngine> {
  engine ??= import('plotly.js-dist-min').then(
    module => (module as { default?: PlotlyEngine }).default ?? (module as unknown as PlotlyEngine),
  ).catch(error => {
    engine = undefined;
    throw error;
  });
  return engine;
}
