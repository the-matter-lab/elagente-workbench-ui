import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { shellThemeProps } from '../../themeHooks';

interface NameHintAnchor {
  /** The row's box: the hint sits just past its right edge. */
  rowTop: number;
  rowBottom: number;
  right: number;
  /** Left edge of the label: where the hint starts below the row when the right has no room. */
  labelLeft: number;
  row: HTMLElement;
}

/** Whether any part of the label is cut by its ellipsis. */
function labelIsClipped(label: HTMLElement) {
  return [...label.querySelectorAll<HTMLElement>('.middle-name.is-tight, .middle-name-head, .truncate')]
    .some(part => part.scrollWidth > part.clientWidth + 1);
}

/**
 * A tree row's full name, shown at the row's right while the pointer is over a
 * shortened name. The row keeps its accessible name, so the hint is visual only.
 */
export function useRowNameHint(labelRef: RefObject<HTMLElement | null>, always: boolean) {
  const [anchor, setAnchor] = useState<NameHintAnchor | null>(null);
  const frame = useRef<number | undefined>(undefined);
  const hide = useCallback(() => {
    if (frame.current !== undefined) window.cancelAnimationFrame(frame.current);
    frame.current = undefined;
    setAnchor(null);
  }, []);
  // Measured after the hover layout settles: hover brings the row actions into
  // the line, which can shorten a name that fitted a moment before.
  const onPointerEnter = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse') return;
    const row = event.currentTarget;
    if (frame.current !== undefined) window.cancelAnimationFrame(frame.current);
    frame.current = window.requestAnimationFrame(() => {
      frame.current = undefined;
      const label = labelRef.current;
      if (!label || !row.isConnected) return;
      if (!always && !labelIsClipped(label)) return;
      const box = row.getBoundingClientRect();
      setAnchor({ rowTop: box.top, rowBottom: box.bottom, right: box.right, labelLeft: label.getBoundingClientRect().left, row });
    });
  }, [always, labelRef]);
  useEffect(() => {
    if (!anchor) return;
    // A scrolled tree or a pressed row would leave the hint beside the wrong row.
    window.addEventListener('scroll', hide, true);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [anchor, hide]);
  useEffect(() => hide, [hide]);
  return { anchor, handlers: { onPointerEnter, onPointerLeave: hide } };
}

export function WorkspaceRowNameHint({ anchor, name, note }: { anchor: NameHintAnchor; name: string; note?: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 0;
    const height = ref.current?.offsetHeight ?? 0;
    const beside = anchor.right + 6;
    if (beside + width <= window.innerWidth - 8) {
      setPlace({ left: beside, top: (anchor.rowTop + anchor.rowBottom - height) / 2 });
      return;
    }
    // No room beside the tree: below the row (above it at the bottom edge), so
    // the row's own buttons stay visible.
    const below = anchor.rowBottom + 4;
    setPlace({
      left: Math.max(8, Math.min(anchor.labelLeft, window.innerWidth - 8 - width)),
      top: below + height <= window.innerHeight - 8 ? below : anchor.rowTop - 4 - height,
    });
  }, [anchor]);
  const theme = shellThemeProps(anchor.row);
  return createPortal(
    <div
      ref={ref}
      aria-hidden="true"
      className={`thread-ui-shell workspace-node-name-hint ${theme.themeClass}`}
      data-theme-effective={theme['data-theme-effective']}
      data-theme-mode={theme['data-theme-mode']}
      // Measured before it shows, so it never flashes in the wrong place.
      style={place ?? { left: 0, top: 0, visibility: 'hidden' }}
    >
      <span className="workspace-node-name-hint-name">{name}</span>
      {note ? <span className="workspace-node-name-hint-note">{note}</span> : null}
    </div>,
    document.body,
  );
}
