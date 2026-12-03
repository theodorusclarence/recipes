// Tests for recipes/drag-to-reorder.md, run against assets/drag-to-reorder/drag-list.tsx.
// test-app.tsx is bundled into .build/ by scripts/build-fixtures.mjs before the tests run.
// The feel of a drag on a phone (rule 5) and the lift pose (rule 1's look) are checked by hand.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

const list = (p, c) => p.locator(`[data-case="${c}"]`);
const row = (p, c, id) => list(p, c).locator(`[data-test=row][data-id="${id}"]`);
const handle = (p, c, id) => row(p, c, id).locator('[data-test=handle]');
const order = (p, c) => list(p, c).getAttribute('data-order');
const live = (p, c) => list(p, c).locator('[data-test=live]');
const copy = (p) => p.locator('[data-test=copy]');

const FLAT = 'cash,bank,card,wallet,savings';

/** The top of every row in a list, by id. */
const tops = (p, c) =>
  list(p, c).evaluate((el) =>
    Object.fromEntries([...el.querySelectorAll('[data-test=row]')].map((r) => [r.dataset.id, r.getBoundingClientRect().top])),
  );

/** The copy's untilted box (dnd-kit's overlay wrapper) and its opacity through every ancestor. */
const copyBox = (p) =>
  p.evaluate(() => {
    const card = document.querySelector('[data-test=copy]');
    if (!card) return null;
    let opacity = 1;
    for (let el = card; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
    const b = card.parentElement.getBoundingClientRect();
    return { top: b.top, height: b.height, opacity };
  });

function expectSame(got, want, tolerance = 0.5) {
  for (const [id, top] of Object.entries(want)) expect(Math.abs(got[id] - top), `${id}: ${got[id]} vs ${top}`).toBeLessThanOrEqual(tolerance);
}

/** Press on a handle with the mouse and hold past the lift delay. Returns where the pointer is. */
async function lift(p, c, id) {
  const b = await handle(p, c, id).boundingBox();
  const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await p.mouse.move(at.x, at.y);
  await p.mouse.down();
  await p.waitForTimeout(150);
  await expect(copy(p)).toBeVisible();
  return at;
}

/** Move the held pointer to `fraction` of a row's height, in steps, and let the rows slide. */
async function moveOver(p, c, id, fraction, x) {
  const b = await row(p, c, id).boundingBox();
  await p.mouse.move(x, b.y + b.height * fraction, { steps: 12 });
  await p.waitForTimeout(100);
  // Wait for the slide to finish rather than a fixed time: a slow machine is still mid-slide.
  await p.waitForFunction((c) => document.querySelector(`[data-case="${c}"]`).getAnimations({ subtree: true }).length === 0, c);
}

/** Record every frame for about a second: the copy, and each row's top, opacity and slot. */
const startSampling = (p, c) =>
  p.evaluate((c) => {
    window.__samples = [];
    const section = document.querySelector(`[data-case="${c}"]`);
    const tick = () => {
      const card = document.querySelector('[data-test=copy]');
      let opacity = 1;
      for (let el = card; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
      const rows = {};
      for (const r of section.querySelectorAll('[data-test=row]'))
        rows[r.dataset.id] = {
          top: r.getBoundingClientRect().top,
          opacity: Number(getComputedStyle(r).opacity),
          slot: !!r.querySelector('[data-test=slot]'),
        };
      const radius = card && getComputedStyle(card);
      window.__samples.push({
        copy: card
          ? {
              top: card.parentElement.getBoundingClientRect().top,
              opacity,
              radius: radius && [radius.borderTopLeftRadius, radius.borderBottomLeftRadius].map(parseFloat),
              label: card.querySelector('.drag-row-label').getBoundingClientRect().left,
              count: card.querySelector('.drag-toggle')?.getBoundingClientRect().left ?? null,
              background: radius.backgroundColor,
            }
          : null,
        rows,
      });
      if (window.__samples.length < 120) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, c);

const samples = async (p) => {
  await p.waitForFunction(() => window.__samples.length >= 120);
  return p.evaluate(() => window.__samples);
};

/** Pixels whose colour differs by more than `tolerance` on any channel between two screenshots. */
function changedPixels(a, b, tolerance = 16) {
  const x = PNG.sync.read(a);
  const y = PNG.sync.read(b);
  let changed = 0;
  for (let i = 0; i < x.data.length; i += 4)
    if ([0, 1, 2].some((k) => Math.abs(x.data[i + k] - y.data[i + k]) > tolerance)) changed++;
  return changed;
}

/**
 * Release a pointer drag and prove rules 2 and 4 on it. The copy is frozen on its last frame and
 * the slot photographed; the drop then finishes and the same box is photographed again. The copy
 * must land on the dashed slot, the real row must sit there after, and the two photos must match:
 * any corner, indent, fill, count or text that differs is a jump the eye sees.
 * Returns every frame recorded from the release on.
 */
async function release(p, c, id) {
  const slot = await row(p, c, id).boundingBox();
  const clip = { x: Math.round(slot.x), y: Math.round(slot.y), width: Math.round(slot.width), height: Math.round(slot.height) };
  // Freeze the copy on its last frame the moment dnd-kit starts the landing. Polling for the
  // animation afterwards races it: on a slow machine the 220ms flight is over first.
  await p.evaluate(() => {
    window.__frozenReady = new Promise((resolve) => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        const flight = animate.apply(this, args);
        const card = this.querySelector?.('[data-test=copy]');
        if (card) {
          Element.prototype.animate = animate;
          getComputedStyle(card.querySelector('.drag-handle-icon')).color; // start the settle transitions
          window.__frozen = [flight, ...card.getAnimations({ subtree: true })];
          for (const a of window.__frozen) {
            a.pause();
            a.currentTime = a.effect.getComputedTiming().endTime;
          }
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        }
        return flight;
      };
      setTimeout(() => resolve(false), 2000);
    });
  });
  await startSampling(p, c);
  await p.mouse.up();
  await p.mouse.move(0, 0);
  const frozen = await p.evaluate(() => window.__frozenReady);
  expect(frozen, 'the drop animates').toBe(true);
  const landed = await copyBox(p);
  const before = await p.screenshot({ clip });
  await p.evaluate(() => window.__frozen.forEach((a) => a.play()));
  await expect(copy(p)).toHaveCount(0);
  await p.evaluate(() => document.activeElement?.blur());
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await p.screenshot({ clip });

  expect(Math.abs(landed.top - slot.y), 'the copy lands on the dashed slot').toBeLessThanOrEqual(1);
  expect(Math.abs((await row(p, c, id).boundingBox()).y - slot.y), 'the row sits where the slot was').toBeLessThanOrEqual(1);
  const changed = changedPixels(before, after);
  if (changed > 4) {
    writeFileSync(test.info().outputPath('landed-copy.png'), before);
    writeFileSync(test.info().outputPath('real-row.png'), after);
  }
  test.info().annotations.push({ type: 'swap', description: `${changed} pixels changed` });
  expect(changed, 'the landed copy and the row look the same').toBeLessThanOrEqual(4);
  return samples(p);
}

test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (error) => {
    throw error;
  });
  await p.goto(new URL('./test.html', import.meta.url).href);
  await expect(row(p, 'flat', 'cash')).toBeVisible();
});

