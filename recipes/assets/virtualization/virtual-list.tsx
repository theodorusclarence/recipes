// Virtual list: only the rows near the screen are in the page, at any row height.
// The recipe is recipes/virtualization.md; each `rule N` below points at it.
//
// Built on @tanstack/react-virtual 3 (MIT, Tanner Linsley: https://github.com/TanStack/virtual).
// Modelled on the Fireflies emoji picker. Needs React 18+. Styles: virtual-list.css.
import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
  type Rect,
  type VirtualItem,
  type Virtualizer,
  type VirtualizerOptions,
} from '@tanstack/react-virtual';
import {
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type Ref,
} from 'react';

/** Rule 7: rows drawn above and below the screen, so a fast scroll never shows a gap. */
export const OVERSCAN = 5;
/** Rule 10: space above the first row and below the last. */
export const PADDING = 8;

export interface VirtualListState {
  offset: number;
  measurements: VirtualItem[];
}

export interface VirtualListHandle {
  scrollToIndex(index: number, align?: 'auto' | 'start' | 'center' | 'end'): void;
  scrollToOffset(offset: number): void;
  /** Rule 15: hand this back as `restore` to come back to the same place. */
  getState(): VirtualListState;
}

export interface VirtualListProps<T> {
  items: readonly T[];
  /** Rule 3: a stable id per item, never its position. */
  getKey: (item: T) => string;
  /** Rule 7: keep this stable (useCallback). A row only re-renders when its own props change. */
  renderRow: (item: T, index: number) => ReactNode;
  label: string;
  /** Rule 2: the scroll container's fixed height, in px. */
  height: number;
  /** Rule 4: every row's exact height when it is known. Leave it out to measure each row. */
  rowHeight?: (item: T, index: number) => number;
  /** Rule 5: the guess for a row that has not been drawn yet. Err on the tall side. */
  estimateHeight?: number;
  /** Rule 6: space between rows. Rows must not have margins. */
  gap?: number;
  padding?: number;
  overscan?: number;
  /** Rule 17: section headings. The current one sticks to the top. */
  isSticky?: (item: T, index: number) => boolean;
  /** Rule 10: the sticky heading's height, added to the top scroll padding. */
  stickyHeight?: number;
  /** Rules 9 and 11: the keyboard-highlighted row. It stays drawn and is scrolled into view. */
  activeIndex?: number | null;
  /** The id of a row's element, for `aria-activedescendant`. */
  rowId?: (item: T, index: number) => string;
  /** Rule 12: when this changes (a new filter), the list goes back to the top. */
  resetKey?: string;
  /** Rule 14: open at the last row. */
  startAtEnd?: boolean;
  /** Rule 14: while the last row is in view, new rows at the end keep it in view. */
  followOutput?: boolean;
  /** Rule 15: a state from `getState()` or `onSave`, to open where the reader left. */
  restore?: VirtualListState;
  onSave?: (state: VirtualListState) => void;
  role?: 'list' | 'listbox';
  className?: string;
  handle?: Ref<VirtualListHandle>;
}

/** Rule 11: jump, never animate, even when a parent sets `scroll-behavior: smooth`. */
const scrollToFn: VirtualizerOptions<HTMLDivElement, Element>['scrollToFn'] = (offset, { adjustments = 0 }, instance) =>
  instance.scrollElement?.scrollTo({ top: offset + adjustments, behavior: 'instant' });

const isAtEnd = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2;

