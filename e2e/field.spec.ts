import { expect, test, type Page } from '@playwright/test';

/** Resolution after three zoom-in clicks from the default 1 m/px. */
const RES = 1 / 8;

async function openApp(page: Page) {
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByLabel('Projektname')).toHaveValue('Neues Projekt');
  for (let i = 0; i < 3; i++) {
    await page.locator('.ol-zoom-in').click();
    await page.waitForTimeout(300);
  }
  await expect(page.getByText('0,13 m/px')).toBeVisible();
}

async function clickAt(page: Page, east: number, north: number, shift = false) {
  const box = (await page.getByTestId('map').boundingBox())!;
  const p = { x: box.x + box.width / 2 + east / RES, y: box.y + box.height / 2 - north / RES };
  await page.mouse.move(p.x, p.y);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
}

/** A stand "Crêpes" of two 3 × 3 tents. */
async function buildStand(page: Page) {
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await clickAt(page, 0, 0);
  await clickAt(page, 3.1, 0);
  await page.keyboard.press('Escape');
  await clickAt(page, 0, 0);
  await clickAt(page, 3.1, 0, true);
  await page.getByLabel('Name des neuen Stands').fill('Crêpes');
  await page.getByRole('button', { name: 'Zu Stand verbinden' }).click();
  await expect(page.getByLabel('Standname')).toHaveValue('Crêpes');
  await page.keyboard.press('Escape');
}

test.describe('on a tablet', () => {
  test.use({
    hasTouch: true,
    permissions: ['geolocation'],
    // Stuttgart, Schlossplatz
    geolocation: { longitude: 9.1794, latitude: 48.7783, accuracy: 6 },
  });

  test('shows the own position, finds a stand and allows corrections on demand', async ({ page }) => {
    await openApp(page);
    await buildStand(page);

    await page.getByRole('button', { name: 'Vor Ort', exact: true }).click();
    await expect(page.getByTestId('location-status')).toHaveText('Standort ± 6 m');
    await expect(page.getByRole('button', { name: 'Mein Standort' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Mir folgen' })).toHaveAttribute('aria-pressed', 'true');
    // Planning tools are not part of this view.
    await expect(page.getByRole('tab', { name: 'Strom' })).toHaveCount(0);

    await page.getByLabel('Im Plan suchen').fill('crepes');
    await page.getByRole('list', { name: 'Treffer' }).getByRole('button', { name: /^Crêpes\s*Stand$/ }).click();
    await expect(page.getByRole('button', { name: 'Mir folgen' })).toHaveAttribute('aria-pressed', 'false');
    const details = page.getByRole('complementary', { name: 'Details' });
    await expect(details.getByLabel('Standname')).toHaveValue('Crêpes');
    await expect(details.getByLabel('Standname')).toBeDisabled();

    await page.getByRole('button', { name: 'Korrigieren' }).click();
    await expect(details.getByLabel('Standname')).toBeEnabled();
    await details.getByLabel('Standname').fill('Crêpes & Waffeln');
    await details.getByLabel('Standname').press('Enter');
    await page.getByRole('button', { name: 'Korrigieren beenden' }).click();
    await expect(details.getByLabel('Standname')).toBeDisabled();

    await page.getByRole('button', { name: 'Mir folgen' }).click();
    await expect(page.getByRole('button', { name: 'Mir folgen' })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Volle Ansicht' }).click();
    await expect(page.getByRole('tab', { name: 'Strom' })).toBeVisible();
    // Back in the full view (the stand still selected) the local project is editable again.
    await expect(page.getByLabel('Standname')).toHaveValue('Crêpes & Waffeln');
    await expect(page.getByLabel('Standname')).toBeEnabled();
  });

  test('offers the aerial image for offline use', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Vor Ort', exact: true }).click();
    await page.getByRole('button', { name: 'Luftbild offline …' }).click();
    const dialog = page.getByRole('dialog', { name: 'Luftbild offline' });
    await expect(dialog).toContainText(/\d+ Kacheln, etwa \d+ MB/);
    await dialog.getByRole('button', { name: 'Laden' }).click();
    // The tile server is blocked in tests: every tile fails, but the run finishes.
    await expect(dialog.getByTestId('tile-progress')).toContainText(/Fertig: 0 von \d+ Kacheln gespeichert, \d+ fehlgeschlagen/);
  });
});

test('desktop without touch has no on-site button', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('button', { name: 'Startansicht', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vor Ort', exact: true })).toHaveCount(0);
});

test.describe('without permission', () => {
  test.use({ hasTouch: true, permissions: [] });

  test('explains a refused location', async ({ page, context }) => {
    await context.clearPermissions();
    await openApp(page);
    await page.getByRole('button', { name: 'Vor Ort', exact: true }).click();
    await expect(page.getByTestId('location-status')).toHaveText(/Standort nicht freigegeben/);
    await expect(page.getByRole('button', { name: 'Mir folgen' })).toBeDisabled();
  });
});