test.describe('flat list', () => {
  test('rules 1 and 2: lifting leaves every row where it was, and the copy covers the row', async ({ page: p }) => {
    const before = await tops(p, 'flat');
    const cash = await row(p, 'flat', 'cash').boundingBox();
    await lift(p, 'flat', 'cash');
    expectSame(await tops(p, 'flat'), before);
    const box = await copyBox(p);
    expect(Math.abs(box.top - cash.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - cash.height)).toBeLessThanOrEqual(1);
    await expect(row(p, 'flat', 'cash').locator('[data-test=slot]')).toBeVisible();
    await p.mouse.up();
  });

  test('rule 1: the copy is fully opaque while it is held and while it lands', async ({ page: p }) => {
    const at = await lift(p, 'flat', 'cash');
    for (const id of ['bank', 'card', 'wallet']) {
      await moveOver(p, 'flat', id, 0.75, at.x);
      expect((await copyBox(p)).opacity).toBe(1);
    }
    const frames = (await release(p, 'flat', 'cash')).filter((s) => s.copy);
    expect(frames.length).toBeGreaterThan(3);
    for (const frame of frames) expect(frame.copy.opacity).toBe(1);
  });

  test('rule 3: the other rows slide aside and the DOM order holds until the drop', async ({ page: p }) => {
    const before = await tops(p, 'flat');
    const at = await lift(p, 'flat', 'cash');
    await moveOver(p, 'flat', 'card', 0.75, at.x);
    const during = await tops(p, 'flat');
    const h = before.bank - before.cash;
    // Bank and Card moved up one row; the slot moved down two; the rest stayed.
    expectSame(during, { bank: before.cash, card: before.bank, cash: before.card, wallet: before.wallet, savings: before.savings });
    expect(h).toBeGreaterThan(40);
    expect(await order(p, 'flat')).toBe(FLAT);
    await p.mouse.up();
  });

  test('rules 4 and 6: the copy glides into the slot, and nothing moves when the real row takes over', async ({ page: p }) => {
    const at = await lift(p, 'flat', 'cash');
    await moveOver(p, 'flat', 'card', 0.75, at.x);
    const landing = await tops(p, 'flat');
    const all = await release(p, 'flat', 'cash');
    const flying = all.filter((s) => s.copy);
    const after = all.filter((s) => !s.copy);

    // Rule 6: it animates, over several distinct positions, and ends on the slot.
    const positions = new Set(flying.map((s) => Math.round(s.copy.top)));
    expect(positions.size).toBeGreaterThan(3);
    expect(Math.abs(flying.at(-1).copy.top - landing.cash)).toBeLessThanOrEqual(1);

    // Rule 4: in every frame the other rows sit where the drag left them, and once the copy
    // is gone the real row sits on the slot, opaque, with no slot left.
    const { cash: _, ...othersLanding } = landing;
    for (const frame of all) {
      const { cash, ...rest } = frame.rows;
      expectSame(Object.fromEntries(Object.entries(rest).map(([id, r]) => [id, r.top])), othersLanding);
    }
    expect(after.length).toBeGreaterThan(0);
    for (const frame of after) {
      expect(Math.abs(frame.rows.cash.top - landing.cash)).toBeLessThanOrEqual(0.5);
      expect(frame.rows.cash.opacity).toBe(1);
      expect(frame.rows.cash.slot).toBe(false);
    }
    expect(await order(p, 'flat')).toBe('bank,card,cash,wallet,savings');
  });

  for (const [edge, id, over, fraction, want] of [
    ['top', 'wallet', 'cash', 0.2, [12, 0]],
    ['bottom', 'bank', 'savings', 0.8, [0, 12]],
  ])
    test(`rule 6: a drop at the ${edge} edge lands with the card's rounded corners`, async ({ page: p }) => {
      const at = await lift(p, 'flat', id);
      await moveOver(p, 'flat', over, fraction, at.x);
      const flying = (await release(p, 'flat', id)).filter((s) => s.copy);
      const [topLeft, bottomLeft] = flying.at(-1).copy.radius;
      expect(Math.abs(topLeft - want[0])).toBeLessThanOrEqual(1);
      expect(Math.abs(bottomLeft - want[1])).toBeLessThanOrEqual(1);
    });

  test('rule 6: a drop where it started flies home and changes nothing', async ({ page: p }) => {
    const before = await tops(p, 'flat');
    const at = await lift(p, 'flat', 'bank');
    await moveOver(p, 'flat', 'wallet', 0.75, at.x);
    await p.mouse.move(at.x, at.y - 8, { steps: 12 });
    await p.waitForTimeout(350);
    const all = await release(p, 'flat', 'bank');
    for (const frame of all.filter((s) => s.copy)) expect(frame.copy.opacity).toBe(1);
    expectSame(await tops(p, 'flat'), before);
    expect(await order(p, 'flat')).toBe(FLAT);
    await expect(live(p, 'flat')).toHaveText('Bank dropped; the order is unchanged');
  });

  test('rule 7: Space lifts, the arrows move, Space drops, and the handle keeps focus', async ({ page: p }) => {
    const before = await tops(p, 'flat');
    await handle(p, 'flat', 'cash').focus();
    await p.keyboard.press('Space');
    await expect(live(p, 'flat')).toHaveText('Picked up Cash');
    expectSame(await tops(p, 'flat'), before);
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowDown');
    await expect(live(p, 'flat')).toHaveText('Cash moved to position 3 of 5');
    await p.keyboard.press('Space');
    await expect(live(p, 'flat')).toHaveText('Cash moved to position 3 of 5. Dropped.');
    expect(await order(p, 'flat')).toBe('bank,card,cash,wallet,savings');
    await expect(handle(p, 'flat', 'cash')).toBeFocused();
  });

  test('rule 7: Escape puts the row back', async ({ page: p }) => {
    const before = await tops(p, 'flat');
    await handle(p, 'flat', 'card').focus();
    await p.keyboard.press('Space');
    await expect(live(p, 'flat')).toHaveText('Picked up Card');
    await p.keyboard.press('ArrowUp');
    await expect(live(p, 'flat')).toHaveText('Card moved to position 2 of 5');
    await p.keyboard.press('Escape');
    await expect(live(p, 'flat')).toHaveText('Card dropped; the order is unchanged');
    expect(await order(p, 'flat')).toBe(FLAT);
    expectSame(await tops(p, 'flat'), before);
  });

  test('rule 8: with reduced motion the drop lands at once, with nothing animating', async ({ page: p }) => {
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const at = await lift(p, 'flat', 'cash');
    expect(await copy(p).evaluate((el) => el.getAnimations().length)).toBe(0);
    await moveOver(p, 'flat', 'card', 0.75, at.x);
    const landing = await tops(p, 'flat');
    await startSampling(p, 'flat');
    await p.mouse.up();
    const all = await samples(p);
    const held = all.filter((s) => s.copy);
    expect(held.length).toBeLessThanOrEqual(2);
    expect(new Set(held.map((s) => Math.round(s.copy.top))).size).toBeLessThanOrEqual(1);
    for (const frame of all) expectSame(Object.fromEntries(Object.entries(frame.rows).map(([id, r]) => [id, r.top])), landing);
    expect(await order(p, 'flat')).toBe('bank,card,cash,wallet,savings');
  });
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('rule 5: only the handle turns off touch scrolling', async ({ page: p }) => {
    expect(await handle(p, 'flat', 'cash').evaluate((el) => getComputedStyle(el).touchAction)).toBe('none');
    expect(await row(p, 'flat', 'cash').evaluate((el) => getComputedStyle(el).touchAction)).toBe('auto');
  });

  test('rule 5: a hold lifts the row under a finger, and a quick swipe does not', async ({ page: p, browserName }) => {
    test.skip(browserName !== 'chromium', 'touch input is sent through the Chrome DevTools Protocol');
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const b = await handle(p, 'flat', 'cash').boundingBox();
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;

    await touch('touchStart', x, y);
    for (let i = 1; i <= 5; i++) await touch('touchMove', x, y + i * 8);
    await touch('touchEnd');
    await p.waitForTimeout(150);
    await expect(copy(p)).toHaveCount(0);

    const card = await row(p, 'flat', 'card').boundingBox();
    await touch('touchStart', x, y);
    await p.waitForTimeout(150);
    await expect(copy(p)).toBeVisible();
    const end = card.y + card.height * 0.75;
    for (let i = 1; i <= 12; i++) await touch('touchMove', x, y + ((end - y) * i) / 12);
    await p.waitForTimeout(350);
    await touch('touchEnd');
    await expect(copy(p)).toHaveCount(0);
    expect(await order(p, 'flat')).toBe('bank,card,cash,wallet,savings');
  });
});