export function VirtualList<T>({
  items,
  getKey,
  renderRow,
  label,
  height,
  rowHeight,
  estimateHeight = 48,
  gap = 0,
  padding = PADDING,
  overscan = OVERSCAN,
  isSticky,
  stickyHeight = 0,
  activeIndex = null,
  rowId,
  resetKey,
  startAtEnd = false,
  followOutput = false,
  restore,
  onSave,
  role = 'list',
  className,
  handle,
}: VirtualListProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const activeSticky = useRef<number | undefined>(undefined);
  const [stuck, setStuck] = useState(false);

  const indexOfKey = useMemo(() => new Map(items.map((item, index) => [getKey(item), index])), [items, getKey]);
  const stickyIndexes = useMemo(
    () => (isSticky ? items.flatMap((item, index) => (isSticky(item, index) ? [index] : [])) : []),
    [items, isSticky],
  );
  const focusedIndex = focusedKey === null ? undefined : indexOfKey.get(focusedKey);
  const pinnedActive = activeIndex !== null && activeIndex < items.length ? activeIndex : undefined;

  // Rules 9 and 17: the current heading, the highlighted row and the focused row stay drawn.
  const rangeExtractor = useCallback(
    (range: Range) => {
      activeSticky.current = stickyIndexes.findLast((index) => index <= range.startIndex);
      const pinned = [activeSticky.current, pinnedActive, focusedIndex].filter((index) => index !== undefined);
      return [...new Set([...pinned, ...defaultRangeExtractor(range)])].sort((a, b) => a - b);
    },
    [stickyIndexes, pinnedActive, focusedIndex],
  );

  // Rule 8: the size is fixed, so report it instead of waiting for a ResizeObserver. Rows are
  // drawn in the first frame, even when the list mounted hidden (a closed popover, a tab).
  const observeElementRect = useCallback(
    (instance: Virtualizer<HTMLDivElement, Element>, onRect: (rect: Rect) => void) =>
      onRect({ width: instance.scrollElement?.clientWidth ?? 0, height }),
    [height],
  );

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: (index) => getKey(items[index]),
    // Rule 4 when heights are known, rule 5 when they are measured.
    estimateSize: rowHeight ? (index) => rowHeight(items[index], index) : () => estimateHeight,
    rangeExtractor,
    overscan,
    gap,
    paddingStart: padding,
    paddingEnd: padding,
    // Rule 10: the same values as the CSS scroll-padding below.
    scrollPaddingStart: padding + (stickyIndexes.length ? stickyHeight : 0),
    scrollPaddingEnd: padding,
    initialRect: { width: 0, height },
    initialOffset: restore?.offset,
    initialMeasurementsCache: restore?.measurements,
    observeElementRect,
    scrollToFn,
  });

  useImperativeHandle(
    handle,
    () => ({
      scrollToIndex: (index, align = 'auto') => virtualizer.scrollToIndex(index, { align }),
      scrollToOffset: (offset) => virtualizer.scrollToOffset(offset),
      getState: () => ({ offset: virtualizer.scrollOffset ?? 0, measurements: virtualizer.measurementsCache }),
    }),
    [virtualizer],
  );

  // Rule 15: save where the reader was when the list goes away.
  const save = useRef(onSave);
  save.current = onSave;
  useLayoutEffect(
    () => () => save.current?.({ offset: virtualizer.scrollOffset ?? 0, measurements: virtualizer.measurementsCache }),
    [virtualizer],
  );

  // Rule 14: open at the end.
  const atEnd = useRef(startAtEnd);
  useLayoutEffect(() => {
    if (startAtEnd && !restore) virtualizer.scrollToIndex(items.length - 1, { align: 'end' });
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rule 11: scroll just enough to show the highlighted row.
  useLayoutEffect(() => {
    if (pinnedActive !== undefined) virtualizer.scrollToIndex(pinnedActive, { align: 'auto' });
  }, [pinnedActive, virtualizer]);

  // Rules 12, 13 and 14: when the items change, hold the row the reader is looking at in place,
  // follow new rows at the end, or go back to the top for a new filter.
  const seen = useRef({ items, resetKey, measurements: [] as VirtualItem[] });
  const anchor = useRef<{ index: number; delta: number } | null>(null);
  if (seen.current.items !== items && seen.current.resetKey === resetKey && !(followOutput && atEnd.current)) {
    // Like getSnapshotBeforeUpdate: before this render draws, find the row the reader is looking
    // at, and draw the range around where it moved to. Otherwise the old offset draws (and
    // measures) the wrong rows for one commit.
    const offset = scrollRef.current?.scrollTop ?? 0;
    const before = seen.current.measurements.find((item) => item.end > offset);
    const index = before && indexOfKey.get(String(before.key));
    virtualizer.getTotalSize();
    const moved = index === undefined ? undefined : virtualizer.measurementsCache[index];
    anchor.current = before && moved && moved.start !== before.start ? { index: moved.index, delta: before.start - offset } : null;
    if (anchor.current && moved) virtualizer.scrollOffset = moved.start - anchor.current.delta;
  }
  useLayoutEffect(() => {
    if (seen.current.resetKey !== resetKey) {
      virtualizer.scrollToOffset(0);
    } else if (seen.current.items !== items) {
      const held = anchor.current;
      const target = () => (held ? virtualizer.measurementsCache[held.index].start - held.delta : 0);
      if (followOutput && atEnd.current) virtualizer.scrollToIndex(items.length - 1, { align: 'end' });
      else if (held) {
        virtualizer.scrollToOffset(target());
        // WebKit sometimes applies a stale measurement correction after this; check once more.
        requestAnimationFrame(() => {
          if (Math.abs((scrollRef.current?.scrollTop ?? 0) - target()) > 1) virtualizer.scrollToOffset(target());
        });
      }
    }
    anchor.current = null;
    seen.current = { items, resetKey, measurements: virtualizer.measurementsCache };
  });

  // Rule 9: a row that holds focus is never unmounted by scrolling.
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const row = (event.target as Element).closest<HTMLElement>('[data-index]');
    setFocusedKey(row ? getKey(items[Number(row.dataset.index)]) : null);
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedKey(null);
  };

  const measure = rowHeight ? undefined : virtualizer.measureElement;

  return (
    <div
      ref={scrollRef}
      role={role}
      aria-label={label}
      className={className ? `virtual-list ${className}` : 'virtual-list'}
      style={{
        height,
        scrollPaddingTop: padding + (stickyIndexes.length ? stickyHeight : 0),
        scrollPaddingBottom: padding,
      }}
      onScroll={(event) => {
        const el = event.currentTarget;
        atEnd.current = isAtEnd(el);
        // Rule 17: the virtualizer only re-renders when the drawn range changes, so track this here.
        const sticky = activeSticky.current === undefined ? undefined : virtualizer.measurementsCache[activeSticky.current];
        setStuck(!!sticky && el.scrollTop > sticky.start);
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div role="presentation" className="virtual-list-spacer" style={{ height: virtualizer.getTotalSize(), paddingTop: padding }}>
        {virtualizer.getVirtualItems().map((row) => {
          const item = items[row.index];
          const sticky = row.index === activeSticky.current;
          return (
            <Row
              key={row.key}
              item={item}
              index={row.index}
              y={row.start}
              sticky={sticky}
              stuck={sticky && stuck}
              active={row.index === pinnedActive}
              count={items.length}
              id={rowId?.(item, row.index)}
              option={role === 'listbox'}
              measure={measure}
              renderRow={renderRow}
            />
          );
        })}
      </div>
    </div>
  );
}

interface RowProps<T> {
  item: T;
  index: number;
  y: number;
  sticky: boolean;
  stuck: boolean;
  active: boolean;
  count: number;
  id?: string;
  option: boolean;
  measure?: (node: Element | null) => void;
  renderRow: (item: T, index: number) => ReactNode;
}

// Rule 7: memoised, so scrolling only renders the rows that just came into range.
const Row = memo(function Row<T>({ item, index, y, sticky, stuck, active, count, id, option, measure, renderRow }: RowProps<T>) {
  return (
    <div
      ref={measure}
      id={id}
      data-index={index}
      data-sticky={sticky || undefined}
      data-stuck={stuck || undefined}
      data-active={active || undefined}
      role={option ? 'option' : 'listitem'}
      aria-selected={option ? active : undefined}
      // Rule 19: screen readers get the whole list's size, not the drawn rows'.
      aria-setsize={count}
      aria-posinset={index + 1}
      className="virtual-list-row"
      // Rule 2: rows move with transform. The sticky heading sits in the flow instead.
      style={sticky ? undefined : { transform: `translateY(${y}px)` }}
    >
      {renderRow(item, index)}
    </div>
  );
}) as <T>(props: RowProps<T>) => ReactNode;
