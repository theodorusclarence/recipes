// Drag to reorder: a list, or a list of groups one level deep, reordered by its handles.
// The recipe is recipes/drag-to-reorder.md; each `rule N` below points at it.
//
// Modelled on money-manager's Edit-mode lists (apps/web/src/components/entity and
// apps/web/src/features/categories/_lib/edit-drag.ts). Needs React 18+, @dnd-kit/core 6 and
// @dnd-kit/utilities 3. Styles: drag-list.css.
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  defaultDropAnimationSideEffects,
  getClientRect,
  useDraggable,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DropAnimation,
  type KeyboardCoordinateGetter,
  type Modifier,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';

export interface DragItem {
  id: string;
  name: string;
  /** The parent's id for a row inside a group; `null` or absent for a top-level row. */
  parentId?: string | null;
}

/** Rule 5: a hold this long on the handle lifts the row; a move of 5px before it scrolls. */
export const LIFT_DELAY_MS = 70;
/** Rule 6: the drop lands in this time. */
export const SETTLE_MS = 220;
const SLIDE_MS = 200;
const EASE = 'cubic-bezier(0.165, 0.84, 0.44, 1)';

interface Row {
  item: DragItem;
  parentId: string | null;
  open: boolean;
  childCount: number;
}

type Target =
  | { kind: 'slot'; index: number; parentId: string | null }
  | { kind: 'into'; index: number; parentId: string };

interface Layout {
  /** Document y of the first row. */
  listTop: number;
  /** Heights of the rows other than the lifted one, in order. */
  heights: number[];
  slotHeight: number;
  /** Where the lifted row sits in the rows. */
  origin: number;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'lifted'; id: string; target: Target; layout: Layout | null }
  | { kind: 'settling'; id: string; target: Target; layout: Layout | null; next: DragItem[] | null };

const parentOf = (item: DragItem) => item.parentId ?? null;
const sum = (heights: number[], end: number) => heights.slice(0, end).reduce((a, b) => a + b, 0);
const sameTarget = (a: Target, b: Target) => a.kind === b.kind && a.index === b.index && a.parentId === b.parentId;

function visibleRows(items: DragItem[], open: Set<string>): Row[] {
  const rows: Row[] = [];
  for (const top of items.filter((i) => parentOf(i) === null)) {
    const kids = items.filter((i) => parentOf(i) === top.id);
    const isOpen = kids.length > 0 && open.has(top.id);
    rows.push({ item: top, parentId: null, open: isOpen, childCount: kids.length });
    if (isOpen) for (const kid of kids) rows.push({ item: kid, parentId: top.id, open: false, childCount: 0 });
  }
  return rows;
}

/** The order after moving `id` to `position` inside the group of `parentId`. */
function reorder(items: DragItem[], id: string, parentId: string | null, position: number): DragItem[] {
  const moving = { ...items.find((i) => i.id === id)!, parentId };
  const rest = items.filter((i) => i.id !== id);
  const group = rest.filter((i) => parentOf(i) === parentId);
  group.splice(position, 0, moving);
  const tops = parentId === null ? group : rest.filter((i) => parentOf(i) === null);
  return tops.flatMap((top) => [top, ...(top.id === parentId ? group : rest.filter((i) => parentOf(i) === top.id))]);
}

export interface DragListProps {
  items: DragItem[];
  onChange: (items: DragItem[]) => void;
  /** Rows may hold one level of children, and a drop on a row's middle moves into it (rule 9). */
  nested?: boolean;
  /** The list's accessible name. */
  label: string;
  /** The element that scrolls the list; the page when absent. */
  scroller?: HTMLElement | null;
  /** The row's content. Defaults to its name. */
  renderRow?: (item: DragItem) => ReactNode;
}