test.describe('nested list', () => {
  test.beforeEach(async ({ page: p }) => {
    await list(p, 'nested').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  });

  test('rule 9: a lifted child folds the other groups, and the row and its copy stay put', async ({ page: p }) => {
    const taxi = await row(p, 'nested', 'taxi').boundingBox();
    await lift(p, 'nested', 'taxi');
    await expect(row(p, 'nested', 'cafe')).toHaveCount(0);
    await expect(row(p, 'nested', 'clothes')).toHaveCount(0);
    await expect(row(p, 'nested', 'fuel')).toBeVisible();
    const after = await row(p, 'nested', 'taxi').boundingBox();
    expect(Math.abs(after.y - taxi.y)).toBeLessThanOrEqual(1);
    expect(Math.abs((await copyBox(p)).top - taxi.y)).toBeLessThanOrEqual(1);
    await p.mouse.up();
  });

  for (const [where, parent, order_] of [
    ['above', 'food', 'food,food/taxi,food/cafe,food/groceries,food/restaurant,transport,transport/fuel,shopping,shopping/clothes,bills,health'],
    ['below', 'health', 'food,food/cafe,food/groceries,food/restaurant,transport,transport/fuel,shopping,shopping/clothes,bills,health,health/taxi'],
  ])
    test(`rule 9: the middle of a row ${where} opens the slot under it, and the drop lands there, first in the group`, async ({ page: p }) => {
      const name = parent[0].toUpperCase() + parent.slice(1);
      const at = await lift(p, 'nested', 'taxi');
      await moveOver(p, 'nested', parent, 0.5, at.x);
      await expect(row(p, 'nested', parent)).toHaveAttribute('data-into', 'true');
      await expect(live(p, 'nested')).toHaveText(`Move Taxi into ${name}`);
      await expect(copy(p)).toHaveText(new RegExp(`Into ${name}`));
      // The slot sits right under the row it goes into, indented as a child.
      const host = await row(p, 'nested', parent).boundingBox();
      const slot = row(p, 'nested', 'taxi');
      expect(Math.abs((await slot.boundingBox()).y - (host.y + host.height))).toBeLessThanOrEqual(1);
      await expect(slot.locator('[data-test=slot]')).toHaveAttribute('data-indent', 'true');
      const landing = (await slot.boundingBox()).y;

      const flying = (await release(p, 'nested', 'taxi')).filter((s) => s.copy);
      for (const frame of flying) expect(frame.copy.opacity).toBe(1);
      expect(Math.abs(flying.at(-1).copy.top - landing)).toBeLessThanOrEqual(1);
      expect(await order(p, 'nested')).toBe(order_);
      expect(Math.abs((await row(p, 'nested', 'taxi').boundingBox()).y - landing)).toBeLessThanOrEqual(1);
      expect(Math.abs((await row(p, 'nested', parent).boundingBox()).y - host.y)).toBeLessThanOrEqual(1);
    });

  test('rule 9: the edge of a row opens a slot, and a child dropped between groups goes top level', async ({ page: p }) => {
    const at = await lift(p, 'nested', 'cafe');
    await moveOver(p, 'nested', 'bills', 0.15, at.x);
    await expect(row(p, 'nested', 'bills')).not.toHaveAttribute('data-into');
    await expect(live(p, 'nested')).toHaveText('Cafe moved to position 4 of 6');
    await expect(row(p, 'nested', 'cafe').locator('[data-test=slot]')).not.toHaveAttribute('data-indent');
    await release(p, 'nested', 'cafe');
    expect(await order(p, 'nested')).toBe(
      'food,food/groceries,food/restaurant,transport,transport/fuel,transport/taxi,shopping,shopping/clothes,cafe,bills,health',
    );
  });

  test('rule 9: a lifted parent folds every group and moves among parents only', async ({ page: p }) => {
    const at = await lift(p, 'nested', 'food');
    await expect(list(p, 'nested').locator('[data-test=row][data-parent]')).toHaveCount(0);
    await moveOver(p, 'nested', 'transport', 0.5, at.x);
    await expect(list(p, 'nested').locator('[data-into]')).toHaveCount(0);
    await moveOver(p, 'nested', 'shopping', 0.75, at.x);
    await release(p, 'nested', 'food');
    expect(await order(p, 'nested')).toBe(
      'transport,transport/fuel,transport/taxi,shopping,shopping/clothes,food,food/cafe,food/groceries,food/restaurant,bills,health',
    );
    // The list stays as the drag showed it: folded.
    await expect(row(p, 'nested', 'cafe')).toHaveCount(0);
  });

  /** Where the row's text and count sit, and its fill. */
  const looks = (p, id) =>
    row(p, 'nested', id).evaluate((li) => ({
      label: li.querySelector('.drag-row-label').getBoundingClientRect().left,
      count: li.querySelector('.drag-toggle')?.getBoundingClientRect().left ?? null,
      background: getComputedStyle(li).backgroundColor,
    }));

  for (const [kind, id, over, fraction] of [
    ['child', 'taxi', 'fuel', 0.2],
    ['parent', 'food', 'shopping', 0.8],
  ])
    test(`rule 6: a lifted ${kind} looks like its row when it lifts and when it lands`, async ({ page: p }) => {
      const before = await looks(p, id);
      const at = await lift(p, 'nested', id);
      const lifted = await copy(p).evaluate((el) => ({
        padding: getComputedStyle(el).paddingLeft,
        background: getComputedStyle(el).backgroundColor,
        count: !!el.querySelector('.drag-toggle'),
      }));
      const body = await row(p, 'nested', id).locator('.drag-row-body').evaluate((el) => getComputedStyle(el).paddingLeft);
      expect(lifted).toEqual({ padding: body, background: before.background, count: before.count !== null });

      await moveOver(p, 'nested', over, fraction, at.x);
      const last = (await release(p, 'nested', id)).filter((s) => s.copy).at(-1).copy;
      const after = await looks(p, id);
      expect(Math.abs(last.label - after.label)).toBeLessThanOrEqual(1);
      if (after.count !== null) expect(Math.abs(last.count - after.count)).toBeLessThanOrEqual(1);
      expect(last.background).toBe(after.background);
    });

  test('rule 7: the keyboard moves a child among its own siblings only', async ({ page: p }) => {
    await handle(p, 'nested', 'cafe').focus();
    await p.keyboard.press('Space');
    await expect(live(p, 'nested')).toHaveText('Picked up Cafe');
    await p.keyboard.press('ArrowUp');
    await expect(live(p, 'nested')).toHaveText('Picked up Cafe');
    for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowDown');
    await expect(live(p, 'nested')).toHaveText('Cafe moved to position 3 of 3');
    await p.keyboard.press('Space');
    expect(await order(p, 'nested')).toBe(
      'food,food/groceries,food/restaurant,food/cafe,transport,transport/fuel,transport/taxi,shopping,shopping/clothes,bills,health',
    );
  });
});
