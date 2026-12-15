import { expect, test, type Page } from '@playwright/test';

/** Resolution after three zoom-in clicks from the default 1 m/px: the map shows about 90 m. */
const RES = 1 / 8;

test.beforeEach(async ({ page }) => {
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByLabel('Projektname')).toHaveValue('Neues Projekt');
  for (let i = 0; i < 3; i++) {
    await page.locator('.ol-zoom-in').click();
    await page.waitForTimeout(300);
  }
  await expect(page.getByText('0,13 m/px')).toBeVisible();
  await page.getByRole('tab', { name: 'Strom' }).click();
});

/** Screen position of a point given in metres east/north of the map centre. */
async function at(page: Page, east: number, north: number) {
  const box = (await page.getByTestId('map').boundingBox())!;
  return { x: box.x + box.width / 2 + east / RES, y: box.y + box.height / 2 - north / RES };
}

async function clickAt(page: Page, east: number, north: number) {
  const p = await at(page, east, north);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

async function placeSourceAndConsumer(page: Page) {
  await page.getByRole('button', { name: 'Steckdose setzen' }).click();
  await clickAt(page, -20, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Steckdose 1');

  await page.getByLabel('Verbraucher: Name').fill('Bar');
  await page.getByLabel('Verbraucher: Leistung in kW').fill('3,5');
  await page.getByRole('button', { name: 'Verbraucher setzen' }).click();
  await clickAt(page, 10, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Bar');
  // Not connected yet: warning in the check list.
  await expect(page.getByText('Bar ist nicht angeschlossen')).toBeVisible();
}

test('connects a consumer with a kinked cable and shows load and cable list', async ({ page }) => {
  await placeSourceAndConsumer(page);

  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, -5, 5); // vertex
  await clickAt(page, 10, 0);
  // 2 × 15,81 m = 31,62 m, rounded up to 32 m.
  await expect(page.getByTestId('cable-length')).toHaveText('32 m');

  const list = page.getByTestId('cable-list');
  await expect(list).toContainText('Steckdose 1 → Bar');
  await expect(page.getByTestId('cable-totals')).toContainText('CEE 16 A');
  await expect(page.getByTestId('cable-totals')).toContainText('32 m');
  await expect(page.getByTestId('power-load')).toContainText('16 A: 3,5 kW (32 %)');
  await expect(page.getByText('Bar ist nicht angeschlossen')).toHaveCount(0);

  // Undo removes the cable, redo brings it back.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('cable-list')).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(page.getByTestId('cable-list')).toContainText('Steckdose 1 → Bar');
});

test('ends a cable on a line and sets a distributor there', async ({ page }) => {
  await placeSourceAndConsumer(page);
  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, 10, 0);

  await page.getByLabel('Verbraucher: Name').fill('Kasse');
  await page.getByLabel('Verbraucher: Leistung in kW').fill('1');
  await page.getByRole('button', { name: 'Verbraucher setzen' }).click();
  await clickAt(page, -5, -15);

  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -5, -15);
  await clickAt(page, -5, 0); // on the line
  const card = page.getByTestId('cable-choice');
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Verteiler setzen' })).toBeFocused();
  await card.getByRole('button', { name: 'Verteiler setzen' }).click();
  await expect(card).toHaveCount(0);

  const list = page.getByTestId('cable-list');
  await expect(list).toContainText('Steckdose 1 → Verteiler 1');
  await expect(list).toContainText('Verteiler 1 → Bar');
  await expect(list).toContainText('Verteiler 1 → Kasse');
  await expect(page.getByTestId('cable-totals')).toContainText('Verteiler 16 A → 3×16 A');
  await expect(page.getByTestId('power-load')).toContainText('16 A: 4,5 kW');
});

