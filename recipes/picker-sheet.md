---
name: picker-sheet
title: Picker sheet
summary: The same select, searchable combobox, or action menu opens next to its trigger on desktop and from the bottom of the screen on a phone.
use-when: You build or change a select, searchable combobox, dropdown action menu, or a
  presentation prop that switches an anchored popover to a bottom sheet or drawer on phones.
tested-with: Native HTML dialog and popover; Playwright Chromium, WebKit and Firefox
---

# Picker sheet

On a phone, bring the choices into thumb reach instead of squeezing them under a trigger.
Keep the anchored popover on desktop.

Use this for Select, Combobox and DropdownMenu. It does not change context menus, menubars,
or dialogs in general.

Each rule has a status. `owner` rules are settled. `to try` rules are still being decided;
follow them, and flag the case in your summary.

## Setup

| Stack | Use |
|---|---|
| React with Light UI | Use the existing Select, Combobox, or DropdownMenu with `presentation` on `Content` (1.0.0-beta.25 or later). Set the app default on `LuiProvider`; pass `sheetTitle` where the sheet needs a heading. |
| React with Base UI | Keep the existing Select, Combobox, or Menu root. Use Drawer for the sheet surface and gesture, not as a second owner of focus or picker state. |
| Other stacks | Keep your accessible picker primitive. Give it an anchored popover host and a bottom-sheet host. On the web, use a native popover and a bottom-aligned dialog if the stack has no overlay primitive; a dialog alone does not provide a swipe gesture. See the [browser fixture](assets/picker-sheet/test.html) for the layout and presentation switch. |

In an app already using Light UI, no new package is needed:

```tsx
import { LuiProvider } from '@firefliesai/light-ui/configs';
import { Combobox } from '@firefliesai/light-ui/primitives';

<LuiProvider presentation="auto">
  {/* Inside an existing Combobox.Root, with its usual trigger and items: */}
  <Combobox.Content sheetTitle="Assignee" search={<Combobox.Search placeholder="Search people" />}>
    {items}
  </Combobox.Content>
</LuiProvider>
```

With Base UI, install `@base-ui/react` if it isn't already present. Import `Drawer` from
`@base-ui/react/drawer`. Use `Drawer.Content` as the sheet's portal destination and let
the picker own keyboard and focus behavior.

## 1. Anchor on desktop and dock to the bottom on a phone

`status: owner`

Offer `popover`, `sheet` and `auto`. In `auto`, a phone gets the bottom sheet; desktop
gets the same popover it had before. A sheet is attached to the bottom edge, not centered.

**Why:** A phone can run out of space under its trigger; opening at the bottom leaves room
for choices and puts them in reach. A desktop popover keeps the choices beside their field.

**Code:**

```css
.picker-sheet { position: fixed; inset: auto 0 0; inline-size: 100%; margin: 0; }
```

**Check:** Open the same picker at 390px with touch and at 1280px with a mouse. The first
surface meets the bottom edge; the second sits next to the trigger.

## 2. Opt into auto and let each picker override it

`status: to try`

Keep `popover` as the library default. Let the app opt into `auto`, optionally under a
rollout flag, and let an explicit picker override win. In `auto`, use
`(max-width: 767px) and (pointer: coarse)`: narrow mouse windows and touch tablets at
768px and up stay anchored. Read and subscribe to the query only for `auto`; use a
popover for a server render with no media-query result.

**Why:** Width alone puts narrow desktop windows in sheets; touch alone puts wide
tablets in sheets. An explicit override preserves the exceptions during rollout.

**Code:**

```js
const presentation = pickerPresentation ?? appPresentation ?? 'popover';
const surface = presentation === 'auto'
  ? (matchMedia('(max-width: 767px) and (pointer: coarse)').matches ? 'sheet' : 'popover')
  : presentation;
```

**Check:** At 767px and 768px with touch, open an auto picker. It is a sheet only at
767px. At 390px with a fine pointer it is a popover. Force either mode against the
opposite app default; the local setting wins.

## 3. Switch the host, not the picker

`status: to try`

Use the same trigger, selection state, search, list semantics, and actions in both
presentations. In the sheet, drop popover positioning, width caps and zoom motion.
Keep a backdrop and swipe-down dismissal, but don't add a second focus trap around
the picker. A row click or tap picks the row; it must not be mistaken for a swipe.

**Why:** Two pickers drift: one loses a search behavior, keyboard shortcut, or
selection. Two overlays both trying to return focus can also fight on dismissal.

**Code:**

```js
// Move the same live picker content into the chosen host before opening it.
activeHost.append(pickerContent);
activeHost.open();
```

**Check:** Filter and pick a result in both modes, reopen, and verify the value
survives. Escape and backdrop dismissal do not commit a new value and return focus to
the trigger. On touch, scroll the list, then swipe down from the handle to dismiss.

## 4. Put submenus in the same sheet with a Back control

`status: owner`

Opening a submenu in a sheet replaces its rows and title in place. Back restores
the parent rows and puts focus back on the row that opened the submenu. The desktop
popover keeps its anchored submenu.

**Why:** A second sheet hides the first and makes it unclear whether Back should
go up one level or close the picker.

**Code:**

```html
<header>
  <button type="button" aria-label="Back">‹</button>
  <h2>Open recent</h2>
</header>
<!-- Replace this sheet's rows. Do not open a second dialog. -->
```

