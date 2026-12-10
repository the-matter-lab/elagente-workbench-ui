import { translate, useI18n } from '../../../i18n';
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  File,
  FileArchive,
  FileCode2,
  FileImage,
  Folder,
  FolderOpen,
  FolderSymlink,
  LoaderCircle,
} from 'lucide-react';
import { useRef, type KeyboardEvent, type ReactNode, type Ref } from 'react';

import { extensionOf, type WorkspaceTreeNode } from '../workspaceTree';
import type { WorkspaceExplorerRowProjection } from './workspaceExplorerTypes';
import { WorkspaceNodeActions, type WorkspaceNodeActionProps } from './WorkspaceNodeActions';
import { useLongPress } from '../../menu/useLongPress';
import { LINKED_DIRECTORY_ID_PREFIX } from './workspaceLinkedFiles';
import { MiddleName } from '../../copy/MiddleName';
import { useRowNameHint, WorkspaceRowNameHint } from './WorkspaceRowNameHint';

function iconForNode(node: WorkspaceTreeNode, expanded: boolean) {
  if (node.kind === 'directory') {
    return expanded ? (
      <FolderOpen data-icon="folder-open" className="workspace-node-icon is-folder h-4 w-4 text-slate-500 dark:text-slate-400" />
    ) : (
      <Folder data-icon="folder" className="workspace-node-icon is-folder h-4 w-4 text-slate-500 dark:text-slate-400" />
    );
  }
  const extension = extensionOf(node.name);
  if (extension === 'zip') {
    return <FileArchive data-icon="archive" className="workspace-node-icon is-archive h-4 w-4 text-amber-600" />;
  }
  if (
    node.kind === 'file' &&
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(extension)
  ) {
    return <FileImage data-icon="image" className="workspace-node-icon is-image h-4 w-4 text-sky-500" />;
  }
  if (
    node.kind === 'artifact' ||
    [
      'xyz',
      'extxyz',
      'cif',
      'pdf',
      'json',
      'ts',
      'tsx',
      'js',
      'jsx',
      'md',
      'yaml',
      'yml',
      'py',
    ].includes(extension)
  ) {
    return <FileCode2 data-icon="code" className="workspace-node-icon is-code h-4 w-4 text-sky-700 dark:text-sky-300" />;
  }
  return <File data-icon="file" className="workspace-node-icon is-file h-4 w-4 text-slate-400 dark:text-slate-500" />;
}

/** Opens a row's ⋯ menu; false when the row has none. */
function openRowMenu(row: HTMLElement) {
  const trigger = row.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
  if (!trigger) return false;
  trigger.click();
  return true;
}

