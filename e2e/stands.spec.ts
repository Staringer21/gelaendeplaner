import { expect, test, type Page } from '@playwright/test';

/** Resolution after five zoom-in clicks from the default 1 m/px. */
const RES = 1 / 32;
const px = (metres: number) => metres / RES;

test.beforeEach(async ({ page }) => {
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByLabel('Projektname')).toHaveValue('Neues Projekt');
  for (let i = 0; i < 5; i++) {
    await page.locator('.ol-zoom-in').click();
    await page.waitForTimeout(300);
  }
  await expect(page.getByText('0,031 m/px')).toBeVisible();
});

async function mapCenter(page: Page) {
  const box = (await page.getByTestId('map').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Parses "E 513.224,00 · N 5.402.838,00" into numbers. */
async function center(page: Page): Promise<[number, number]> {
  const text = (await page.getByTestId('props-center').textContent())!;
  const nums = [...text.matchAll(/[\d.]+,\d+/g)].map((m) => Number(m[0].replaceAll('.', '').replace(',', '.')));
  return [nums[0]!, nums[1]!];
}

async function placeTwoTents(page: Page) {
  const c = await mapCenter(page);
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await page.mouse.move(c.x, c.y);
  await page.mouse.click(c.x, c.y);
  // 0.2 m gap and 0.15 m offset: within the 12 px snap radius (0.375 m).
  await page.mouse.move(c.x + px(3.2), c.y - px(0.15));
  await page.mouse.click(c.x + px(3.2), c.y - px(0.15));
  await page.keyboard.press('Escape');
  return c;
}

test('places a tent and docks it edge to edge', async ({ page }) => {
  const c = await placeTwoTents(page);
  await page.mouse.click(c.x, c.y);
  const first = await center(page);
  await page.mouse.click(c.x + px(3), c.y);
  const second = await center(page);
  expect(second[0] - first[0]).toBeCloseTo(3, 2);
  expect(second[1] - first[1]).toBeCloseTo(0, 2);
  await expect(page.getByText('Keine Probleme gefunden.')).toBeVisible();
});

test('joins tents into a named stand that survives a reload', async ({ page }) => {
  const c = await placeTwoTents(page);
  await page.mouse.click(c.x, c.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(c.x + px(3), c.y);
  await page.keyboard.up('Shift');
  await expect(page.getByText('2 Objekte ausgewählt')).toBeVisible();
  // The name is required before joining.
  await expect(page.getByRole('button', { name: 'Zu Stand verbinden' })).toBeDisabled();
  await page.getByLabel('Name des neuen Stands').fill('Bierstand');
  await page.getByRole('button', { name: 'Zu Stand verbinden' }).click();

  await expect(page.getByLabel('Standname')).toHaveValue('Bierstand');
  await expect(page.getByText('Keine Probleme gefunden.')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('Lokal gespeichert');

  await page.reload();
  for (let i = 0; i < 5; i++) {
    await page.locator('.ol-zoom-in').click();
    await page.waitForTimeout(300);
  }
  await page.mouse.click(c.x + px(3), c.y);
  await expect(page.getByLabel('Standname')).toHaveValue('Bierstand');
  await expect(page.getByText('2 × Zelt 3 × 3')).toBeVisible();

  // Double click selects one tent; it can leave the stand.
  await page.mouse.dblclick(c.x + px(3), c.y);
  await page.getByRole('button', { name: 'Aus Stand lösen' }).click();
  await page.mouse.click(c.x, c.y);
  await expect(page.getByText('1 × Zelt 3 × 3')).toBeVisible();
});

test('selects several tents with the multi-select button and Ctrl-click', async ({ page }) => {
  const c = await placeTwoTents(page);
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await page.mouse.move(c.x + px(10), c.y);
  await page.mouse.click(c.x + px(10), c.y);
  await page.keyboard.press('Escape');

  // Ctrl-click adds a tent.
  await page.mouse.click(c.x, c.y);
  await page.keyboard.down('Control');
  await page.mouse.click(c.x + px(10), c.y);
  await page.keyboard.up('Control');
  await expect(page.getByText('2 Objekte ausgewählt')).toBeVisible();

  // Multi-select mode: plain clicks add, a click on a selected tent removes it, a box adds.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mehrfach', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mehrfach', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(c.x, c.y);
  await page.mouse.click(c.x + px(10), c.y);
  await expect(page.getByText('2 Objekte ausgewählt')).toBeVisible();
  await page.mouse.click(c.x + px(10), c.y);
  await expect(page.getByLabel('Name des neuen Stands')).toBeVisible(); // single loose tent selected
  await page.mouse.move(c.x + px(1.5), c.y + px(3));
  await page.mouse.down();
  await page.mouse.move(c.x + px(3), c.y - px(1), { steps: 5 });
  await page.mouse.move(c.x + px(4.5), c.y - px(3), { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('2 Objekte ausgewählt')).toBeVisible();
  await page.getByLabel('Name des neuen Stands').fill('Crêpes');
  await page.getByRole('button', { name: 'Zu Stand verbinden' }).click();
  await expect(page.getByLabel('Standname')).toHaveValue('Crêpes');
});

test('marks overlaps and undoes them', async ({ page }) => {
  const c = await mapCenter(page);
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await page.mouse.click(c.x, c.y);
  await page.keyboard.down('Alt');
  await page.mouse.move(c.x + px(1), c.y);
  await page.mouse.click(c.x + px(1), c.y);
  await page.keyboard.up('Alt');
  await expect(page.getByRole('button', { name: /Überlappung: Zelt 3 × 3 und Zelt 3 × 3/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Keine Probleme gefunden.')).toBeVisible();
});

test('suggests adding a touching tent to a stand', async ({ page }) => {
  const c = await mapCenter(page);
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(c.x, c.y);
  await expect(page.getByRole('button', { name: 'Als Stand anlegen' })).toBeDisabled();
  await page.getByLabel('Name des neuen Stands').fill('Waffeln');
  await page.getByLabel('Name des neuen Stands').press('Enter');
  await expect(page.getByLabel('Standname')).toHaveValue('Waffeln');

  await page.getByRole('button', { name: /^Zelt 6 × 3/ }).click();
  await page.mouse.move(c.x + px(4.6), c.y);
  await page.mouse.click(c.x + px(4.6), c.y);
  const card = page.getByTestId('attach-suggestion');
  await expect(card).toContainText('Das Zelt berührt Stand „Waffeln“.');
  await card.getByRole('button', { name: 'Zum Stand hinzufügen' }).click();
  await expect(page.getByText('1 × Zelt 6 × 3')).toBeVisible();
  await expect(page.getByText('1 × Zelt 3 × 3')).toBeVisible();
});

test('creates an own catalog entry and gives a pitch its own size', async ({ page }) => {
  await page.getByRole('button', { name: 'Neue Vorlage' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Pagode 5 × 5');
  await dialog.getByLabel('Breite (m)').fill('5');
  await dialog.getByLabel('Tiefe (m)').fill('5');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Pagode 5 × 5 5 × 5 m' })).toBeVisible();

  const c = await mapCenter(page);
  await page.getByRole('button', { name: /^Stellplatz Foodtruck/ }).click();
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('Escape');
  await page.mouse.click(c.x, c.y);
  await expect(page.getByTestId('props-title')).toHaveText('Stellplatz Foodtruck');
  const width = page.getByLabel('Breite in Metern');
  await width.fill('8,5');
  await width.press('Enter');
  await expect(page.getByRole('button', { name: 'Katalogmaß verwenden' })).toBeVisible();
  await expect(page.getByLabel('Breite in Metern')).toHaveValue('8,5');
});
