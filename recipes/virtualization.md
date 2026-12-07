---
name: virtualization
title: Virtualization
summary: A long list draws only the rows near the screen, at any row height, and still scrolls, jumps and loads without a blank frame, a jump in what you are reading, or a lost highlight.
use-when: You build or change a long list, feed, table body, chat log, picker or menu with hundreds or thousands of items, or one that grows without end. Virtual lists, windowing, `@tanstack/react-virtual`, `useVirtualizer`, `react-window`, `react-virtuoso`, `virtua`, `measureElement`, `estimateSize`, `overscan`, infinite scroll, a combobox or command menu over a big list, rows of unknown height.
tested-with: "@tanstack/react-virtual 3.13.18, React 19.2, vendored virtual-list.tsx; Chromium 158, WebKit 27.2, Firefox 159"
---

# Virtualization

A long list draws only the rows near the screen. Rows can be any height: a known height is used as
is, and an unknown one is measured the first time the row is drawn. Fast scrolls, scrollbar drags
and keyboard jumps never show a blank frame. Adding, removing or resizing rows never moves the row
you are reading, and the highlighted row is never removed while the keyboard points at it.

Use this when you build or change a list with hundreds of rows or more: feeds, tables, chat logs,
pickers, command menus, comboboxes over a big list, or anything with infinite scroll.

Each rule has a status. `owner` rules are settled. `to try` rules are still being decided; follow
them, and flag the case in your summary.

## Setup

