# @remote-codex/thread-ui

Shared Pockymoe thread UI components and plugin rendering helpers.

This package is intentionally adapter-driven. It does not import supervisor-web
API helpers, router libraries, local REST endpoints, websocket endpoint strings,
or app-local thread routes. Hosts provide navigation, asset URL,
history-detail loading, prompt submission, and shell transport through props and
adapters.

## Styling

The first extraction keeps thread-specific CSS in
`apps/supervisor-web/src/index.css` to preserve the current visual output. Host
apps that consume this package must provide the same theme tokens and classes
until thread-specific styles are moved into a package stylesheet.

Required style coverage includes the thread workspace layout, timeline,
composer, sidebar cards, empty/error/status surfaces, shell panel, and XYZ
viewer styles imported by the package plugin renderer.

The production molecule figure and full-view interaction contract, local demo,
validation commands and deliberate differences from the Matter prototype are
documented in [Molecule viewer](docs/molecule-viewer.md).

## Live structures

`LiveStructuresPanel` shows many concurrently streamed structures: totals and
producers, a paged summary table (ID, label, stage, step, energy with its unit,
other summary keys, status) and inline viewers of the latest frame of the
selected streams (at most four by default). It is data-only. The host supplies
`totals`, `producers`, `rows`, `frames` and the controlled `selected` keys, and
turns `onSelectionChange` into its own watch request. With `onPageChange` (and
optionally `onStatusFilterChange`) the host pages from its server; otherwise the
panel pages through `rows` itself. Each frame is single-frame XYZ/extXYZ text
rendered by the shared molecule viewer; the viewer is keyed by stream, so new
frames keep the camera. `ThreadTimeline`'s `renderTurnContent(turnId)` places
host content such as this panel below a turn, open or folded.

## Interactive plots in chat

An assistant message can show a Plotly figure stored in the thread workspace. The
fence body is one workspace-relative path to a `.plotly.json` file containing
`{"data": [...], "layout": {...}}`. This is the same contract GraphChat renders.

````markdown
```plotly
results/md/thermo.plotly.json
```
````

`ThreadDetailSurface` reads the file through the host's workspace transport:
`workspace.readRawFile` when present, otherwise a same-origin fetch of
`workspace.getRawFileUrl`, the URL inline images already use. Other hosts can
provide `WorkspacePlotContext` with `createWorkspaceFileReader`. Without a reader,
and in read-only transcripts, the fence stays a code block.

- URLs, absolute or home paths, `..`, and non-`.plotly.json` paths are rejected
  without a request.
- Files over 8 MiB (`MAX_PLOT_FILE_BYTES`) or with more than 500 traces are
  rejected. Map and geo traces, which fetch third-party tiles, are rejected too.
  Remote `layout.images` sources are dropped.
- No workspace HTML or producer-chosen script is executed. `plotly.js-dist-min` is
  bundled and imported lazily on the first figure, so it is not in the main chunk.
- Missing, invalid or unreadable files show an error card with Retry. A fence
  still streaming shows a pending card and reads nothing.
- The card supports hover, box zoom, pan, legend toggles, Expand (wheel zoom
  enabled), PNG export of the current view, and Show in Files. The figure follows
  the light or dark shell theme without changing trace colours.

## Host-rendered sent files

`ThreadTimelineAdapter.renderUserMessageContent` can reuse the shared prompt body
while replacing FILE tiles with a host-owned list of actual persisted attachments:

```tsx
renderUserMessageContent: input => (
  <>
    {input.renderDefaultContent(undefined, { fileAttachments: false })}
    <PersistedFilesTable item={input.item} />
  </>
)
```

Omitting the first argument retains the parsed default prompt body, including peer
envelopes. The option suppresses only FILE tiles; PHOTO thumbnails and full-size
previews, text expansion, metadata and copying the complete original prompt retain
their shared behavior. Omitting options keeps the existing tiles. This is a
presentation option, not upload or workspace-file validation. Hosts remain
responsible for deriving their table from actual persisted attachment metadata.
