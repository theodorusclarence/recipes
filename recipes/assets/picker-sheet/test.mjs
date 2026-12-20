import { expect, test } from '@playwright/test';

const fixture = new URL('./test.html', import.meta.url);

async function open(browser, { width = 390, touch = true, theme = 'light', query = 'presentation=auto' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: touch, colorScheme: theme });
  const page = await context.newPage();
  const url = new URL(fixture);
  url.search = query;
  await page.goto(url.href);
  const trigger = page.locator('#trigger');
  if (touch) await trigger.tap();
  else await trigger.click();
  const picker = page.getByRole('dialog');
  await expect(picker).toBeVisible();
  return { context, page, trigger, picker };
}

for (const [label, width, touch, query, mode] of [
  ['phone', 390, true, 'presentation=auto', 'sheet'],
  ['desktop', 1280, false, 'presentation=auto', 'popover'],
  ['last touch sheet width', 767, true, 'default=auto', 'sheet'],
  ['first touch popover width', 768, true, 'default=auto', 'popover'],
  ['narrow mouse', 390, false, 'default=auto', 'popover'],
  ['library default', 390, true, '', 'popover'],
  ['force popover', 390, true, 'default=auto&presentation=popover', 'popover'],
  ['force sheet', 1280, false, 'default=popover&presentation=sheet', 'sheet'],
]) {
  test(`rules 1–2: ${label} opens as ${mode}`, async ({ browser }) => {
    const { context, page, trigger, picker } = await open(browser, { width, touch, query });
    try {
      const box = await picker.boundingBox();
      if (mode === 'sheet') {
        expect(box.x).toBe(0);
        expect(box.width).toBe(width);
        expect(box.y + box.height).toBeCloseTo(page.viewportSize().height, 0);
      } else {
        const anchor = await trigger.boundingBox();
        expect(box.x).toBeCloseTo(anchor.x);
        expect(box.y).toBeCloseTo(anchor.y + anchor.height + 4);
      }
    } finally {
      await context.close();
    }
  });
}