export function WorkspaceExplorerRow({
  row,
  selected,
  focused,
  loading,
  error,
  rowRef,
  onFocus,
  onKeyDown,
  onSelect,
  onToggle,
  onPreview,
  onPin,
  onRetry,
  onDownload,
  onDownloadZip,
  canDownload,
  onCopyPath,
  onRename,
  onDelete,
}: {
  row: WorkspaceExplorerRowProjection;
  selected: boolean;
  focused: boolean;
  loading: boolean;
  error?: string;
  rowRef?: Ref<HTMLDivElement>;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onSelect: (node: WorkspaceTreeNode) => void;
  onToggle: (path: string) => void;
  onPreview?: (node: WorkspaceTreeNode) => void;
  onPin?: (node: WorkspaceTreeNode) => void;
  onRetry?: (path: string) => void;
  onDownload?: (node: WorkspaceTreeNode) => void;
} & WorkspaceNodeActionProps) {
  useI18n();
  // A long press opens the row's menu, like a right click or its ⋯ button.
  const rowPress = useLongPress(({ x, y }) => {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[role="treeitem"]');
    if (row) openRowMenu(row);
  });
  const node: WorkspaceTreeNode = {
    ...row.node.source,
    children: [],
  };
  const isDirectory = node.kind === 'directory';
  const linkedDirectory = node.id.startsWith(LINKED_DIRECTORY_ID_PREFIX);
  const canToggleDirectory = isDirectory && Boolean(node.path);
  const expanded = Boolean(row.expanded);
  const paddingLeft = `${row.depth * 0.5 + 0.5}rem`;
  const showDownload = Boolean(onDownload && (!canDownload || canDownload(node)));
  const showDownloadZip = Boolean(onDownloadZip && (!canDownload || canDownload(node)));
  const isArtifact = node.kind === 'artifact' || node.kind === 'live-artifact';
  // The upstream menu copies paths; an immutable artifact has no workspace path to copy.
  const canCopyReference = !isArtifact && Boolean(node.workspaceNode);
  const displayName = row.compactPathSegments?.join('/') ?? node.name;
  const hiddenByDefault = node.hiddenByDefault === true;
  const labelRef = useRef<HTMLSpanElement>(null);
  const nameHint = useRowNameHint(labelRef, hiddenByDefault);
  const label = row.matchRanges?.length ? (
    <>
      {row.matchRanges.reduce<ReactNode[]>((parts, range, index) => {
        const previousEnd = row.matchRanges?.[index - 1]?.end ?? 0;
        if (range.start > previousEnd) {
          parts.push(displayName.slice(previousEnd, range.start));
        }
        parts.push(
          <span
            key={`${range.start}:${range.end}`}
            className="font-semibold text-[var(--theme-fg)]"
          >
            {displayName.slice(range.start, range.end)}
          </span>,
        );
        if (
          index === row.matchRanges!.length - 1 &&
          range.end < displayName.length
        ) {
          parts.push(displayName.slice(range.end));
        }
        return parts;
      }, [])}
    </>
  ) : (
    displayName
  );

  return (
    <div
      ref={rowRef}
      role="treeitem"
      aria-label={displayName}
      aria-level={row.depth + 1}
      aria-posinset={row.posInSet}
      aria-setsize={row.setSize}
      aria-selected={selected}
      {...(isDirectory ? { 'aria-expanded': expanded } : {})}
      tabIndex={focused ? 0 : -1}
      data-explorer-node-id={node.id}
      data-explorer-path={node.path}
      {...(hiddenByDefault ? { 'data-hidden-by-default': 'true' } : {})}
      className={`thread-graph-tree-row group relative flex min-w-0 items-center text-sm transition ${
        selected ? 'is-selected' : ''
      } ${focused ? 'is-focused' : ''}${hiddenByDefault ? ' is-hidden-by-default' : ''}`}
      style={{ paddingLeft }}
      onFocus={onFocus}
      onKeyDown={(event) => {
        // The menu key and Shift+F10 open the row's menu, as a right click does.
        if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && openRowMenu(event.currentTarget)) { event.preventDefault(); return; }
        onKeyDown(event);
      }}
      onContextMenu={(event) => { if (openRowMenu(event.currentTarget)) event.preventDefault(); }}
      {...rowPress}
      {...(linkedDirectory ? {} : nameHint.handlers)}
      onDoubleClick={() => {
        if (isDirectory && node.path) {
          onToggle(node.path);
        } else if (!isDirectory) {
          onPin?.(node);
        }
      }}
    >
      {row.depth > 0 ? (
        <span
          className="thread-graph-tree-indent-guides pointer-events-none absolute inset-y-0 left-0"
          aria-hidden="true"
        >
          {Array.from({ length: row.depth }, (_, index) => (
            <span
              key={index}
              className="absolute inset-y-0 border-l"
              style={{ left: `${index * 0.5 + 0.75}rem` }}
            />
          ))}
        </span>
      ) : null}
      {canToggleDirectory ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${expanded ? translate("files.collapse") : translate("files.expand")} ${node.name}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center sm:h-6 sm:w-6"
          onClick={() => {
            if (node.path) {
              onToggle(node.path);
            }
          }}
        >
          {loading ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin text-slate-400 motion-reduce:animate-none" />
          ) : expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>
      ) : (
        <span className="h-7 w-7 shrink-0 sm:h-6 sm:w-6" aria-hidden="true" />
      )}
      <button
        type="button"
        tabIndex={-1}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-2 text-left sm:min-h-7 sm:py-1"
        onClick={() => { onSelect(node); if (canToggleDirectory && window.matchMedia?.('(max-width: 639px)').matches) onToggle(node.path); }}
      >
        {linkedDirectory
          ? <FolderSymlink data-icon="folder-link" className="workspace-node-icon is-folder h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          : iconForNode(node, expanded)}
        {linkedDirectory ? (
          // Long host paths keep their meaningful tail visible.
          <span className="workspace-linked-directory-label min-w-0 flex-1" title={`${displayName}\n${translate('files.linkedFilesAreReadOnlyPreviews')}`}>
            <bdi>{displayName}</bdi>
          </span>
        ) : (
          // The full name shows beside the row on hover (useRowNameHint), not as a native title.
          <span ref={labelRef} className="workspace-node-label flex min-w-0 flex-1">
            {row.matchRanges?.length ? <span className="min-w-0 truncate">{label}</span> : <MiddleName name={displayName} />}
            {hiddenByDefault ? <span className="workspace-hidden-hint">{translate('files.hiddenByDefault')}</span> : null}
          </span>
        )}
      </button>
      {isDirectory && error && onRetry ? (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => onRetry(node.path)}
          className="mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
          title={translate("files.retry_f4914f", { value1: error, value2: node.name })}
          aria-label={translate("files.retryLoading", { value1: node.name })}
        >
          <CircleAlert className="h-3.5 w-3.5" />
          {/* Announced once when the folder fails to load. */}
          <span className="sr-only" role="alert">{translate("files.retry_f4914f", { value1: error, value2: node.name })}</span>
        </button>
      ) : null}
      {!linkedDirectory && node.path ? <WorkspaceNodeActions node={node}
        {...(onDownload && showDownload ? {onDownload} : {})}
        {...(onDownloadZip && showDownloadZip && isDirectory && row.depth > 0 ? {onDownloadZip} : {})}
        {...(onCopyPath && canCopyReference ? {onCopyPath} : {})}
        {...(onRename && !node.path.startsWith('/') && !/^[a-z]:/i.test(node.path) ? {onRename} : {})}
        {...(onDelete && !node.path.startsWith('/') && !/^[a-z]:/i.test(node.path) ? {onDelete} : {})} /> : null}
      {nameHint.anchor ? <WorkspaceRowNameHint anchor={nameHint.anchor} name={displayName}
        note={hiddenByDefault ? translate('files.hiddenByDefaultTitle', { name: displayName }) : undefined} /> : null}
    </div>
  );
}