export function DragList({ items, onChange, nested = false, label, scroller, renderRow }: DragListProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [open, setOpen] = useState<Set<string>>(() => new Set(items.map((i) => i.id)));
  const [announcement, setAnnouncement] = useState('');
  const [byKeyboard, setByKeyboard] = useState(false);
  const [liftCorners, setLiftCorners] = useState('0');
  const reducedMotion = useReducedMotion();

  const listRef = useRef<HTMLUListElement>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const openBeforeLift = useRef(open);
  const liftTop = useRef(0);
  const pointerY = useRef<number | null>(null);
  const keyboardTop = useRef<number | null>(null);
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const landing = useRef(false);

  const scrollEl = () => scroller ?? document.scrollingElement ?? document.documentElement;
  const scrollTop = () => scrollEl().scrollTop;
  const topOf = (id: string) => nodes.current.get(id)?.getBoundingClientRect().top ?? 0;

  const liftedId = phase.kind === 'idle' ? null : phase.id;
  const lifted = liftedId ? (items.find((i) => i.id === liftedId) ?? null) : null;
  const liftedHasKids = !!lifted && items.some((i) => parentOf(i) === lifted.id);
  const target = phase.kind === 'idle' ? null : phase.target;
  const layout = phase.kind === 'idle' ? null : phase.layout;
  // Rule 8: a keyboard drag and reduced motion move nothing; each step lands at once.
  const still = reducedMotion || byKeyboard;

  const rows = visibleRows(items, open);
  const others = lifted ? rows.filter((r) => r.item.id !== lifted.id) : rows;

  // Latest values for listeners that outlive a render.
  const live = useRef({ phase, others, lifted, items });
  live.current = { phase, others, lifted, items };

  const canMoveInto = (row: Row) =>
    nested && !!lifted && !liftedHasKids && row.parentId === null && row.item.id !== lifted.id;

  const describe = (t: Target) => {
    if (!lifted) return '';
    if (t.kind === 'into') return `Move ${lifted.name} into ${items.find((i) => i.id === t.parentId)?.name}`;
    const group = others.filter((r) => r.parentId === t.parentId);
    const position = others.slice(0, t.index).filter((r) => r.parentId === t.parentId).length + 1;
    return `${lifted.name} moved to position ${position} of ${group.length + 1}`;
  };

  // The rows are folded while a drag runs, so a slot index counts `others`, not `items`.
  const targetAt = (current: Target, y: number): Target => {
    if (!layout || !others.length) return current;
    const before = (i: number): Target => ({ kind: 'slot', index: i, parentId: others[i].parentId });
    const after = (i: number): Target => {
      const row = others[i];
      return { kind: 'slot', index: i + 1, parentId: row.parentId ?? (row.open ? row.item.id : null) };
    };
    if (y < layout.listTop) return before(0);
    let top = layout.listTop;
    for (let i = 0; i < others.length; i++) {
      // The pointer over the open slot keeps it, so the rows it pushed aside never flicker back.
      if (i === current.index) {
        if (y < top + layout.slotHeight) return current;
        top += layout.slotHeight;
      }
      const height = layout.heights[i];
      if (y < top + height) {
        const fraction = (y - top) / height;
        const row = others[i];
        if (canMoveInto(row)) {
          if (fraction < 0.25) return before(i);
          if (fraction > 0.75) return after(i);
          // Rule 9: the slot opens right under the row, indented: where the row will land.
          return { kind: 'into', index: i + 1, parentId: row.item.id };
        }
        return fraction < 0.5 ? before(i) : after(i);
      }
      top += height;
    }
    return current.index === others.length ? current : after(others.length - 1);
  };

  /** Rule 7: the keyboard moves among the lifted row's own siblings only. */
  const siblingSlots = () => {
    if (!lifted) return [];
    const slots: number[] = [];
    const own = parentOf(lifted);
    for (let index = 0; index <= others.length; index++) {
      const previous = others[index - 1];
      const next = others[index];
      const fits =
        own === null
          ? !previous || previous.parentId === null
          : previous?.item.id === own || previous?.parentId === own || next?.parentId === own;
      if (fits) slots.push(index);
    }
    return slots;
  };

  const dropOf = (t: Target): DragItem[] | null => {
    if (!lifted) return null;
    // Rule 9: a move into a group lands first in it, in the slot shown under the group's row.
    const position = t.kind === 'into' ? 0 : others.slice(0, t.index).filter((r) => r.parentId === t.parentId).length;
    const next = reorder(items, lifted.id, t.parentId, position);
    const same = next.every((item, i) => item.id === items[i].id && parentOf(item) === parentOf(items[i]));
    return same ? null : next;
  };

  const aim = (next: Target) => {
    const p = live.current.phase;
    if (p.kind !== 'lifted' || sameTarget(next, p.target)) return;
    setPhase({ ...p, target: next });
    setAnnouncement(describe(next));
  };

  // Rule 9: a fold at lift scrolls by what it removed, so the lifted row stays put.
  useLayoutEffect(() => {
    if (phase.kind !== 'lifted' || phase.layout) return;
    const node = nodes.current.get(phase.id);
    const first = rows[0] && nodes.current.get(rows[0].item.id);
    if (!node || !first) return;
    scrollEl().scrollBy(0, node.getBoundingClientRect().top - liftTop.current);
    keyboardTop.current = node.getBoundingClientRect().top + scrollTop();
    const heightOf = (id: string) => nodes.current.get(id)?.getBoundingClientRect().height ?? 0;
    setPhase({
      ...phase,
      layout: {
        listTop: first.getBoundingClientRect().top + scrollTop(),
        heights: others.map((r) => heightOf(r.item.id)),
        slotHeight: heightOf(phase.id),
        origin: rows.findIndex((r) => r.item.id === phase.id),
      },
    });
  });

  // Rule 4: after the drop the row that moved (or the group it went into) holds its place on screen.
  useLayoutEffect(() => {
    if (phase.kind !== 'idle' || !anchor.current) return;
    const { id, top } = anchor.current;
    anchor.current = null;
    scrollEl().scrollBy(0, topOf(id) - top);
    if (listRef.current) listRef.current.style.minHeight = '';
  }, [phase.kind]);

  useEffect(() => {
    if (phase.kind !== 'lifted' || pointerY.current === null) return;
    const retarget = () => {
      const p = live.current.phase;
      if (p.kind === 'lifted' && pointerY.current !== null) aimRef.current(targetAtRef.current(p.target, pointerY.current + scrollTop()));
    };
    const onMove = (event: PointerEvent) => {
      pointerY.current = event.clientY;
      retarget();
    };
    const target = scroller ?? window;
    window.addEventListener('pointermove', onMove);
    target.addEventListener('scroll', retarget, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      target.removeEventListener('scroll', retarget);
    };
  }, [phase.kind, scroller]);

  const aimRef = useRef(aim);
  aimRef.current = aim;
  const targetAtRef = useRef(targetAt);
  targetAtRef.current = targetAt;

  const keyboardStep = useRef<(direction: 1 | -1) => number>(() => 0);
  keyboardStep.current = (direction) => {
    if (phase.kind !== 'lifted' || !phase.layout) return 0;
    const slots = siblingSlots();
    const index = slots[slots.indexOf(phase.target.index) + direction];
    if (index === undefined) return 0;
    aim({ kind: 'slot', index, parentId: parentOf(lifted!) });
    const step = sum(phase.layout.heights, index) - sum(phase.layout.heights, phase.target.index);
    keyboardTop.current = (keyboardTop.current ?? 0) + step;
    return step;
  };

  const coordinateGetter = useRef<KeyboardCoordinateGetter>((event, { currentCoordinates }) => {
    const direction = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
    if (!direction) return undefined;
    event.preventDefault();
    return { x: currentCoordinates.x, y: currentCoordinates.y + keyboardStep.current(direction) };
  }).current;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: LIFT_DELAY_MS, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );

  // dnd-kit places the copy from the lifted row, and a fold or a slot move shifts that row.
  // Pin the copy to where it was picked up plus the pointer's travel, and lock it to the y axis.
  const follow: Modifier = ({ transform, activeNodeRect }) => {
    const top =
      pointerY.current !== null
        ? liftTop.current + transform.y
        : keyboardTop.current === null
          ? null
          : keyboardTop.current - scrollTop();
    if (!activeNodeRect || top === null) return { ...transform, x: 0 };
    return { ...transform, x: 0, y: top - activeNodeRect.top };
  };

  const finish = () => {
    const p = live.current.phase;
    if (p.kind !== 'settling') return;
    anchor.current = { id: p.id, top: topOf(p.id) };
    pointerY.current = null;
    keyboardTop.current = null;
    if (p.next) {
      onChange(p.next);
      if (p.target.kind === 'into') setOpen((o) => new Set(o).add((p.target as { parentId: string }).parentId));
    } else {
      setOpen(openBeforeLift.current);
    }
    setPhase({ kind: 'idle' });
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  const dropAnimation: DropAnimation = {
    duration: SETTLE_MS,
    easing: EASE,
    // Explicit offsets keep a drop in place animating: dnd-kit skips two equal keyframes,
    // and then the commit below would never run.
    keyframes: ({ transform }) => {
      const from = CSS.Transform.toString(transform.initial);
      return [
        { offset: 0, transform: from },
        { offset: 1, transform: CSS.Transform.toString(transform.final) },
      ];
    },
    sideEffects: (params) => {
      landing.current = true;
      // Rule 6: land with the corners the row will have in its slot, so an edge row that a
      // rounded card clips does not snap from square to round when it takes over.
      params.dragOverlay.node.style.setProperty('--drag-settle-radius', clippedCorners(params.active.node));
      const undo = defaultDropAnimationSideEffects({
        className: { dragOverlay: 'drag-settle' },
        // The dashed slot hides under the landing copy.
        styles: { active: { opacity: '0' } },
      })(params);
      // Rule 4: swap the copy for the real row in one frame. The new order and the cleared
      // offsets commit together, before dnd-kit shows the row again.
      return () => {
        flushSync(() => finishRef.current());
        undo?.();
      };
    },
  };

  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    if (phase.kind !== 'idle') return;
    const item = items.find((i) => i.id === String(active.id));
    if (!item) return;
    const keyboard = !(activatorEvent instanceof PointerEvent);
    liftTop.current = topOf(item.id);
    const node = nodes.current.get(item.id);
    setLiftCorners(node ? clippedCorners(node) : '0');
    pointerY.current = keyboard ? null : (activatorEvent as PointerEvent).clientY;
    if (listRef.current) listRef.current.style.minHeight = `${listRef.current.offsetHeight}px`;
    openBeforeLift.current = open;
    // Rule 9: a lifted top-level row folds every group; a lifted child keeps only its own open.
    if (nested) setOpen(new Set(parentOf(item) ? [parentOf(item)!] : []));
    const start = visibleRows(items, nested ? new Set(parentOf(item) ? [parentOf(item)!] : []) : open);
    setByKeyboard(keyboard);
    setPhase({
      kind: 'lifted',
      id: item.id,
      layout: null,
      target: { kind: 'slot', index: start.findIndex((r) => r.item.id === item.id), parentId: parentOf(item) },
    });
    landing.current = false;
    setAnnouncement(`Picked up ${item.name}`);
  };

  const goHome = (message: string) => {
    if (phase.kind !== 'lifted') return;
    setAnnouncement(message);
    if (!layout) {
      // Released before the first measure: nothing has moved yet.
      setOpen(openBeforeLift.current);
      if (listRef.current) listRef.current.style.minHeight = '';
      return setPhase({ kind: 'idle' });
    }
    setPhase({ ...phase, kind: 'settling', next: null, target: { kind: 'slot', index: layout.origin, parentId: parentOf(lifted!) } });
  };

  const onDragEnd = () => {
    if (phase.kind !== 'lifted' || !lifted) return;
    const next = phase.layout ? dropOf(phase.target) : null;
    if (!next) return goHome(`${lifted.name} dropped; the order is unchanged`);
    setPhase({ ...phase, kind: 'settling', next });
    setAnnouncement(`${describe(phase.target)}. Dropped.`);
  };

  const onDragCancel = () => goHome(`${lifted?.name} dropped; the order is unchanged`);

  // With no drop animation (rule 8) there is nothing to wait for: commit in the same render.
  useLayoutEffect(() => {
    if (phase.kind === 'settling' && still) finish();
  });

  // A fallback in case dnd-kit skips the drop animation, which would skip its cleanup too. It
  // never cuts short a landing that started: on a busy main thread the flight can run long, and
  // committing under it would show the row before the copy arrives.
  useEffect(() => {
    if (phase.kind !== 'settling' || still) return;
    const timer = window.setTimeout(() => {
      if (!landing.current) flushSync(() => finishRef.current());
    }, SETTLE_MS + 150);
    return () => window.clearTimeout(timer);
  }, [phase.kind, still]);

  const offsetOf = (row: Row) => {
    if (!lifted || !layout || !target) return 0;
    if (row.item.id === lifted.id) return sum(layout.heights, target.index) - sum(layout.heights, layout.origin);
    const index = others.indexOf(row);
    return (index >= target.index ? layout.slotHeight : 0) - (index >= layout.origin ? layout.slotHeight : 0);
  };

  /**
   * Rule 4: where a row sits on screen, not in the DOM. The line between rows follows it, so a
   * row that slides to the top loses its line and the row that lands below gains one.
   */
  const screenIndexOf = (row: Row) => {
    if (!lifted || !layout || !target) return rows.indexOf(row);
    if (row.item.id === lifted.id) return target.index;
    const index = others.indexOf(row);
    return index + (index >= target.index ? 1 : 0);
  };

  const register = (id: string) => (node: HTMLElement | null) => {
    if (node) nodes.current.set(id, node);
    else nodes.current.delete(id);
  };

  const content = renderRow ?? ((item: DragItem) => item.name);
  const intoId = target?.kind === 'into' ? target.parentId : null;
  const slotIndented = target ? target.parentId !== null : false;

  return (
    <DndContext
      sensors={sensors}
      modifiers={[follow]}
      // Rule 6: the drop lands where the slot is on screen, slide offset included. The copy is
      // measured by its untilted wrapper; the tilted card's box is larger and would land off.
      measuring={{
        draggable: { measure: getClientRect },
        dragOverlay: {
          measure: (node) =>
            getClientRect(node.classList.contains('drag-lifted') && node.parentElement ? node.parentElement : node),
        },
      }}
      accessibility={{
        announcements: {
          onDragStart: () => undefined,
          onDragOver: () => undefined,
          onDragMove: () => undefined,
          onDragEnd: () => undefined,
          onDragCancel: () => undefined,
        },
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <ul ref={listRef} className="drag-list" aria-label={label}>
        {rows.map((row) => (
          <DragRow
            key={row.item.id}
            row={row}
            name={row.item.name}
            offset={offsetOf(row)}
            line={screenIndexOf(row) > 0}
            moving={!!layout && !still && !(phase.kind === 'settling' && row.item.id === liftedId)}
            placeholder={row.item.id === liftedId}
            indent={row.item.id === liftedId ? slotIndented : row.parentId !== null}
            into={row.item.id === intoId}
            inactive={!!liftedId}
            register={register(row.item.id)}
            onToggle={() =>
              setOpen((o) => {
                const next = new Set(o);
                if (!next.delete(row.item.id)) next.add(row.item.id);
                return next;
              })
            }
          >
            {content(row.item)}
          </DragRow>
        ))}
      </ul>
      <div aria-live="assertive" aria-atomic className="drag-sr-only" data-test="live">
        {announcement}
      </div>
      {createPortal(
        <DragOverlay dropAnimation={still ? null : dropAnimation}>
          {lifted && (
            <div
              className="drag-copy drag-lifted"
              data-test="copy"
              data-keyboard={byKeyboard || undefined}
              // Rule 4: on landing the copy gains the line its slot has above it.
              data-line={(!!target && target.index > 0) || undefined}
              data-into={target?.kind === 'into' || undefined}
              // Rule 6: the copy looks like the row it becomes in its current slot: indented
              // on the band in a group, flush on the surface at the top level.
              data-indent={(!!target && target.parentId !== null) || undefined}
              style={{ '--drag-lift-radius': liftCorners } as CSSProperties}
            >
              {/* dnd-kit keeps the copy's last render while it lands, so the landing look is CSS:
                  "Into Food" shows while aiming into a row and gives way to the row's own text. */}
              <span className="drag-row-label">
                {content(lifted)}
                {target?.kind === 'into' && (
                  <span className="drag-copy-into">Into {items.find((i) => i.id === target.parentId)?.name}</span>
                )}
              </span>
              {liftedHasKids && (
                <span className="drag-toggle" aria-hidden>
                  {items.filter((i) => parentOf(i) === lifted.id).length}
                </span>
              )}
              <span className="drag-handle-icon" aria-hidden>
                ⋮⋮
              </span>
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

function DragRow({
  row,
  name,
  offset,
  line,
  moving,
  placeholder,
  indent,
  into,
  inactive,
  register,
  onToggle,
  children,
}: {
  row: Row;
  name: string;
  offset: number;
  line: boolean;
  moving: boolean;
  placeholder: boolean;
  indent: boolean;
  into: boolean;
  inactive: boolean;
  register: (node: HTMLElement | null) => void;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef } = useDraggable({ id: row.item.id });
  return (
    <li
      ref={(node) => {
        setNodeRef(node);
        register(node);
      }}
      className="drag-row"
      data-test="row"
      data-id={row.item.id}
      data-parent={row.parentId ?? undefined}
      data-into={into || undefined}
      data-line={line || undefined}
      // Rule 3: rows never leave the layout during a drag. They slide by a transform, which
      // moves no other box, and the order in the DOM changes only at the drop.
      style={{
        transform: offset ? `translate3d(0, ${offset}px, 0)` : undefined,
        transition: moving ? `transform ${SLIDE_MS}ms ${EASE}` : undefined,
      }}
    >
      <div className="drag-row-body" data-indent={row.parentId !== null || undefined}>
        <span className="drag-row-label">{children}</span>
        {row.childCount > 0 && (
          <button
            type="button"
            className="drag-toggle"
            aria-expanded={row.open}
            aria-label={`${row.open ? 'Close' : 'Open'} ${name}`}
            tabIndex={inactive ? -1 : undefined}
            onClick={inactive ? undefined : onToggle}
          >
            {row.childCount}
          </button>
        )}
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="drag-handle"
          data-test="handle"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${name}`}
        >
          <span className="drag-handle-icon" aria-hidden>
            ⋮⋮
          </span>
        </button>
      </div>
      {placeholder && <div className="drag-slot" data-test="slot" data-indent={indent || undefined} />}
    </li>
  );
}

/**
 * The corner radii a row shows where it sits: the radius of the nearest clipping parent on each
 * corner the row touches, else 0. A row at the top of a rounded card is round on top only.
 */
function clippedCorners(node: HTMLElement) {
  const box = node.getBoundingClientRect();
  for (let el = node.parentElement; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const edge = el.getBoundingClientRect();
    const top = Math.abs(box.top - edge.top) < 1;
    const bottom = Math.abs(box.bottom - edge.bottom) < 1;
    return [
      top ? style.borderTopLeftRadius : '0px',
      top ? style.borderTopRightRadius : '0px',
      bottom ? style.borderBottomRightRadius : '0px',
      bottom ? style.borderBottomLeftRadius : '0px',
    ].join(' ');
  }
  return '0px';
}

function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const update = () => setReduced(list.matches);
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, []);
  return reduced;
}
