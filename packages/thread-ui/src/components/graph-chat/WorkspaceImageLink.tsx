import { translate, useI18n } from '../../i18n';
import { useState, type ReactNode } from 'react';
import { ChevronDown, Image as ImageIcon } from 'lucide-react';
import { WorkspaceFileLink } from '../WorkspaceFileLink';
import { WorkspaceFigure } from './WorkspaceFigure';
import type { WorkspacePathResolver } from '../workspacePathLinks';

const INLINE_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);

/** Whether a workspace path names an image a browser can show inline. */
export function isInlineImagePath(path: string): boolean {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && INLINE_IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/**
 * A workspace image named in a reply. The name still opens the file in Files;
 * the small button beside it unfolds the image in the conversation as a figure
 * (zoom on click, Download, Show in Files) and folds it away again.
 */
export function WorkspaceImageLink({
  alt,
  children,
  dark,
  line,
  onOpen,
  path,
  resolveHref,
  resolveWorkspacePath,
  src,
}: {
  alt: string;
  children: ReactNode;
  dark: boolean;
  line?: number | undefined;
  onOpen: (input: { path: string; line?: number }) => void;
  path: string;
  resolveHref?: ((href: string) => string) | undefined;
  resolveWorkspacePath?: WorkspacePathResolver | undefined;
  src: string;
}) {
  useI18n();
  const [expanded, setExpanded] = useState(false);
  const name = path.split('/').pop() || path;
  const label = translate(expanded ? 'chat.hideImageInline' : 'chat.showImageInline', { value1: name });
  return (
    <>
      <WorkspaceFileLink path={path} line={line} onOpen={onOpen}>{children}</WorkspaceFileLink>
      <button
        type="button"
        className="thread-inline-image-toggle"
        aria-expanded={expanded}
        aria-label={label}
        title={label}
        onClick={() => setExpanded(value => !value)}
      >
        <ImageIcon aria-hidden="true" />
        <ChevronDown aria-hidden="true" className="thread-inline-image-toggle-chevron" />
      </button>
      {expanded ? (
        <span className="thread-inline-image-preview">
          <WorkspaceFigure
            src={src}
            path={path}
            alt={alt || name}
            dark={dark}
            resolveHref={resolveHref}
            resolveWorkspacePath={resolveWorkspacePath}
            onOpenWorkspaceFile={onOpen}
          />
        </span>
      ) : null}
    </>
  );
}
