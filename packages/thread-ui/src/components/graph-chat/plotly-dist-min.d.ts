// The subset of plotly.js the chat figure uses. plotly.js-dist-min ships no types.
declare module 'plotly.js-dist-min' {
  export interface PlotlyHTMLElement extends HTMLDivElement {}
  export interface PlotlyEngine {
    react(
      root: HTMLElement,
      data: Record<string, unknown>[],
      layout?: Record<string, unknown>,
      config?: Record<string, unknown>,
    ): Promise<PlotlyHTMLElement>;
    purge(root: HTMLElement): void;
    downloadImage(
      root: HTMLElement,
      options: { format: 'png' | 'svg' | 'jpeg' | 'webp'; filename: string; scale?: number; width?: number; height?: number },
    ): Promise<string>;
    Plots: { resize(root: HTMLElement): Promise<void> | void };
  }
  const Plotly: PlotlyEngine;
  export default Plotly;
}
