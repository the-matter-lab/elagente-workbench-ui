import { useLayoutEffect, useRef, useState } from 'react';

/** Room the head keeps before the name gives up on its middle: a few letters and the ellipsis. */
const HEAD_ROOM_EM = 2.5;

/** A file name that shortens in the middle only when it must, keeping its end
    and extension: `very-long-report-na…draft-3.md`. Used by the tree, the file
    tabs and attachments (docs/ui-principles.md §14). When even the kept end does
    not fit beside a few leading letters, the whole name shortens at its end
    (`validate_elec…`) instead of showing a headless fragment such as `idate.py`. */
export function MiddleName({ name, className }: { name: string; className?: string }) {
  const keep = Math.min(name.length, Math.max(8, name.length - name.lastIndexOf('.') + 5));
  const split = name.length > keep + 2;
  const ref = useRef<HTMLSpanElement>(null);
  const [tight, setTight] = useState(false);
  useLayoutEffect(() => {
    const outer = ref.current;
    if (!split || !outer || typeof ResizeObserver === 'undefined') { setTight(false); return; }
    const tail = outer.querySelector<HTMLElement>('.middle-name-tail');
    // Both layouts are as wide as the name or the room it has, so switching never resizes the name.
    const check = () => {
      const room = outer.getBoundingClientRect().width;
      const headRoom = Number.parseFloat(getComputedStyle(outer).fontSize || '0') * HEAD_ROOM_EM;
      setTight(room > 0 && tail !== null && room < tail.getBoundingClientRect().width + headRoom);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [split, name]);
  const classes = `middle-name${tight ? ' is-tight' : ''}${className ? ` ${className}` : ''}`;
  if (!split) return <span className={classes}><span className="middle-name-head">{name}</span></span>;
  return (
    <span ref={ref} className={classes}>
      <span className="middle-name-head">{name.slice(0, -keep)}</span>
      <span className="middle-name-tail">{name.slice(-keep)}</span>
    </span>
  );
}