| Stack | Use |
|---|---|
| React | [`@tanstack/react-virtual`](https://tanstack.com/virtual) 3, plus copy [`assets/virtualization/virtual-list.tsx`](assets/virtualization/virtual-list.tsx) and [`virtual-list.css`](assets/virtualization/virtual-list.css) (recommended) |
| React, the project already has a virtualizer (`react-window`, `react-virtuoso`, `virtua`) | keep it, and hold it to the rules below. Say in your summary which rules it cannot meet |
| Vue, Solid, Svelte, Angular, Lit | TanStack Virtual's adapter for that framework (`@tanstack/vue-virtual` and so on). Port the options `virtual-list.tsx` passes, and follow the rules |
| No framework | `@tanstack/virtual-core`, with the same options |

**React:**

```bash
pnpm add @tanstack/react-virtual
```

Copy both files next to your components, import the CSS once, and map `--virtual-list-bg` to your
surface token. Leave out `rowHeight` and rows are measured.

```tsx
import { VirtualList } from './virtual-list';
import './virtual-list.css';

const renderMessage = (message: Message) => <MessageRow message={message} />;

<VirtualList label="Messages" items={messages} getKey={(m) => m.id} renderRow={renderMessage} height={480} gap={8} />
<VirtualList label="Rows" items={rows} getKey={(r) => r.id} renderRow={renderRow} height={480} rowHeight={() => 36} />
```

`activeIndex` and `rowId` wire it to a search field's arrow keys (rule 11), `isSticky` and
`stickyHeight` add section headings (rule 17), `startAtEnd` and `followOutput` make a chat log
(rule 14), and `restore` with `onSave` brings the reader back to the same row (rule 15).

## 1. Virtualize only long lists

`status: to try`

Virtualize a list once it can hold more than 100 rows, or grows without end. Render a shorter list
in full.

**Why:** A virtual list costs something. Rows off the screen are not in the page, so the browser's
find (Cmd+F) cannot reach them, print shows only what is drawn, and every rule below has to hold.
A list of under 100 simple rows is cheap to render in full.

**Code:**

```tsx
// yes
{items.length > 100 ? <VirtualList items={items} … /> : <ul>{items.map(renderRow)}</ul>}
```

**Check:** Open the list with 10,000 items and count the row elements in DevTools: about 20, not
10,000.

**Note:** Watch out for what this recipe does not cover. A list taller than about 17 million px
(Firefox's cap on an element's height, roughly 440,000 rows of 40px) needs paging. A list that
scrolls with the page uses `useWindowVirtualizer` and `scrollMargin`. A table with many columns may
need columns virtualized too. Videos and GIFs in rows should pause when their row is removed, and
images should load lazily.

## 2. One fixed-height scroller, a spacer as tall as the list, rows moved by transform

`status: to try`

The scroll container has a fixed height and `overflow-y: auto`. Inside it, one spacer element is as
tall as the whole list (`getTotalSize()`). Each row is `position: absolute` at the top of the
spacer and moved to its place with `transform: translateY(start)`.

**Why:** The spacer gives the scrollbar its true length and position, so dragging it lands where
the reader expects. Moving rows with `transform` keeps them out of the page's layout; changing
`top` or a padding on each scroll recalculates layout every frame.

**Code:**

```tsx
// yes
<div ref={scrollRef} style={{ height: 480, overflowY: 'auto' }}>
  <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
    {virtualizer.getVirtualItems().map((row) => (
      <div key={row.key} data-index={row.index} style={{ position: 'absolute', top: 0, width: '100%', transform: `translateY(${row.start}px)` }}>…</div>
    ))}
  </div>
</div>
```

**Check:** Scroll to the middle. The scrollbar thumb sits halfway down its track, and each drawn row
has a `translateY` transform.

**Note:** For a grid, make each virtual row hold several cells (the emoji picker packs 8 emoji per
row and gives each section heading its own row). Every rule here then applies to those rows.

## 3. Key rows by the item's id, and keep row state outside the row

`status: to try`

Give the virtualizer `getItemKey` from the item's id, and use the same key on the row element.
Anything a reader can change inside a row (typed text, an expanded section, a checkbox, a
selection) lives in your data or a store keyed by id, not only in the row's own state.

**Why:** Keyed by position, inserting one row at the top hands every row below a different item's
element, measurement and state. Rows also unmount when they scroll away, so state kept only in the
row is lost when the reader scrolls back. Shift-click ranges and Select all cannot reach rows that
are not drawn unless selection lives in the data.

**Code:**

```tsx
// yes
useVirtualizer({ getItemKey: (index) => items[index].id, … });
const [draft, setDraft] = useState(() => drafts.get(note.id) ?? '');
// no: the key is the position, and the draft dies with the row
useVirtualizer({ … }); // getItemKey defaults to the index
const [draft, setDraft] = useState('');
```

**Check:** Type in a row's field, add a row above it, then scroll far away and back. The same row
element is kept after the insert, and the text is still there after the scroll.

## 4. With known heights, give the exact height of every row

`status: to try`

When row heights are known before drawing (a fixed row height, or headings of 28px and rows of
40px), return each row's exact height from `estimateSize` and do not measure.

**Why:** An exact size means nothing is measured after it appears, so nothing can shift, and the
scrollbar has its final length from the first frame.

**Code:**

```tsx
// yes
estimateSize: (index) => (items[index].heading ? 28 : 40),
```

**Check:** Scroll from the top to the end. The scrollbar thumb keeps its length the whole way, and
rows sit edge to edge.

## 5. With unknown heights, measure each row once it is drawn

`status: owner`

When rows can be any height (wrapped text, images, expandable content), put
`ref={virtualizer.measureElement}` and `data-index` on each row. TanStack measures the row's
border box with a `ResizeObserver` and keeps the size by key. Set `estimateSize` to the height of a
typical row, rounded up.

**Why:** Fixed heights clip or overlap real content. Measuring every row up front means rendering
the whole list, which is what virtualization avoids. An estimate close to the real average keeps
the scrollbar steady as rows are measured; one far too small makes the thumb shrink and jump while
the reader scrolls.

**Code:**

```tsx
// yes
useVirtualizer({ estimateSize: () => 96, gap: 8, … });
<div ref={virtualizer.measureElement} data-index={row.index} style={{ transform: `translateY(${row.start}px)` }}>
```

**Check:** Open a list whose rows wrap to between 1 and 10 lines. Jump to the middle and the end,
then narrow the window. Rows always sit exactly 8px apart, never overlapping and never with extra
space, and taller wrapped rows push the next row down.

## 6. Keep what the reader sees still while rows are measured

`status: to try`

When a row above the visible area changes height (it was measured for the first time, it grew, an
image loaded), the visible rows stay where they are. Leave TanStack's scroll correction on, set
`overflow-anchor: none` on the scroller, space rows with the `gap` option or padding inside the
row (never margins), and give images their size before they load.

**Why:** A measured row moves every row below it, and the reader's row jumps by the difference.
TanStack corrects the scroll by the same amount; the browser's own scroll anchoring would correct
it a second time. Margins are outside the measured border box, so they are never counted, and an
image without a size changes the row's height after it was measured.

**Code:**

```css
/* yes */
.virtual-list { overflow-anchor: none; }
.virtual-list-row { margin: 0; }
```

```tsx
// yes: spacing the virtualizer knows about, and an image that keeps its size
useVirtualizer({ gap: 8, … });
<img src={url} width={320} height={180} alt="" />
```

**Check:** Scroll partway down. Make a row just above the screen taller (expand it, or load an
image in it). The row at the top of the screen does not move.

## 7. A fast scroll never shows a blank frame

`status: owner`

Draw 5 rows above and below the screen (`overscan: 5`). Keep each row cheap: memoise it, so a
scroll only renders the rows that just came into range, and do no layout reads or network calls in
a row's render. This holds with fixed and measured heights.

**Why:** Between a scroll and the next render the browser paints whatever is drawn. Without spare
rows a fling shows empty space for a frame, and a row that takes longer than one frame to render
makes the gap visible however many spare rows there are. With measured rows the risk is higher,
because a row's estimated place can be wrong until it is drawn.

**Code:**

```tsx
// yes
useVirtualizer({ overscan: 5, … });
const Row = memo(function Row({ item, start }) { … });
const renderRow = useCallback((item) => <MessageRow message={item} />, []);
```

**Check:** With 10,000 rows, flick the trackpad hard down and back up, drag the scrollbar from top
to bottom, and press End. No frame shows empty space between or after rows. With the React
profiler on, scrolling by one row renders one or two rows, not all of them.

## 8. Give the virtualizer the size up front, so the first frame has rows

`status: to try`

When the scroller's height is fixed, tell the virtualizer instead of waiting to measure it:
`initialRect`, and an `observeElementRect` that reports the fixed height. This matters most for a
list that mounts hidden: in a closed popover kept mounted, a dialog, a tab.

**Why:** A virtualizer that measures its scroller sees 0px while the list is hidden, draws no rows,
and only draws them after its `ResizeObserver` fires once the list is shown, so the first frame is
blank. The tests caught this in Chromium, WebKit and Firefox on 2026-12-07.

**Code:**

```tsx
// yes
const observeElementRect = useCallback((instance, onRect) => onRect({ width: instance.scrollElement?.clientWidth ?? 0, height: 480 }), []);
useVirtualizer({ initialRect: { width: 0, height: 480 }, observeElementRect, … });
```

**Check:** Open a popover whose list mounted while the popover was closed. Its first frame already
shows rows.

## 9. Keep the highlighted, focused and sticky rows drawn

`status: to try`

Pass a `rangeExtractor` that adds the keyboard-highlighted row, the row holding focus and the
current sticky heading to TanStack's range, even when they are off the screen.

**Why:** A row that is removed while it is highlighted breaks `aria-activedescendant`, so the next
arrow press has nothing to start from. A focused row that is removed sends focus to the page, and a
screen reader loses its place. A sticky heading that is removed disappears from the top.

**Code:**

```tsx
// yes
rangeExtractor: (range) => [...new Set([stickyIndex, activeIndex, focusedIndex, ...defaultRangeExtractor(range)])].filter((i) => i !== undefined).sort((a, b) => a - b),
```

**Check:** Focus a field inside a row, then scroll far away with the wheel. Focus stays in that
field. Highlight an option with the arrows and scroll it off the screen: the highlight is still
there and the next arrow press moves on from it.

## 10. Match the padding and the scroll padding

`status: owner`

Leave 8px above the first row and below the last (`paddingStart` and `paddingEnd`). Scroll padding
is that 8px, plus the sticky heading's height at the top when there is one. Set the same values in
CSS `scroll-padding` and in the virtualizer's `scrollPaddingStart` and `scrollPaddingEnd`.

**Why:** Without padding, the first and last rows touch the scroller's edges. Without scroll
padding, keyboard scrolling stops with the row under the sticky heading or flush at the bottom
edge. The browser's own scrolling (`scrollIntoView`, Page Down) reads the CSS value and
`scrollToIndex` reads the virtualizer's, so they must agree.

**Code:**

```tsx
// yes: a 28px sticky heading
useVirtualizer({ paddingStart: 8, paddingEnd: 8, scrollPaddingStart: 8 + 28, scrollPaddingEnd: 8, … });
<div style={{ scrollPaddingTop: 36, scrollPaddingBottom: 8 }} />
```

**Check:** Hold ArrowDown through a list with sticky headings, then hold ArrowUp. The highlighted
row always stays fully below the heading and at least 8px above the bottom edge.

## 11. Arrows move the highlight while focus stays put, and scroll only as far as needed

`status: owner`

In a combobox or a command menu, focus stays in the search field. ArrowUp and ArrowDown move a
highlight (`aria-activedescendant`) and the list scrolls with `scrollToIndex(index, { align: 'auto' })`,
which only scrolls when the row is not fully in view. Scrolling jumps (`behavior: 'instant'`),
never animates, even when the page sets `scroll-behavior: smooth`.

**Why:** Moving focus into the list takes the caret away, so the reader cannot keep typing. Aligning
every row to the top makes the list lurch on each press. A smooth scroll lags behind a held key, so
the highlight runs off the screen, and CSS `scroll-behavior: smooth` makes even `scrollTop = n`
animate.

**Code:**

```tsx
// yes
const scrollToFn = (offset, { adjustments = 0 }, instance) => instance.scrollElement?.scrollTo({ top: offset + adjustments, behavior: 'instant' });
useVirtualizer({ scrollToFn, … });
virtualizer.scrollToIndex(active, { align: 'auto' });
```

**Check:** Focus the search field and press ArrowDown 25 times. The caret stays in the field, the
list does not move until the highlight reaches the bottom, and each press lands at once.

## 12. A new filter goes back to the top, and scrolling stays inside the list

`status: to try`

When the search text or a filter changes, scroll to the top. Set `overscroll-behavior: contain` on
the scroller.

**Why:** A list kept at its old offset shows the middle of the new results, or empty space if they
are shorter. Without `contain`, scrolling past the end of a list in a popover scrolls the page
behind it.

**Code:**

```tsx
// yes
useLayoutEffect(() => virtualizer.scrollToOffset(0), [query]);
```

```css
.virtual-list { overscroll-behavior: contain; }
```

**Check:** Scroll down, then type in the search field. The results start at the top. Scroll past
the end of the list in a popover: the page behind does not move.

## 13. Adding or removing rows above the screen keeps the reader in place

`status: to try`

Before React draws new items, note the row at the top of the screen and how far it sits from the
top. Draw the new items around where that row moved to, and scroll so it sits at the same place.
`virtual-list.tsx` does this for any change to `items`.

**Why:** TanStack keeps the scroll offset when items change. A row inserted above the screen
pushes the reader's row down by its height, and a removed one pulls it up, so the text they were
reading jumps or disappears. Fixing it in an effect is too late: the render has already drawn and
measured the wrong rows for the old offset.

**Code:**

```tsx
// yes: before the render, find the reader's row by key and draw the range around its new place
const before = previousMeasurements.find((item) => item.end > scrollTop);
const moved = virtualizer.measurementsCache[indexOfKey.get(before.key)];
virtualizer.scrollOffset = moved.start - (before.start - scrollTop);
// then in useLayoutEffect: virtualizer.scrollToOffset(moved.start - (before.start - scrollTop))
```

**Check:** Scroll to the middle and add 5 rows to the top, then delete a row above the screen. The
row at the top of the screen stays where it was both times.

## 14. A chat log opens at the end, and follows new rows only while the reader is at the end

`status: to try`

Open at the last row. When rows are added to the end and the reader is at the end, scroll to the
new last row. When the reader has scrolled up, new rows and older history loaded at the top leave
them where they are (rule 13).

**Why:** A chat opened at the top shows the oldest message. Following new rows while the reader is
scrolled up yanks them away from what they are reading.

**Code:**

```tsx
// yes
<VirtualList items={messages} startAtEnd followOutput … />
```

**Check:** Open the chat: the newest message is at the bottom. Send one: it appears and stays in
view. Scroll up, then receive a message and load older ones: nothing on the screen moves.

## 15. Coming back to a list returns to the same row

`status: to try`

When the list unmounts (navigating away, closing a panel), save the scroll offset and TanStack's
measurements. Pass them back as `initialOffset` and `initialMeasurementsCache` when it mounts again.

**Why:** Measured rows forget their sizes when the list unmounts, so the saved offset alone lands
on the wrong row: every unmeasured row above it is back to its estimate.

**Code:**

```tsx
// yes
useVirtualizer({ initialOffset: saved?.offset, initialMeasurementsCache: saved?.measurements, … });
useLayoutEffect(() => () => save({ offset: virtualizer.scrollOffset, measurements: virtualizer.measurementsCache }), []);
```

**Check:** Scroll a list of measured rows far down, open an item, go back. The same row is at the
top of the screen, at the same place.

## 16. Rows that scroll in are drawn as they are, with no enter animation

`status: to try`

A row's mount animation (fade, slide, scale) runs only for a row that is new in the data, never
for one that just came into range.

**Why:** In a virtual list every scroll mounts rows. An enter animation then plays on every row
that scrolls in, the list shimmers, and a fast scroll shows half-faded rows: a blank frame by
another name.

**Code:**

```tsx
// no
<motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
```

**Check:** Flick the list. Every row that appears is fully opaque from its first frame.

## 17. Only the current section heading sticks, and its fade shows once rows are under it

`status: owner`

The heading of the section at the top of the screen is `position: sticky; top: 0`. Every other
heading scrolls with its rows. A 12px fade under the sticky heading appears only once rows scroll
under it (`data-stuck`), easing in over 150ms with opacity only, so there is no fade at the top of
the list.

**Why:** Several sticky headings stack up or fight for the top. A fade at rest is a smudge over the
first row. Track "stuck" from the scroll event: TanStack only re-renders when the drawn range
changes, so a value read in render lags behind a slow scroll.

**Code:**

```css
.virtual-list-row[data-sticky] { position: sticky; z-index: 1; background: var(--virtual-list-bg); }
.virtual-list-row[data-sticky]::after { opacity: 0; transition: opacity 150ms ease-out; }
.virtual-list-row[data-stuck]::after { opacity: 1; }
```

**Check:** At the top of the list there is one heading and no fade. Scroll 12px: the fade appears.
Scroll into a later section: its heading replaces the first at the top.

## 18. Show a skeleton only when loading takes over 150ms, at the list's full height

`status: to try`

While the items load, wait 150ms before showing a skeleton. It fills the scroller's full height,
clips its rows (`overflow: hidden`) and shows no scrollbar.

**Why:** A skeleton that flashes for 50ms looks like a glitch. A short skeleton makes the panel
grow when the list arrives, and a scrollbar on a skeleton suggests content that is not there.

**Code:**

```tsx
// yes
const late = useAfter(150, loading);
<div className="skeleton" style={{ height: 480, overflow: 'hidden' }}>{late && rows}</div>
```

**Check:** Throttle the network to Fast 4G and open the list: a skeleton the list's height appears,
with no scrollbar. On a fast connection no skeleton flashes.

**Note:** For infinite scroll, start loading the next page when the last drawn row is within 5 rows
of the end, so the reader does not hit the bottom and wait.

## 19. Screen readers hear the whole list's size

`status: to try`

Each row carries `aria-setsize` (the full item count) and `aria-posinset` (its position, from 1).
The scroller has the list's role (`list`, or `listbox` for options) and a label; the spacer between
them is `role="presentation"`.

**Why:** A screen reader counts only the rows in the page, so without these it announces "item 3
of 20" in a list of 10,000.

**Code:**

```tsx
// yes
<div role="list" aria-label="Messages">
  <div role="presentation">
    <div role="listitem" aria-setsize={items.length} aria-posinset={index + 1}>…</div>
```

**Check:** With VoiceOver on, move into the list halfway down. It announces the row's real
position and the full count.

## Done when

Run these in the project, on the real screen. Each line names the rule it proves.

**Any browser, light and dark mode**

- [ ] The longest list has about 20 row elements in DevTools, not one per item (rules 1, 2).
- [ ] Flick the trackpad hard, drag the scrollbar top to bottom, and press End: no frame shows
      empty space, with fixed and with measured rows (rule 7).
- [ ] Rows of different heights sit exactly their gap apart after jumping to the middle, the end,
      and after narrowing the window (rules 5, 6).
- [ ] A row just above the screen grows, and nothing on the screen moves (rule 6).
- [ ] Typed text in a row survives scrolling it away and back, and a row added above it keeps its
      element (rule 3).
- [ ] A list in a popover that mounted closed shows rows in its first frame (rule 8).
- [ ] Rows added to or removed from above the screen leave the top row where it was (rule 13).
- [ ] A chat opens at the newest message, follows new ones only while at the end, and stays put
      while scrolled up (rule 14).
- [ ] Leaving and coming back lands on the same row (rule 15).
- [ ] Rows that scroll in are fully opaque in their first frame (rule 16).
- [ ] One heading sticks, its fade shows only once rows are under it (rule 17).
- [ ] A slow load shows a full-height skeleton after 150ms with no scrollbar; a fast one shows none
      (rule 18).

**Keyboard**

- [ ] In the search field, the arrows move the highlight, the caret stays in the field, and the
      list scrolls only when the highlight reaches an edge, at once (rule 11).
- [ ] Holding ArrowDown then ArrowUp, the highlight never goes under the sticky heading or within
      8px of the bottom (rule 10).
- [ ] A highlighted option and a focused field stay put when scrolled off the screen (rule 9).
- [ ] Typing a new filter starts the results at the top (rule 12).

**Screen reader (VoiceOver: Cmd+F5)**

- [ ] Halfway down, a row is announced with its real position and the full count (rule 19).

**iPhone, Safari**

- [ ] A hard flick and a scroll to the end show no blank frame and no stutter (rule 7).
- [ ] Scrolling past the end of a list in a sheet or popover does not move the page (rule 12).

## Tests

[`assets/virtualization/test.mjs`](assets/virtualization/test.mjs) checks rules 1 to 19 against
`virtual-list.tsx` on [`test.html`](assets/virtualization/test.html), in Chromium, WebKit and
Firefox. Its blank check measures every frame: it jumps the scroll offset to 45 places on 45
frames (what a scrollbar drag does) and flicks the wheel, and on every frame finds the tallest
stretch of the screen no row covers. That runs on 10,000 fixed rows and on 2,000 measured rows of
1 to 10 lines. Rule 8's "no" is a plain `useVirtualizer` mounted hidden, which paints an empty
first frame; rule 11's list sits under `scroll-behavior: smooth` to prove the jump. The page is a
small React app, `test-app.tsx`, with one case per `?case=`, which `scripts/build-fixtures.mjs`
bundles into `.build/`. Whether a list is long enough to virtualize (rule 1), how a flick feels on
a phone and what a screen reader says are checked by hand.

## Sources

- Fireflies dashboard emoji picker, `dashboard-ff` `client/shared/emoji_picker/EmojiPicker.tsx` and
  `EmojiPicker.styled.ts`, merged in [firefliesai/dashboard-ff#14173](https://github.com/firefliesai/dashboard-ff/pull/14173):
  the virtualizer options (`overscan: 4`, padding and scroll padding, the pinned-row
  `rangeExtractor`, the fixed `observeElementRect`, the jumping `scrollToFn`) and the sticky
  heading with its stuck-only fade. The owner set rules 10 and 11 ("scroll padding for top & bottom
  too", "arrow should work inside the text input") and rule 17's fade in that work, and rules 5 and
  7 ("what if the item is not fixed height", "trying scrolling fast make sure to not have any
  blanks") when asking for this recipe on 2026-12-07. Overscan is 5 here, for measured rows.
- TanStack Virtual by Tanner Linsley: https://github.com/TanStack/virtual (MIT), and its docs on
  dynamic sizing, `measureElement` and `rangeExtractor` for sticky items: https://tanstack.com/virtual/latest/docs.
  `assets/virtualization/virtual-list.tsx` wraps it.
