// Tests for recipes/virtualization.md, run against assets/virtualization/virtual-list.tsx.
// test-app.tsx is bundled into .build/ by scripts/build-fixtures.mjs before the tests run.
// Whether a list is long enough to virtualize (rule 1's judgement), how a flick feels on a phone
// and what a screen reader says are checked by hand.
import { test, expect } from '@playwright/test';

const HEIGHT = 320;
const list = (p) => p.locator('.virtual-list').first();

/** In-page helpers: how big a gap the drawn rows leave on screen, and a frame-by-frame watcher. */
function helpers() {
  // The tallest stretch of the list's visible content area that no row covers, in px.
  window.gapIn = (el) => {
    const view = el.getBoundingClientRect();
    const spacer = el.firstElementChild.getBoundingClientRect();
    const from = Math.max(view.top, spacer.top + 8);
    const to = Math.min(view.bottom, spacer.bottom - 8);
    const rows = [...el.querySelectorAll('[data-index]')]
      .map((row) => row.getBoundingClientRect())
      .filter((box) => box.height > 0)
      .sort((a, b) => a.top - b.top);
    let reach = from;
    let worst = 0;
    for (const box of rows) {
      if (box.bottom <= reach) continue;
      if (box.top > reach) worst = Math.max(worst, Math.min(box.top, to) - reach);
      reach = Math.max(reach, box.bottom);
      if (reach >= to) break;
    }
    return Math.max(worst, to - reach);
  };
  const frameReport = (el, report) => {
    report.frames++;
    report.gap = Math.max(report.gap, window.gapIn(el));
    for (const row of el.querySelectorAll('[data-index]')) {
      if (Number(getComputedStyle(row).opacity) !== 1 || row.getAnimations({ subtree: true }).length) report.animated++;
    }
  };
  // Set scrollTop to each offset on its own frame, and measure every frame in between.
  window.jumpThrough = (el, offsets) =>
    new Promise((resolve) => {
      const report = { frames: 0, gap: 0, animated: 0 };
      let i = 0;
      const tick = () => {
        frameReport(el, report);
        if (i === offsets.length) return resolve(report);
        el.scrollTop = offsets[i++];
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  // Measure every frame for `ms`, while the test scrolls with the wheel.
  window.watch = (el, ms) =>
    new Promise((resolve) => {
      const report = { frames: 0, gap: 0, animated: 0 };
      const end = performance.now() + ms;
      const tick = () => {
        frameReport(el, report);
        if (performance.now() > end) resolve(report);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  // Wait until the drawn rows stop moving: measuring a row can correct the scroll for a frame or two.
  window.settle = (el) =>
    new Promise((resolve) => {
      const shape = () => [el.scrollTop, ...[...el.querySelectorAll('[data-index]')].map((row) => `${row.dataset.index}:${row.getBoundingClientRect().top}`)].join();
      let last = shape();
      let still = 0;
      let left = 60;
      const tick = () => {
        const now = shape();
        still = now === last ? still + 1 : 0;
        last = now;
        if (still >= 3 || !--left) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  window.frames = (n = 2) => new Promise((r) => (function next(k) { k ? requestAnimationFrame(() => next(k - 1)) : r(); })(n));
}

async function open(p, name, query = '') {
  await p.addInitScript(helpers);
  await p.goto(new URL(`./test.html?case=${name}${query}`, import.meta.url).href);
  await expect(list(p).locator('[data-index]').first()).toBeVisible();
}

const frames = (p, n = 2) => p.evaluate((n) => window.frames(n), n);
const settle = (p) => list(p).evaluate((el) => window.settle(el));

/** Scroll the list to `top` and let the virtualizer draw and measure. */
async function scrollTo(p, top) {
  await list(p).evaluate((el, top) => el.scrollTo({ top, behavior: 'instant' }), top);
  await settle(p);
}

/** The drawn rows in order, with their box relative to the list's viewport and their id. */
const drawn = (p) =>
  list(p).evaluate((el) => {
    const view = el.getBoundingClientRect();
    return [...el.querySelectorAll('[data-index]')]
      .map((row) => {
        const box = row.getBoundingClientRect();
        return { index: Number(row.dataset.index), id: row.querySelector('[data-id]')?.dataset.id, top: box.top - view.top, bottom: box.bottom - view.top, sticky: row.hasAttribute('data-sticky') };
      })
      .sort((a, b) => a.index - b.index);
  });

/** The first row whose top is on screen: what the reader is looking at. */
const firstOnScreen = async (p) => (await drawn(p)).find((row) => !row.sticky && row.top >= 0);

/** Offsets a scrollbar drag or a fling would pass through: big jumps both ways and both ends. */
function jumps(max) {
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  return [...Array.from({ length: 40 }, () => Math.round(random() * max)), max, 0, max / 2, max, 0];
}

/** Flick the wheel hard down then up for a second, measuring every frame. */
async function flick(p) {
  const box = await list(p).boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const watching = list(p).evaluate((el) => window.watch(el, 1200));
  for (let i = 0; i < 12; i++) {
    await p.mouse.wheel(0, i < 8 ? 3000 : -3000);
    await p.waitForTimeout(40);
  }
  return watching;
}

test.describe('fixed heights', () => {
  test.beforeEach(({ page: p }) => open(p, 'fixed'));

  test('rule 1: ten thousand rows, only the ones near the screen are in the page', async ({ page: p }) => {
    expect(await list(p).locator('[data-index]').count()).toBeLessThan(30);
  });

  test('rule 2: one fixed-height scroller, a spacer as tall as the list, rows moved by transform', async ({ page: p }) => {
    const css = await list(p).evaluate((el) => {
      const row = el.querySelector('[data-index]');
      const s = getComputedStyle(el);
      return { height: el.clientHeight, overflowY: s.overflowY, anchor: s.overflowAnchor, spacer: el.firstElementChild.offsetHeight, position: getComputedStyle(row).position, transform: getComputedStyle(row).transform };
    });
    expect(css.height).toBe(HEIGHT);
    expect(css.overflowY).toBe('auto');
    expect(css.anchor).toBe('none');
    expect(css.spacer).toBe(10_000 * 36 + 16);
    expect(css.position).toBe('absolute');
    expect(css.transform).toMatch(/^matrix/);
  });

  test('rule 4: known heights are exact, so the scrollbar never changes length', async ({ page: p }) => {
    const total = () => list(p).evaluate((el) => el.scrollHeight);
    const before = await total();
    await scrollTo(p, 200_000);
    await scrollTo(p, 360_000);
    expect(await total()).toBe(before);
    const rows = await drawn(p);
    for (const [a, b] of rows.slice(1).map((row, i) => [rows[i], row])) expect(b.top - a.bottom).toBeCloseTo(0, 1);
  });

  test('rule 7: jumping anywhere, the way a scrollbar drag does, never shows a blank frame', async ({ page: p }) => {
    const max = await list(p).evaluate((el) => el.scrollHeight - el.clientHeight);
    const report = await list(p).evaluate((el, offsets) => window.jumpThrough(el, offsets), jumps(max));
    expect(report.frames).toBeGreaterThan(40);
    expect(report.gap).toBeLessThanOrEqual(0.5);
  });

  test('rule 7: a hard wheel flick never shows a blank frame', async ({ page: p }) => {
    const report = await flick(p);
    expect(await list(p).evaluate((el) => el.scrollTop)).toBeGreaterThan(1000);
    expect(report.gap).toBeLessThanOrEqual(0.5);
  });

  test('rule 7: scrolling renders only the rows that came into range', async ({ page: p }) => {
    await scrollTo(p, 3600);
    await p.evaluate(() => (window.renders = {}));
    await scrollTo(p, 3600 + 36 * 2);
    const renders = await p.evaluate(() => window.renders);
    expect(Object.keys(renders).length).toBeLessThanOrEqual(2);
    for (const n of Object.values(renders)) expect(n).toBeLessThanOrEqual(2);
  });

  test('rule 16: rows that scroll in are drawn as they are, with nothing animating', async ({ page: p }) => {
    const report = await flick(p);
    expect(report.animated).toBe(0);
  });

  test('rule 19: every row carries the full list size and its own position', async ({ page: p }) => {
    await scrollTo(p, 36 * 5000);
    const rows = await list(p).evaluate((el) =>
      [...el.querySelectorAll('[data-index]')].map((row) => [row.getAttribute('role'), row.getAttribute('aria-setsize'), Number(row.getAttribute('aria-posinset')) - Number(row.dataset.index)]),
    );
    for (const [role, size, offByOne] of rows) expect([role, size, offByOne]).toEqual(['listitem', '10000', 1]);
    expect(await list(p).evaluate((el) => [el.getAttribute('role'), el.firstElementChild.getAttribute('role')])).toEqual(['list', 'presentation']);
  });
});

test.describe('measured heights', () => {
  test.beforeEach(({ page: p }) => open(p, 'measured'));

  const expectStacked = async (p) => {
    const rows = await drawn(p);
    expect(rows.length).toBeGreaterThan(2);
    for (let i = 1; i < rows.length; i++) expect(rows[i].top - rows[i - 1].bottom, `rows ${rows[i - 1].index} and ${rows[i].index}`).toBeCloseTo(8, 0);
  };

  test('rule 5: rows of any height stack with an exact 8px gap, before and after the width changes', async ({ page: p }) => {
    for (const index of [0, 500, 1999]) {
      await p.evaluate((i) => window.api.scrollToIndex(i), index);
      await settle(p);
      await expectStacked(p);
    }
    const tall = async () => (await drawn(p)).reduce((sum, row) => sum + row.bottom - row.top, 0);
    await p.evaluate(() => window.api.scrollToIndex(500));
    await settle(p);
    const wide = await tall();
    await p.evaluate(() => window.api.width(240));
    await settle(p);
    await expectStacked(p);
    expect(await tall()).toBeGreaterThan(wide);
  });

  test('rule 6: a row above the screen grows and what the reader sees does not move', async ({ page: p }) => {
    await scrollTo(p, 10_000);
    const before = await firstOnScreen(p);
    const above = (await drawn(p)).find((row) => row.index === before.index - 2);
    const margins = await list(p).evaluate((el) => [...el.querySelectorAll('[data-index]')].map((row) => getComputedStyle(row).marginTop + getComputedStyle(row).marginBottom));
    expect(new Set(margins)).toEqual(new Set(['0px0px']));
    await p.evaluate((id) => window.api.grow(id), above.id);
    await settle(p);
    const after = (await drawn(p)).find((row) => row.id === before.id);
    const grown = (await drawn(p)).find((row) => row.id === above.id);
    expect(grown.bottom - grown.top).toBeGreaterThan(above.bottom - above.top + 20);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
  });

  test('rule 7: jumping anywhere never shows a blank frame, while rows are still being measured', async ({ page: p }) => {
    const max = await list(p).evaluate((el) => el.scrollHeight - el.clientHeight);
    const report = await list(p).evaluate((el, offsets) => window.jumpThrough(el, offsets), jumps(max));
    expect(report.gap).toBeLessThanOrEqual(8.5);
  });

  test('rule 7: a hard wheel flick never shows a blank frame, while rows are still being measured', async ({ page: p }) => {
    const report = await flick(p);
    expect(report.gap).toBeLessThanOrEqual(8.5);
  });

  test('rule 3: rows keep their element and what was typed in them', async ({ page: p }) => {
    const input = p.getByLabel('Reply to n3', { exact: true });
    await input.fill('hello');
    await list(p).locator('[data-id="n3"]').evaluate((el) => (el.parentElement.marked = true));
    await p.evaluate(() => window.api.prepend(2));
    await frames(p);
    expect(await list(p).locator('[data-id="n3"]').evaluate((el) => el.parentElement.marked)).toBe(true);
    await input.blur();
    await scrollTo(p, 60_000);
    await expect(input).toHaveCount(0);
    await scrollTo(p, 0);
    await expect(p.getByLabel('Reply to n3', { exact: true })).toHaveValue('hello');
  });

  test('rule 9: a focused row stays in the page while it is scrolled far away', async ({ page: p }) => {
    await p.getByLabel('Reply to n2', { exact: true }).focus();
    await scrollTo(p, 80_000);
    await settle(p);
    expect(await p.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Reply to n2');
    expect(await p.evaluate(() => document.activeElement?.isConnected)).toBe(true);
  });

  test('rule 13: adding and removing rows above the screen keeps the reader in place', async ({ page: p }) => {
    await scrollTo(p, 30_000);
    const before = await firstOnScreen(p);
    await p.evaluate(() => window.api.prepend(5));
    await settle(p);
    let after = (await drawn(p)).find((row) => row.id === before.id);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    await p.evaluate(() => window.api.remove('n10'));
    await settle(p);
    after = (await drawn(p)).find((row) => row.id === before.id);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
  });

  test('rule 15: closing and reopening the list comes back to the same row', async ({ page: p }) => {
    await scrollTo(p, 70_000);
    const before = await firstOnScreen(p);
    await p.evaluate(() => window.api.unmount());
    await expect(list(p)).toHaveCount(0);
    await p.evaluate(() => window.api.mount());
    await settle(p);
    const after = await firstOnScreen(p);
    expect(after.id).toBe(before.id);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
  });
});

test.describe('sections and keyboard', () => {
  test.beforeEach(({ page: p }) => open(p, 'sections'));

  const search = (p) => p.getByRole('combobox', { name: 'Search' });
  const active = (p) =>
    list(p).evaluate((el) => {
      const id = document.activeElement?.getAttribute('aria-activedescendant');
      const row = id && document.getElementById(id);
      const view = el.getBoundingClientRect();
      return row && { top: row.getBoundingClientRect().top - view.top, bottom: row.getBoundingClientRect().bottom - view.top, marked: row.hasAttribute('data-active'), scrollTop: el.scrollTop };
    });

  test('rule 10: the CSS scroll padding matches the virtualizer: 36px under the heading, 8px at the bottom', async ({ page: p }) => {
    const pad = await list(p).evaluate((el) => [getComputedStyle(el).scrollPaddingTop, getComputedStyle(el).scrollPaddingBottom]);
    expect(pad).toEqual(['36px', '8px']);
    await search(p).focus();
    for (let i = 0; i < 40; i++) {
      await p.keyboard.press('ArrowDown');
      await frames(p, 1);
      const row = await active(p);
      expect(row.bottom).toBeLessThanOrEqual(HEIGHT - 8 + 0.5);
      expect(row.top).toBeGreaterThanOrEqual(0);
    }
    for (let i = 0; i < 30; i++) {
      await p.keyboard.press('ArrowUp');
      await frames(p, 1);
      const row = await active(p);
      if (row.scrollTop > 0) expect(row.top).toBeGreaterThanOrEqual(36 - 0.5);
    }
  });

  test('rule 11: arrows move the highlight with focus kept in search, scrolling only as needed and at once', async ({ page: p }) => {
    await search(p).focus();
    await p.keyboard.press('ArrowDown');
    await frames(p, 1);
    expect((await active(p)).scrollTop).toBe(0);
    for (let i = 0; i < 25; i++) await p.keyboard.press('ArrowDown');
    await frames(p, 1);
    const now = await active(p);
    await expect(search(p)).toBeFocused();
    expect(now.marked).toBe(true);
    expect(now.bottom).toBeLessThanOrEqual(HEIGHT - 8 + 0.5);
    // The list asks for smooth scrolling in CSS; the scroll must already be done, not mid-way.
    await p.waitForTimeout(400);
    expect((await active(p)).scrollTop).toBe(now.scrollTop);
  });

  test('rules 9 and 11: the highlighted row stays in the page after the list scrolls away from it', async ({ page: p }) => {
    await search(p).focus();
    await p.keyboard.press('ArrowDown');
    await scrollTo(p, 15_000);
    expect(await active(p)).not.toBeNull();
  });

  test('rule 12: a new filter goes back to the top, and scrolling stays inside the list', async ({ page: p }) => {
    await scrollTo(p, 5000);
    await search(p).fill('apple');
    await frames(p, 2);
    expect(await list(p).evaluate((el) => el.scrollTop)).toBe(0);
    expect(await list(p).evaluate((el) => getComputedStyle(el).overscrollBehaviorY)).toBe('contain');
  });

  test('rule 17: one heading sticks, and its fade shows only once rows are under it', async ({ page: p }) => {
    const heading = () =>
      list(p).evaluate((el) => {
        const sticky = el.querySelectorAll('[data-sticky]');
        const row = sticky[0];
        return { count: sticky.length, stuck: row.hasAttribute('data-stuck'), top: row.getBoundingClientRect().top - el.getBoundingClientRect().top, fade: Number(getComputedStyle(row, '::after').opacity), text: row.textContent };
      });
    let now = await heading();
    expect(now).toMatchObject({ count: 1, stuck: false, fade: 0, text: 'Section 1' });
    await scrollTo(p, 4);
    expect((await heading()).stuck).toBe(false);
    await scrollTo(p, 12);
    expect((await heading()).stuck).toBe(true);
    await scrollTo(p, 2000);
    await p.waitForTimeout(250);
    now = await heading();
    expect(now).toMatchObject({ count: 1, stuck: true, fade: 1 });
    expect(now.top).toBeCloseTo(0, 0);
    expect(now.text).toMatch(/^Section \d+$/);
    expect(now.text).not.toBe('Section 1');
  });
});

test.describe('chat', () => {
  test.beforeEach(({ page: p }) => open(p, 'chat'));

  const state = (p) =>
    list(p).evaluate((el) => {
      const rows = [...el.querySelectorAll('[data-index]')].sort((a, b) => a.dataset.index - b.dataset.index);
      const last = rows.at(-1).getBoundingClientRect();
      return { atEnd: el.scrollTop + el.clientHeight >= el.scrollHeight - 2, lastVisible: last.bottom <= el.getBoundingClientRect().bottom + 0.5, lastIndex: Number(rows.at(-1).dataset.index) };
    });

  test('rule 14: opens at the newest message and follows new ones while at the end', async ({ page: p }) => {
    await settle(p);
    expect(await state(p)).toMatchObject({ atEnd: true, lastVisible: true, lastIndex: 299 });
    await p.evaluate(() => window.api.append());
    await settle(p);
    expect(await state(p)).toMatchObject({ atEnd: true, lastVisible: true, lastIndex: 300 });
  });

  test('rule 14: scrolled up, new and older messages leave the reader where they are', async ({ page: p }) => {
    await settle(p);
    await list(p).evaluate((el) => el.scrollBy({ top: -2000, behavior: 'instant' }));
    await settle(p);
    const before = await firstOnScreen(p);
    await p.evaluate(() => window.api.append());
    await settle(p);
    let after = (await drawn(p)).find((row) => row.id === before.id);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    await p.evaluate(() => window.api.older(20));
    await settle(p);
    after = (await drawn(p)).find((row) => row.id === before.id);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
  });
});

test.describe('mounted hidden', () => {
  test('rule 8: a list with a known size draws its rows in the first frame it is shown; one that waits to measure does not', async ({ page: p }) => {
    await p.addInitScript(helpers);
    await p.goto(new URL('./test.html?case=hidden', import.meta.url).href);
    await p.waitForTimeout(300);
    const first = await p.evaluate(
      () =>
        new Promise((resolve) => {
          window.api.show();
          const frame = document.querySelector('.frame');
          const tick = () => {
            if (frame.offsetHeight === 0) return requestAnimationFrame(tick);
            const variant = (name) => {
              const el = document.querySelector(`[data-variant="${name}"] .virtual-list`);
              return { rows: el.querySelectorAll('[data-index]').length, gap: window.gapIn(el) };
            };
            resolve({ fixed: variant('fixed'), observed: variant('observed') });
          };
          requestAnimationFrame(tick);
        }),
    );
    expect(first.fixed.rows).toBeGreaterThan(8);
    expect(first.fixed.gap).toBeLessThanOrEqual(0.5);
    // The "no": the plain virtualizer measured 0px while hidden and paints an empty first frame.
    expect(first.observed.rows).toBe(0);
  });
});

test.describe('loading', () => {
  // Starts before the page's own scripts, so the first frame of the skeleton is seen.
  function recordTimeline() {
    const seen = (window.timeline = {});
    const start = performance.now();
    const tick = () => {
      const t = performance.now() - start;
      const skeleton = document.querySelector('.skeleton');
      if (skeleton && seen.skeleton === undefined) seen.skeleton = t;
      if (skeleton?.hasAttribute('data-shown') && seen.shown === undefined) {
        seen.shown = t;
        seen.box = { height: skeleton.offsetHeight, scrollbar: skeleton.offsetWidth - skeleton.clientWidth, overflow: getComputedStyle(skeleton).overflowY };
      }
      if (document.querySelector('.virtual-list [data-index]')) seen.rows ??= t;
      if (t < 1000) requestAnimationFrame(tick);
      else seen.done = true;
    };
    requestAnimationFrame(tick);
  }

  const timeline = async (p, delay) => {
    await p.addInitScript(recordTimeline);
    await p.goto(new URL(`./test.html?case=loading&delay=${delay}`, import.meta.url).href);
    await p.waitForFunction(() => window.timeline.done);
    return p.evaluate(() => window.timeline);
  };

  test('rule 18: a fast load never flashes a skeleton', async ({ page: p }) => {
    const seen = await timeline(p, 60);
    expect(seen.rows).toBeDefined();
    expect(seen.shown).toBeUndefined();
  });

  test('rule 18: a slow load shows a full-height skeleton after 150ms, with no scrollbar', async ({ page: p }) => {
    const seen = await timeline(p, 600);
    expect(seen.shown - seen.skeleton).toBeGreaterThanOrEqual(130);
    expect(seen.shown - seen.skeleton).toBeLessThanOrEqual(300);
    expect(seen.box).toEqual({ height: HEIGHT, scrollbar: 0, overflow: 'hidden' });
    expect(seen.rows).toBeGreaterThan(seen.shown);
  });
});
