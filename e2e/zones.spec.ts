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
  await page.getByRole('tab', { name: /Sonderbauten/ }).click();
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

test('draws a Toilettenbereich, reshapes it and fits it out with WC items only', async ({ page }) => {
  await page.getByRole('button', { name: /^Toilettenbereich/ }).click();
  await expect(page.getByTestId('tool-hint')).toContainText('Klick setzt die erste Ecke');
  await clickAt(page, -6, -4);
  await clickAt(page, 6, -4);
  await clickAt(page, 6, 4);
  await clickAt(page, -6, 4);
  await page.keyboard.press('Enter');

  // The new zone is a named stand of its own, selected right away.
  await expect(page.getByTestId('stand-title')).toHaveText('Toilettenbereich 1');
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveAttribute('title', 'Rückgängig: Toilettenbereich zeichnen (Strg+Z)');

  // Back to the selection (Esc): dragging a corner reshapes the zone.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('stand-title')).toHaveText('Toilettenbereich 1');
  const corner = await at(page, 6, 4);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  const to = await at(page, 10, 8);
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveAttribute('title', 'Rückgängig: Form ändern (Strg+Z)');

  // The editor offers WC items, but no beer tables.
  await page.getByRole('button', { name: 'Toilettenbereich einrichten' }).click();
  await expect(page.getByTestId('editor-title')).toHaveText('Toilettenbereich „Toilettenbereich 1“ einrichten');
  await expect(page.getByRole('button', { name: /^WC-Kabine/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Biertisch/ })).toHaveCount(0);

  // Long explanations stay behind the info button.
  const info = page.getByRole('button', { name: 'Info' });
  await expect(page.getByText('Im Toilettenbereich stehen nur WC-Items und Freiräume.')).toHaveCount(0);
  await info.click();
  await expect(page.getByText('Im Toilettenbereich stehen nur WC-Items und Freiräume.')).toBeVisible();
});

test('a Lagerbereich takes tables but no WC items', async ({ page }) => {
  await page.getByRole('button', { name: /^Lagerbereich/ }).click();
  await clickAt(page, -4, -4);
  await clickAt(page, 4, -4);
  await clickAt(page, 0, 4);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('stand-title')).toHaveText('Lagerbereich 1');
  await page.getByRole('button', { name: 'Lagerbereich einrichten' }).click();
  await expect(page.getByRole('button', { name: /^Biertisch/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^WC-Kabine/ })).toHaveCount(0);
});
