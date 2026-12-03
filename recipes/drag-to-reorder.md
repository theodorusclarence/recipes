---
name: drag-to-reorder
title: Drag to reorder
summary: You pick a row up by its handle, an opaque copy follows your finger while the other rows slide aside, and on release the copy glides into its slot and becomes the row without anything jumping.
use-when: You add or change a list the user reorders by dragging. Drag handles, an Edit mode with handles, sortable rows, `@dnd-kit/*`, `useDraggable`, `useSortable`, `DragOverlay`, a list of categories with children, moving a row into a group.
tested-with: "@dnd-kit/core 6.3.1, @dnd-kit/utilities 3.2.2, React 19.2, vendored drag-list.tsx; Chromium 158, WebKit 27.2, Firefox 159"
---

# Drag to reorder

You pick a row up by its handle, an opaque copy follows your finger while the other rows slide
aside, and on release the copy glides into its slot and becomes the row without anything jumping.
The reader always sees where the row will land and never loses their place in the list.

Use this when you add or change a list the user reorders by dragging: rows with drag handles, an
Edit mode, a list of groups with children, moving a row into another group.

Each rule has a status. `owner` rules are settled. `to try` rules are still being decided; follow
them, and flag the case in your summary.

## Setup

| Stack | Use |
|---|---|
| React, no drag library yet | [`@dnd-kit/core`](https://dndkit.com) 6 and `@dnd-kit/utilities` 3, plus copy [`assets/drag-to-reorder/drag-list.tsx`](assets/drag-to-reorder/drag-list.tsx) and [`drag-list.css`](assets/drag-to-reorder/drag-list.css) (recommended) |
| React, the project already has a drag library | keep it, and hold it to the rules below. It needs a drag overlay (a copy separate from the row), a keyboard sensor, and a pointer sensor with a hold delay. Say in your summary which rules it cannot meet |
| Anything else | no vendored file yet. Pick the stack's drag library with the same three parts, and follow the rules |

**React:**

```bash
pnpm add @dnd-kit/core @dnd-kit/utilities
```

Copy both files next to your components, import the CSS once, and map its `--drag-*` colours to
your tokens. Order lives in the array: `onChange` hands back the whole list in its new order, with
`parentId` changed when a row moved group.

```tsx
import { DragList } from './drag-list';
import './drag-list.css';

<DragList label="Accounts" items={accounts} onChange={saveOrder} />
<DragList label="Categories" items={categories} onChange={saveOrder} nested />
```

Pass `scroller` when the list scrolls inside its own box rather than the page (rules 4 and 9 scroll
it to hold a row in place).

**Why not `@dnd-kit/sortable`:** it fits a flat list, but it has no "move into a group" and no
folding (rule 9). `drag-list.tsx` is one model for both, on `@dnd-kit/core`, the same one
money-manager ships for its flat and nested lists.

## 1. Drag an opaque copy, never the row itself

`status: owner`

The thing under the finger is a copy of the row in dnd-kit's `DragOverlay`, rendered into
`document.body`. It is fully opaque from lift to landing. It lifts with a tilt of -1.6°, a scale of
102.5% and a layered shadow, easing into that pose in 220ms. Nothing sets `opacity` on the copy, on
any parent of it, or in its animations.

**Why:** A see-through copy reads as disabled or ghosted, and the rows behind it show through its
text. Dragging the row itself (a transform on the row) drags it under any `overflow: hidden`
parent, card radius or sticky header, and every row below reflows when it leaves. A copy in
`document.body` sits above all of that.

**Code:**

```tsx
// yes: a copy in an overlay, opaque, posed with transform and shadow only
createPortal(
  <DragOverlay dropAnimation={dropAnimation}>
    {lifted && <div className="drag-copy drag-lifted">{lifted.name}</div>}
  </DragOverlay>,
  document.body,
);

// no: the row fades while it is dragged
<li style={{ opacity: isDragging ? 0.5 : 1, transform: CSS.Translate.toString(transform) }}>
```

**Check:** Drag a row slowly over the others, then release. At no point can you read a row through
the copy.

This holds for every drop, a drop into a group included: the copy flies into a real slot (rule 10)
and never fades out.

**Note:** money-manager sinks the copy into a folded group with a fade (scale to 94%, opacity to 0
in 180ms). This recipe replaced that on 2026-12-02.

## 2. The lifted row keeps its box and shows a dashed slot

`status: owner`

On lift, the row stays in the list at its full size. Its content turns `visibility: hidden` and a
dashed box is drawn inside it, absolutely positioned. The copy starts exactly over the row: same
top, same height.

The dashed slot always sits exactly where the row will land, for every target: a slot between
rows, back home, and a drop into a group (right under the group's row, indented as its child; rule
9). It never stays behind where the row last was.

**Why:** Removing the row, or `display: none`, collapses its height and pulls every row below it up
by one row the moment you lift. That is the layout shift at drag start. The slot is a promise of
where the row lands; a slot anywhere else is wrong, and the drop then has to jump. Found on
2026-12-02: hovering "move into" left the slot above the target row instead of under it.

<!-- 2026-12-02: "this is incorrect, it should go under, not on top. the placeholder i mean" -->

**Code:**

```css
/* yes: the box stays, its content hides, a slot is drawn on top */
.drag-row:has(> .drag-slot) > .drag-row-body { visibility: hidden; }
.drag-slot { position: absolute; inset: 4px 8px; border: 2px dashed …; border-radius: 8px; }

/* no: the row leaves the layout */
.drag-row.is-lifted { display: none; }
```

**Check:** Press and hold a handle. Nothing in the list moves by a pixel; the row turns into a
dashed box under a copy that covers it exactly. Aim at every kind of target, then drop: the copy
lands on the dashed slot every time.

## 3. Rows slide aside by transform; the DOM order changes only at the drop

`status: to try`

While the drag runs, each row moves by `translate3d(0, ±slot height, 0)` with a 200ms
`cubic-bezier(0.165, 0.84, 0.44, 1)` transition. The dashed slot moves the same way. The items
array, and so the DOM order, stays as it was until the drop commits. Measure the rows' heights once
after lift, and find the target from the pointer's y against those heights: the half of a row the
pointer is in picks the slot above or below it. While the pointer is over the open slot, keep the
current target.

**Why:** A transform moves no other box, so the list's height, the scroll position and the rows
outside the drag never change. Reordering the array on every move re-renders the list, reflows it
and makes the rows under the pointer change while you aim. Keeping the target over the slot stops
the rows from flickering back and forth across a boundary.

**Code:**

```tsx
<li style={{
  transform: offset ? `translate3d(0, ${offset}px, 0)` : undefined,
  transition: moving ? 'transform 200ms cubic-bezier(0.165, 0.84, 0.44, 1)' : undefined,
}}>
```

**Check:** Drag a row down three places and hold. The rows it passed sit one row higher, the slot
is where the row will land, and the list is as tall as before.

## 4. Nothing moves after the drop

`status: owner`

The copy lands first; only then do the new order and the cleared offsets commit, in one frame, with
transitions off for that frame. On that frame the landed copy and the real row are pixel-identical:
the same corners (as a rounded card clips the row in that slot), the same indent, the same fill,
the same trailing parts (a child count) and the same text. Any difference is a layout shift, even
when no box moves (rule 6 lists how the copy matches). In dnd-kit, commit from the drop animation's `sideEffects`
cleanup, inside `flushSync`, before dnd-kit shows the row again. Then scroll by however far the row
that moved (or the group it went into) shifted, so it holds its place on screen.

**Why:** If the order commits before the copy lands, the row appears in its new place while the
copy is still flying there: two rows for a moment. If the offsets clear with the transition still
on, every row slides back to zero and then jumps to its new place. If dnd-kit shows the row before
the order commits, the dashed slot flashes for one frame.

Found on 2026-12-02 by the swap pixel test, each invisible in a still screenshot of either state:
the handle `<button>` did not inherit the page font, so the row's grip glyph was smaller than the
copy's; the copy kept the pressed handle colour; the line above a row was drawn with a sibling
selector, so it followed DOM order instead of where rows sit on screen; and a drop into a group
landed still reading "Into Food". Draw lines from the row's screen position (`data-line`), give the
handle `font: inherit`, and make every landing change a CSS transition under `drag-settle`:
dnd-kit keeps the copy's last render while it lands, so a React change after release never shows.

**Code:**

```tsx
sideEffects: (params) => {
  const undo = defaultDropAnimationSideEffects({
    className: { dragOverlay: 'drag-settle' },
    styles: { active: { opacity: '0' } }, // the dashed slot hides under the landing copy
  })(params);
  return () => {
    flushSync(() => commitOrder()); // new order + offsets cleared + transitions off, together
    undo?.();
  };
},
```

**Check:** Record a drop at 60fps (or step through it in the browser's animation panel). In every
frame the other rows stay still. Compare the copy's last frame with the row's first frame at the
top and bottom of a rounded card, for a child, and for a group with a count: they are the same
picture.

<!-- 2026-12-02: "the edge on flat, still have layout shift when dropping, the corner";
     "the child nested also have layout shift when dropping" -->

## 5. Touch lifts on a 70ms hold of a 44px handle

`status: owner`

The handle is the only drag target: a `<button>` 44px wide, the row's full height, with
`touch-action: none`. Use dnd-kit's `PointerSensor` with `activationConstraint: { delay: 70,
tolerance: 5 }`: a hold of 70ms lifts, and a move of more than 5px before then lets the page
scroll. The rest of the row keeps normal touch scrolling.

**Why:** `touch-action: none` on the handle stops the browser from treating the drag as a scroll
once it starts. On the whole row it would make the list impossible to scroll on a phone. The short
hold tells a drag from a swipe that happens to start on a handle; with no delay, every scroll that
starts on a handle picks up a row.

**Code:**

```tsx
useSensor(PointerSensor, { activationConstraint: { delay: 70, tolerance: 5 } });
```

```css
.drag-handle { width: 44px; align-self: stretch; touch-action: none; -webkit-touch-callout: none; user-select: none; }
```

**Check:** On an iPhone, swipe the list starting on a handle: it scrolls. Hold the handle for a
moment, then drag: the row lifts and the page does not scroll under it.

## 6. The copy glides into its slot and turns into the row

`status: owner`

On release the copy flies to the slot in 220ms with `cubic-bezier(0.165, 0.84, 0.44, 1)`, and on
the way it loses its tilt, scale, shadow and radius (the `drag-settle` class), so it arrives looking
like the row. A release that changes nothing flies the copy home and the rows slide back.

To land on the right pixels in dnd-kit:

- Measure draggables with `getClientRect` (`measuring.draggable.measure`), so the landing spot
  includes the slot's slide offset.
- Measure the overlay by its untilted wrapper, not the tilted card, whose box is larger.
- Give the keyframes explicit `offset`s. dnd-kit skips an animation whose first and last keyframes
  are equal (a drop in place), and its cleanup, where rule 4 commits, would never run.
- Keep the transition off the lifted row while the copy lands, so dnd-kit reads its final position,
  not the start of a slide.

The copy also looks like the row it becomes in its current slot, from the lift to the landing:

- **Content:** the same text at the same inset, and the same trailing parts (a parent's child
  count), so nothing appears or vanishes when the row takes over.
- **Depth:** a copy headed for a slot inside a group is indented and on the group's band, like a
  child; headed for the top level, it is flush on the surface. It eases between the two in 200ms
  as you aim.
- **Corners:** it lands with the corners the row shows in its slot. A row at the top or bottom of
  a rounded card is clipped round on that edge, so the copy lands round there and square
  elsewhere (`drag-list.tsx` reads the nearest clipping parent's radius into
  `--drag-settle-radius`). The lift starts from the same corners.

**Why:** A copy that vanishes on release, or that lands a few pixels off and snaps, reads as a
glitch, and the eye loses the row it just placed. Any difference between the landed copy and the
row is a jump in the frame where one replaces the other. Found on 2026-12-02: a drop at the top or
bottom of the card snapped its corners from square to round, and a child's text jumped 24px and
its fill changed, because the copy was drawn as a top-level row.

**Check:** Drop a row at the end of a long move. The copy flattens on the way and settles exactly
into the slot. Drop a row back where it started: it glides home. Drop into the first and last
slots of a rounded card, and a child among its siblings: no corner, text or fill changes when the
copy turns into the row.

## 7. The keyboard does everything the pointer does

`status: owner`

The handle is a focusable `<button>` with `aria-label="Reorder <name>"`. Space lifts, the up and
down arrows move one slot among the row's own siblings, Space drops and Escape cancels. A live
region (`aria-live="assertive"`) announces "Picked up Cash", "Cash moved to position 3 of 5",
"Cash moved to position 3 of 5. Dropped." and "Cash dropped; the order is unchanged". Focus stays on
the handle after the drop. Use dnd-kit's `KeyboardSensor` with a `coordinateGetter` that steps by
the measured row heights.

**Why:** A pointer-only list cannot be reordered without a mouse or a finger, and a screen reader
user cannot tell where the row is without the announcements. dnd-kit's default announcements name
ids, not rows, so turn them off and announce your own.

**Check:** Tab to a handle, press Space, ArrowDown twice, Space. The row moves two places, each
step is announced, and the focus ring is still on that row's handle. Repeat with Escape: the order
is unchanged.

## 8. A keyboard drag and reduced motion move without animation

`status: to try`

When the drag started from the keyboard, or `prefers-reduced-motion: reduce` is on, the copy takes
its pose at once, rows jump to their offsets, and the drop commits in the same frame with no flight.

**Why:** Each key press is a discrete step, and a 200ms slide per press lags behind someone who
presses quickly. Reduced motion asks for no movement the eye has to follow.

**Check:** With reduced motion on, drag and drop a row: the copy disappears and the row is in place
in the next frame, with nothing sliding.

## 9. Groups fold while a row is lifted, and a row's middle means "move into"

`status: to try`

For a list of groups one level deep (a category with children):

- Lifting a top-level row folds every group, so the list shows top-level rows only. Lifting a child
  keeps its own group open and folds the others.
- Scroll by whatever the fold removed above the lifted row, so the row and its copy stay under the
  finger. Pin the list's `min-height` for the drag, so the page does not get shorter and clamp the
  scroll.
- A top-level row that can take the lifted row has three zones: the middle half means "move into"
  (an accent ring on the row, and the copy reads "Into Food"), and the top and bottom quarters open
  the slot above or below. A row with children of its own cannot go into another row; every row
  splits in halves for it.
- A slot between the children of an open group drops into that group; the dashed slot is indented.
  A slot between top-level rows makes the row top-level.
- After the drop the list stays as the drag left it: groups that folded stay folded. Only the group
  a row moved into opens (rule 10).
- The keyboard moves a row among its own siblings only. Moving a row to another group from the
  keyboard belongs in the row's edit sheet, as a parent picker.

**Why:** Dragging a group with its children open forces the user to aim past every child. Folding
puts every possible target in view. Unfolding after the drop would push rows down under the finger
that just placed one: the layout shift after a drop that rule 4 forbids.

**Check:** In a list with open groups, scrolled partway, lift a child from the second group. The
first group folds and the row you hold does not move. Hover the middle of another group's row: it
rings and the copy says "Into …". Drop it in a slot between groups: it goes top level.

## 10. A drop into a group lands first in it, in a slot under the group's row

`status: owner`

When the pointer is in the middle of a row that can take the lifted row (rule 9), open the dashed
slot right under that row, indented as its child. On release the copy flies into that slot like
any other drop (rule 6), the row becomes the group's first child, and the group opens below it.

**Why:** Only the first child's place is right under the group's row, so that is the only slot
that tells the truth about where the row lands (rule 2). Putting the row last would land it below
children the folded group hides, so either the slot lies or the copy has to vanish into the row.
money-manager puts it last and fades the copy out; that breaks rule 1.

**Code:**

```ts
// the middle half of a row that can take the lifted row
return { kind: 'into', index: i + 1, parentId: row.item.id }; // slot index: right under row i
// on drop
const position = target.kind === 'into' ? 0 : siblingsBeforeSlot;
```

**Check:** Lift a child and hover the middle of another group's row, above it and below it in the
list. The row rings, the copy says "Into …" and the dashed slot sits right under it, indented.
Drop: the copy flies into that slot without fading, the row is first in that group, and the group
is open.

<!-- 2026-12-02: "it should go under, not on top"; then "it's all good now" -->

## Done when

Run these in the project, on the real screen. Each line names the rule it proves.

**Any browser, 390px wide, light and dark mode**

- [ ] Holding a handle, nothing in the list moves; a dashed slot sits under an opaque copy that
      covers the row exactly (rules 1, 2).
- [ ] Dragging over the other rows, they slide aside by one row and the copy stays fully opaque
      (rules 1, 3).
- [ ] On release the copy flattens and settles into the slot, and no row moves after it lands
      (rules 4, 6).
- [ ] A release where the row started glides it home and changes nothing (rule 6).
- [ ] Dropping into the first and last slots of a rounded card, and a child among its siblings,
      nothing changes when the copy becomes the row: corners, text position, count, fill (rule 6).
- [ ] With reduced motion on, the drop is instant and nothing slides (rule 8).
- [ ] Nested: lifting a row folds the groups without moving the row (rule 9); the middle of a row
      reads "Into …" with the slot right under it, and the drop flies into that slot, first in the
      group, and opens it (rules 2, 10).

**Keyboard, with a screen reader on (VoiceOver: Cmd+F5)**

- [ ] Space, arrows, Space reorders; Escape cancels; each step is announced, and focus stays on the
      handle (rule 7).
- [ ] In a nested list, the arrows stop at the ends of the row's own group (rules 7, 9).

**iPhone, Safari**

- [ ] A swipe that starts on a handle scrolls the list; a short hold on the handle lifts the row,
      and the page does not scroll under the drag (rule 5).
- [ ] The lift, slide and drop feel smooth at 60fps, with no flash on landing (rules 1, 4, 6).

## Tests

[`assets/drag-to-reorder/test.mjs`](assets/drag-to-reorder/test.mjs) checks rules 1 to 10 against
`drag-list.tsx` on [`test.html`](assets/drag-to-reorder/test.html), in Chromium, WebKit and
Firefox. It records every frame of a drop to prove the copy stays opaque, glides over several
frames and that no row moves when the real row takes over. Every pointer drop goes through one
`release()` helper, which checks rules 2 and 4 on it: the copy lands on the dashed slot, the row
sits there after, and a screenshot of the copy frozen on its last frame matches a screenshot of the
real row, pixel for pixel. Add new drop cases through `release()`. Real touch input
(rule 5's hold and swipe) runs in Chromium only, through the DevTools protocol; the other engines
check `touch-action`. The page is a small React app, `test-app.tsx`, which
`scripts/build-fixtures.mjs` bundles into `.build/` before the tests. How a drag feels on a phone
is checked by hand.

## Sources

- money-manager: `apps/web/src/components/entity/use-entity-drag.ts`, `edit-list.tsx`,
  `flat-drag.ts`; `apps/web/src/features/categories/_lib/edit-drag.ts` (the nested model);
  `apps/web/src/styles.css` (`drag-lifted`, `drag-settle`); `docs/features/categories/screens-edit-and-rules.md`
  › Edit mode and reorder, where the owner chose the lift look on 2026-10-07 from
  voice-agent-redesign. `assets/drag-to-reorder/drag-list.tsx` is a standalone rewrite of these.
- dnd-kit by Claudéric Demers: https://github.com/clauderic/dnd-kit (MIT). Rule 6's explicit
  keyframe offsets work around `createDefaultDropAnimation`, which skips equal keyframes.