**Check:** Open a child menu on a phone. There is still one sheet. Back returns to
the parent; choosing a child action dismisses the sheet.

## 5. Title the sheet and keep its cards quiet

`status: owner`

Name the field or actions in the sheet heading. Give each group an outlined card with
its label above it. Use a neutral check, not an accent fill, on the selected row.
Use the dialog surface in dark mode and keep the outline low-contrast. If a sheet
has a footer action, match the search and card treatment rather than adding a divider.
If a heading is deliberately omitted, leave room for the search outline.

**Why:** The trigger may be out of sight. The title gives the choices context, the
outline separates groups, and the check carries selection without tinting the list.

**Code:**

```html
<h2 id="picker-title">Assignee</h2>
<h3 id="team-label">Design</h3>
<div class="picker-card" role="group" aria-labelledby="team-label">
  <button aria-pressed="true">Kim <span aria-hidden="true">✓</span></button>
</div>
```

In Light UI, groups sit 16px apart, rows are at least 52px high, and the search
and standalone footer action are 44px high with 14px card rounding. Keep bulk
text actions as text actions. Filtering removes empty groups and their headings.

**Check:** On a 390px phone in light and dark mode, check a titled picker with
two groups and a selected row. Filter away one group and its heading. Check that
the untitled version's search outline isn't clipped.

## 6. Fade the scrolling cards right to the edge

`status: owner`

Put the [overflow fade](overflow-fade.md) on the list scroller, not on the sheet
or an overlay drawn above the rows. At the top the scroller's fade meets the
search edge. When more rows lie below, the card runs flush into the lower fade;
when the last row scrolls into view, the fade leaves and the rounded end shows.
Put a footer outside the scroller.

**Why:** A flat or painted cutoff looks like the end of the list. Masking the
card itself lets the real sheet surface show through, in both themes.

**Code:**

```html
<input type="search" aria-label="Search choices">
<div class="picker-list fade-y" style="min-height: 0; overflow-y: auto">…</div>
<footer>…</footer>
```

**Check:** Inspect a 24px fade midway down a long list. At the end, the bottom
edge is hard and rounded. A list that fits does not fade.

## 7. Give the keyboard space without losing search or actions

`status: to try`

Let a long sheet grow to 85% of the dynamic viewport before search is focused.
On focus, expand toward the top rather than making a short sheet shorter. Keep
the search and footer outside the shrinking list. Lift the footer above the
software keyboard, or inset the list if there is no footer. Keep the sheet and
its backdrop attached to the screen when Safari pans the visual viewport.

**Why:** Reducing the list by the keyboard's height can leave very few rows.
If the footer shares that scroller, it can become unreachable while typing.
On 2026-12-20, Chromium moved the native fixture's sheet as soon as the input
lost focus, so the row moved out from under the pointer between press and release.

**Code:**

```css
.picker-sheet { max-block-size: 85dvh; }
.picker-sheet[data-search-engaged] { block-size: 100dvh; max-block-size: 100dvh; }
.picker-list { min-block-size: 0; overflow-y: auto; }
.picker-footer {
  padding-block-end: max(env(safe-area-inset-bottom), var(--keyboard-inset, 0px));
}
```

Use the drawer library's keyboard inset where available. Don't subtract the
keyboard from a boundary that already tracks the visible viewport. If focus
drives expansion, keep it stable through a row or footer press. The native
example keeps the expanded height until the picker closes.

**Check:** In iPhone Safari, with the hardware keyboard disconnected in the
simulator, focus search and type in a long list. The header stays on screen,
the last result can be scrolled into view, and a footer action can be tapped
without dismissing the keyboard first.

## Done when

**Any browser, 390px touch and 1280px mouse**

- [ ] The sheet meets the bottom on a phone and the popover stays anchored on desktop (rule 1).
- [ ] The 767px/768px boundary, fine pointer, and both explicit overrides work (rule 2).
- [ ] Filtering, committing a value, and dismissing retain their behavior in both hosts (rule 3).
- [ ] The submenu uses one sheet; Back restores the parent (rule 4).

**390px, light and dark mode**

- [ ] The title, group cards, neutral check and footer are readable, and the untitled input is unclipped (rule 5).
- [ ] The masked edge fades only with content beyond it; the final row has a rounded end (rule 6).

**Phone, software keyboard**

- [ ] Scroll the list without moving the sheet; swipe the handle to dismiss (rule 3).
- [ ] With the keyboard open, search stays visible and the last row and footer are reachable (rule 7).

## Tests

[`assets/picker-sheet/test.mjs`](assets/picker-sheet/test.mjs) measures the native web
example's geometry, overrides, search and selection, submenu, cards and scroll edges,
and a synthetic keyboard inset. In a project, repeat the checks with its actual picker
and drawer. Check gesture feel, screen reader announcements and the real software
keyboard by hand; desktop WebKit does not reproduce iPhone Safari's keyboard and toolbar.

## Sources

- The owner's responsive-picker request and feedback during the [picker rollout](https://github.com/firefliesai/light-ui/pull/165) informed rules 1 and 4–6. The rule examples are original, not copied from the implementation.
- Light UI's presentation work and the [consumer rollout](https://github.com/firefliesai/dashboard-ff/pull/16453) informed rules 2, 3 and 7.
- [Overflow fade](overflow-fade.md) is the existing recipe for the mask in rule 6.
