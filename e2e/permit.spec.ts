import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** 1 × 1 px PNG standing in for the cadastre images. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function start(page: Page, kataster: 'ok' | 'down') {
  let requests = 0;
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => {
    const url = route.request().url();
    if (kataster === 'ok' && url.includes('_ALKIS') && url.includes('GetMap')) {
      requests++;
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.abort();
  });
  await page.goto('/');
  await expect(page.getByLabel('Projektname')).toHaveValue('Neues Projekt');
  // One tent in the middle of the map.
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: /Genehmigungspläne/ }).click();
  return { requests: () => requests };
}

/** "PDF-Vorschau" opens a tab with the plan; its "Herunterladen" saves it under the right name. */
async function downloadPdf(page: Page) {
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'PDF-Vorschau' }).click();
  const popup = await popupPromise;
  const link = popup.getByRole('link', { name: 'Herunterladen' });
  await expect(link).toBeVisible({ timeout: 20_000 });
  const name = (await link.getAttribute('download'))!;
  await expect(popup).toHaveTitle(name);
  await expect(popup.locator('iframe.pdf-preview__frame')).toHaveAttribute('src', /^blob:/);
  const promise = popup.waitForEvent('download', (d) => d.suggestedFilename() === name);
  await link.click();
  const d = await promise;
  const text = (await readFile((await d.path())!)).toString('latin1');
  await popup.close();
  return { name, text };
}

test('creates a plan sheet, moves its frame and prints it with the cadastre', async ({ page }) => {
  const net = await start(page, 'ok');
  await page.getByRole('button', { name: 'Belegungsplan' }).click();
  const sheet = page.getByRole('button', { name: /Belegungs- und Rettungswegeplan 1:200 @ A3/ });
  await expect(sheet).toHaveAttribute('aria-pressed', 'true');

  // Scale: 1:250 is too coarse for the occupancy plan.
  await page.getByRole('radio', { name: '1:250' }).click();
  await expect(page.getByText('Für den Belegungsplan verlangt das Amt mindestens 1:200.')).toBeVisible();
  await page.getByRole('radio', { name: '1:200' }).click();
  await expect(page.getByText(/mindestens 1:200/)).toHaveCount(0);

  // Dragging the frame far away leaves the tent outside; "Einpassen" brings it back.
  const box = (await page.getByTestId('map').boundingBox())!;
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + box.width * 0.45, c.y, { steps: 8 });
  await page.mouse.up();
  const outside = page.getByText('Teile des Plans liegen außerhalb des Rahmens.');
  await expect(outside).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(outside).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(outside).toBeVisible();
  await page.getByRole('button', { name: 'Einpassen' }).click();
  await expect(outside).toHaveCount(0);

  // Title block data.
  await page.getByRole('button', { name: 'Planetikett bearbeiten …' }).click();
  const dialog = page.getByRole('dialog', { name: 'Planetikett' });
  await dialog.getByLabel('Veranstaltung', { exact: true }).fill('Sommerfest');
  await dialog.getByLabel('Flurstück').fill('4400/5');
  await dialog.getByLabel('Besucher', { exact: true }).fill('1.200');
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Planetikett bearbeiten …' }).click();
  await expect(dialog.getByLabel('Besucher', { exact: true })).toHaveValue('1200');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  const pdf = await downloadPdf(page);
  expect(pdf.name).toBe('neues-projekt-belegungs-und-rettungswegeplan-v1.pdf');
  expect(pdf.text.startsWith('%PDF-')).toBe(true);
  expect(pdf.text).toContain('/Subtype /Image');
  expect(net.requests()).toBeGreaterThanOrEqual(2);
});

test('prints without background when the cadastre does not answer', async ({ page }) => {
  await start(page, 'down');
  await page.getByRole('button', { name: 'Außenanlagenplan' }).click();
  await expect(page.getByRole('button', { name: /Außenanlagenplan 1:500 @ A3/ })).toBeVisible();
  const pdf = await downloadPdf(page);
  expect(pdf.text.startsWith('%PDF-')).toBe(true);
  expect(pdf.text).not.toContain('/Subtype /Image');
  await expect(page.getByText('Das Kataster ließ sich nicht laden. Der Plan wurde ohne Plangrundlage erstellt.')).toBeVisible();
});

test('deletes a sheet and keeps the tab usable', async ({ page }) => {
  await start(page, 'down');
  await page.getByRole('button', { name: 'Belegungsplan' }).click();
  await page.getByRole('button', { name: 'Planblatt löschen' }).click();
  await expect(page.getByRole('list', { name: 'Planblätter' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'PDF-Vorschau' })).toHaveCount(0);
});