for (const mode of ['sheet', 'popover']) {
  test(`rule 3: ${mode} keeps filtering, selection and dismissal`, async ({ browser }) => {
    const { context, page, trigger, picker } = await open(browser, { touch: false, query: `presentation=${mode}` });
    try {
      const search = picker.getByRole('searchbox');
      await search.fill('kim');
      await expect(picker.getByRole('button', { name: 'Ari' })).toHaveCount(0);
      await picker.getByRole('button', { name: 'Kim' }).click();
      await expect(trigger).toHaveText('Kim');
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(picker.getByRole('button', { name: 'Kim', pressed: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page.mouse.click(5, 5);
      await expect(picker).toBeHidden();
      await expect(trigger).toHaveText('Kim');
      await expect(trigger).toBeFocused();
    } finally {
      await context.close();
    }
  });
}

test('rule 4: a child menu reuses the sheet; Back restores rows and focus', async ({ browser }) => {
  const { context, page, trigger, picker } = await open(browser, { query: 'presentation=auto&kind=menu' });
  try {
    const surface = await picker.elementHandle();
    const recent = picker.getByRole('button', { name: 'Open recent' });
    await recent.tap();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    expect(await picker.evaluate((element, initial) => element === initial, surface)).toBe(true);
    await expect(picker.getByRole('heading', { name: 'Open recent' })).toBeVisible();
    await expect(picker.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await picker.getByRole('button', { name: 'Back' }).tap();
    await expect(recent).toBeFocused();
    await recent.tap();
    await picker.getByRole('button', { name: 'Project Alpha' }).tap();
    await expect(picker).toBeHidden();
    await expect(trigger).toBeFocused();
  } finally {
    await context.close();
  }
});

for (const theme of ['light', 'dark']) {
  test(`rule 5: titled grouped cards and a quiet selected row in ${theme}`, async ({ browser }) => {
    const { context, picker } = await open(browser, { theme, query: 'presentation=auto&footer' });
    try {
      await expect(picker.getByRole('heading', { name: 'Choose person' })).toBeVisible();
      const design = picker.getByRole('group', { name: 'Design' });
      const engineering = picker.getByRole('group', { name: 'Engineering' });
      const search = picker.getByRole('searchbox');
      const create = picker.getByRole('button', { name: 'Create person' });
      const picked = design.getByRole('button', { name: 'Ari', pressed: true });
      await expect(picked.locator('span')).toHaveText('✓');
      await expect(picked).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(design).toHaveCSS('border-radius', '14px');
      await expect(engineering).toHaveCSS('border-top-width', '1px');
      expect((await picked.boundingBox()).height).toBe(52);
      expect((await search.boundingBox()).height).toBe(44);
      expect((await create.boundingBox()).height).toBe(44);
      await expect(create).toHaveCSS('background-color', await search.evaluate((input) => getComputedStyle(input).backgroundColor));
      await expect(picker.locator('footer')).toHaveCSS('border-top-width', '0px');
      await search.fill('sam');
      await expect(picker.getByRole('heading', { name: 'Design' })).toHaveCount(0);
      await expect(engineering.getByRole('button', { name: 'Sam' })).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

test('rule 5: an untitled sheet leaves room around the search outline', async ({ browser }) => {
  const { context, picker } = await open(browser, { query: 'presentation=auto&untitled' });
  try {
    await expect(picker.locator('h2')).toBeHidden();
    const surface = await picker.boundingBox();
    const search = await picker.getByRole('searchbox').boundingBox();
    expect(search.y - surface.y).toBeGreaterThan(2);
    expect(search.x - surface.x).toBeGreaterThan(2);
  } finally {
    await context.close();
  }
});

test('rule 6: a long list fades flush until the rounded bottom scrolls into view', async ({ browser }) => {
  const { context, page, picker } = await open(browser, { query: 'presentation=auto&long' });
  try {
    const list = page.locator('#choices');
    await expect(list).toHaveCSS('mask-image', /24px/);
    await expect(list).toHaveCSS('--top', '1');
    await expect(list).toHaveCSS('--bottom', '0');
    const view = await list.boundingBox();
    const search = await picker.getByRole('searchbox').boundingBox();
    const sheet = await picker.boundingBox();
    expect(view.y).toBeCloseTo(search.y + search.height);
    expect(view.y + view.height).toBeCloseTo(sheet.y + sheet.height, 0);
    await list.evaluate((list) => { list.scrollTop = 150; });
    await expect(list).toHaveCSS('--top', '0');
    await expect(list).toHaveCSS('--bottom', '0');
    await list.evaluate((list) => { list.scrollTop = list.scrollHeight; });
    await expect(list).toHaveCSS('--bottom', '1');
    await expect(picker.getByRole('group', { name: 'Engineering' })).toHaveCSS('border-bottom-left-radius', '14px');
    await picker.getByRole('searchbox').fill('ari');
    await expect(list).toHaveCSS('--top', '1');
    await expect(list).toHaveCSS('--bottom', '1');
  } finally {
    await context.close();
  }
});

test('rule 7: focused search expands the sheet; list and footer clear a keyboard inset', async ({ browser }) => {
  const { context, page, picker, trigger } = await open(browser, { query: 'presentation=auto&long&footer' });
  try {
    const before = await picker.boundingBox();
    expect(before.height).toBeCloseTo(844 * 0.85, 0);
    const search = picker.getByRole('searchbox');
    await search.focus();
    await picker.evaluate((element) => element.style.setProperty('--keyboard-inset', '336px'));
    const after = await picker.boundingBox();
    expect(after.y).toBeLessThan(before.y);
    const create = picker.getByRole('button', { name: 'Create person' });
    const action = await create.boundingBox();
    expect(action.y + action.height).toBeLessThanOrEqual(844 - 336);
    const list = page.locator('#choices');
    await list.evaluate((list) => { list.scrollTop = list.scrollHeight; });
    await expect(picker.getByRole('button', { name: 'Engineer 30', exact: true })).toBeInViewport();
    await expect(search).toBeInViewport();
    await expect(search).toBeFocused();
    await create.tap();
    await expect(trigger).toHaveText('New person');
  } finally {
    await context.close();
  }
});
