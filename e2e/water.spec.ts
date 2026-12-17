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
  await page.getByRole('tab', { name: 'Wasser' }).click();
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

async function placeTapAndSink(page: Page) {
  await page.getByRole('button', { name: 'Zapfstelle setzen' }).click();
  await clickAt(page, -20, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Zapfstelle 1');
  await expect(page.getByLabel('Anzahl Anschlüsse')).toHaveValue('2');

  await page.getByLabel('Wasser-Verbraucher: Name').fill('Spüle');
  await page.getByRole('button', { name: 'Verbraucher setzen' }).click();
  await clickAt(page, 10, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Spüle');
  await expect(page.getByLabel('Leistung in kW', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Spüle ist nicht angeschlossen')).toBeVisible();
}

test('connects a tap and a sink with a hose and lists it', async ({ page }) => {
  await placeTapAndSink(page);
  await page.getByRole('button', { name: 'Schlauch ziehen' }).click();
  await expect(page.getByTestId('tool-hint')).toContainText('Klick auf Zapfstelle, Verteiler, Verbraucher oder Leitung beginnt einen Schlauch');
  await clickAt(page, -20, 0);
  await clickAt(page, 10, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Schlauch');
  await expect(page.getByTestId('cable-length')).toHaveText('30 m');

  await expect(page.getByTestId('hose-list')).toContainText('Zapfstelle 1 → Spüle');
  await expect(page.getByTestId('hose-totals')).toContainText('Schläuche');
  await expect(page.getByTestId('hose-totals')).toContainText('1 × · 30 m');
  await expect(page.getByText('Keine Probleme gefunden.')).toBeVisible();
});

test('a hose ending on a hose gets a Y piece', async ({ page }) => {
  await placeTapAndSink(page);
  await page.getByRole('button', { name: 'Schlauch ziehen' }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, 10, 0);

  await page.getByLabel('Wasser-Verbraucher: Name').fill('Ausschank');
  await page.getByRole('button', { name: 'Verbraucher setzen' }).click();
  await clickAt(page, -5, -12);
  await page.getByRole('button', { name: 'Schlauch ziehen' }).click();
  await clickAt(page, -5, -12);
  await clickAt(page, -5, 0);
  const card = page.getByTestId('cable-choice');
  await expect(card).toContainText('Der Schlauch endet auf einer Leitung.');
  await card.getByRole('button', { name: 'Verteiler setzen' }).click();

  const list = page.getByTestId('hose-list');
  await expect(list).toContainText('Zapfstelle 1 → Wasserverteiler 1');
  await expect(list).toContainText('Wasserverteiler 1 → Spüle');
  await expect(list).toContainText('Wasserverteiler 1 → Ausschank');
  await expect(page.getByTestId('hose-totals')).toContainText('Wasserverteiler 2 Abgänge');
});

test('hoses never touch the power network', async ({ page }) => {
  await page.getByRole('tab', { name: 'Strom' }).click();
  await page.getByRole('button', { name: 'Steckdose setzen' }).click();
  await clickAt(page, 0, 10);
  await page.getByRole('tab', { name: 'Wasser' }).click();
  await page.getByRole('button', { name: 'Schlauch ziehen' }).click();
  await clickAt(page, 0, 10);
  await expect(page.getByTestId('tool-hint')).toContainText('Schlauch beginnt an einer Zapfstelle');
  await expect(page.getByText('Noch keine Schläuche.')).toBeVisible();
});

test('a sink placed on a pitch belongs to it', async ({ page }) => {
  await page.getByRole('tab', { name: 'Zelte & Stellplätze' }).click();
  await page.getByRole('button', { name: /^Stellplatz Foodtruck/ }).click();
  await clickAt(page, 20, 20);
  await page.keyboard.press('Escape');

  await page.getByRole('tab', { name: 'Wasser' }).click();
  await page.getByLabel('Wasser-Verbraucher: Name').fill('Spüle Truck');
  await page.getByRole('button', { name: 'Verbraucher setzen' }).click();
  await clickAt(page, 22, 20);
  await expect(page.getByTestId('props-title')).toHaveText('Spüle Truck');
  const owner = page.getByLabel('Gehört zu');
  await expect(owner.locator('option:checked')).toHaveText('Stellplatz Foodtruck');
  await page.keyboard.press('Escape');

  await clickAt(page, 18, 20);
  await expect(page.getByTestId('props-title')).toHaveText('Stellplatz Foodtruck');
  await expect(page.getByTestId('owner-water')).toHaveText('1 Verbraucher');

  // Freed again: no longer counted at the pitch. The pitch is selected, so one click reaches the sink.
  await clickAt(page, 22, 20);
  await expect(page.getByTestId('props-title')).toHaveText('Spüle Truck');
  await page.getByLabel('Gehört zu').selectOption('');
  await clickAt(page, 18, 20);
  await expect(page.getByTestId('owner-water')).toHaveCount(0);
});