test('runs a cable in parallel to an existing line', async ({ page }) => {
  await placeSourceAndConsumer(page);
  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, 10, 0);

  await page.getByRole('button', { name: 'Verbraucher setzen' }).click();
  await clickAt(page, 0, -10);

  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, 0, -10);
  await clickAt(page, 0, 0);
  const card = page.getByTestId('cable-choice');
  await card.getByRole('button', { name: 'Parallel führen' }).click();

  const list = page.getByTestId('cable-list');
  await expect(list.getByRole('row')).toHaveCount(3); // header + 2 cables
  await expect(list).toContainText('(parallel)');
  // Parallel part 20 m along the line plus 10 m down.
  await expect(page.getByTestId('cable-length')).toHaveText('30 m');
  await expect(page.getByTestId('power-load')).toContainText('16 A: 3,5 kW');
});

test('moves a consumer and the cable follows', async ({ page }) => {
  await placeSourceAndConsumer(page);
  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, -5, 5);
  await clickAt(page, 10, 0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cable-totals')).toContainText('32 m');

  // Drag the consumer 10 m east: 15,81 m + 25,50 m = 41,31 m → 41,5 m.
  const from = await at(page, 10, 0);
  const to = await at(page, 20, 0);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('cable-totals')).toContainText('41,5 m');
  await expect(page.getByTestId('props-title')).toHaveText('Bar');
});

test('a food-truck pitch brings a switchable CEE 16 A consumer', async ({ page }) => {
  await page.getByRole('tab', { name: 'Zelte & Stellplätze' }).click();
  await page.getByRole('button', { name: /^Stellplatz Foodtruck/ }).click();
  await clickAt(page, 0, 0);
  await page.keyboard.press('Escape');
  // The centre holds the consumer symbol: the first click selects the pitch, the next one the consumer.
  await clickAt(page, 0, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Stellplatz Foodtruck');
  await clickAt(page, 0, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Foodtruck');
  await page.getByRole('button', { name: 'Anschluss auswählen' }).waitFor({ state: 'detached' });
  await clickAt(page, 2.5, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Stellplatz Foodtruck');
  await expect(page.getByText('Foodtruck ist nicht angeschlossen')).toBeVisible();
  await expect(page.getByText('Foodtruck: Leistung fehlt')).toBeVisible();

  await page.getByLabel('braucht Strom (CEE 16 A)').uncheck();
  await expect(page.getByText('Foodtruck ist nicht angeschlossen')).toHaveCount(0);
  await page.getByLabel('braucht Strom (CEE 16 A)').check();
  await page.getByLabel('Leistung in kW').fill('7');
  await page.getByLabel('Leistung in kW').press('Enter');
  await expect(page.getByText('Foodtruck: Leistung fehlt')).toHaveCount(0);

  // Connect it: the consumer sits in the middle of the pitch.
  await page.getByRole('tab', { name: 'Strom' }).click();
  await page.getByRole('button', { name: 'Steckdose setzen' }).click();
  await clickAt(page, -20, 0);
  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, 0, 0);
  await expect(page.getByTestId('cable-list')).toContainText('Steckdose 1 → Foodtruck');
  await expect(page.getByTestId('power-load')).toContainText('16 A: 7 kW (63 %)');
});

test('places with the values entered while the tool is active', async ({ page }) => {
  await placeSourceAndConsumer(page);
  // The consumer tool is still active: new values apply to the next click.
  await page.getByLabel('Verbraucher: Name').fill('Kühlung');
  await page.getByLabel('Verbraucher: Leistung in kW').fill('2');
  await clickAt(page, 10, -10);
  await expect(page.getByTestId('props-title')).toHaveText('Kühlung');
  await expect(page.getByLabel('Leistung in kW', { exact: true })).toHaveValue('2');

  // The inputs survive a tab switch.
  await page.getByRole('tab', { name: 'Zaun' }).click();
  await page.getByRole('tab', { name: 'Strom' }).click();
  await expect(page.getByLabel('Verbraucher: Name')).toHaveValue('Kühlung');
});
