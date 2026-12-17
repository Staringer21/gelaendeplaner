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

/** Two 3 × 3 tents side by side joined into the stand "Bierstand"; returns the map centre. */
async function bierstand(page: Page) {
  const box = (await page.getByTestId('map').boundingBox())!;
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await page.mouse.move(c.x, c.y);
  await page.mouse.click(c.x, c.y);
  await page.mouse.move(c.x + px(3.2), c.y - px(0.15));
  await page.mouse.click(c.x + px(3.2), c.y - px(0.15));
  await page.keyboard.press('Escape');
  await page.mouse.click(c.x, c.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(c.x + px(3), c.y);
  await page.keyboard.up('Shift');
  await page.getByLabel('Name des neuen Stands').fill('Bierstand');
  await page.getByRole('button', { name: 'Zu Stand verbinden' }).click();
  await expect(page.getByLabel('Standname')).toHaveValue('Bierstand');
  return c;
}

/**
 * Screen position of stand-local metres in the editor. The editor fits the tents (x −1,5…4,5,
 * y −1,5…1,5) plus 1 m margin with 40 px padding.
 */
async function editorAt(page: Page, x: number, y: number) {
  const b = (await page.getByTestId('editor-map').boundingBox())!;
  const res = Math.max(8 / (b.width - 80), 5 / (b.height - 80));
  return { x: b.x + b.width / 2 + (x - 1.5) / res, y: b.y + b.height / 2 - y / res };
}

async function editorClick(page: Page, x: number, y: number) {
  const p = await editorAt(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

test('furnishes a stand with tables, a fridge and a free area', async ({ page }) => {
  await bierstand(page);
  await page.getByRole('button', { name: 'Stand einrichten' }).click();
  await expect(page.getByTestId('editor-title')).toHaveText('Stand „Bierstand“ einrichten');
  expect(page.url()).toContain('#/stand/');

  // A table against the back wall of the first tent.
  await page.getByRole('button', { name: /^Biertisch/ }).click();
  await editorClick(page, 0, 1.2);
  await page.keyboard.press('Escape');
  const list = page.getByTestId('stand-items');
  await expect(list).toContainText('Biertisch');
  await expect(page.getByText('Keine Probleme im Stand.')).toBeVisible();

  // Select it, duplicate below (touching), turn the copy.
  await editorClick(page, 0, 1.2);
  await expect(page.getByTestId('props-title')).toHaveText('Biertisch');
  await page.keyboard.press('Control+d');
  await expect(page.getByTestId('props-title')).toHaveText('Biertisch');
  await page.keyboard.press('Escape');
  await expect(list.locator('dd')).toHaveText('2 ×');
  await expect(page.getByText('Keine Probleme im Stand.')).toBeVisible();

  // A free area across both tables: warnings.
  await page.getByRole('button', { name: /^Freiraum/ }).click();
  await editorClick(page, 0, 0.5);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Biertisch steht im Freiraum')).toHaveCount(2);

  // Select it where no table stands, change its width, then remove it: fine again.
  await editorClick(page, 0, -0.5);
  await expect(page.getByTestId('props-title')).toHaveText('Freiraum');
  await page.getByLabel('Breite des Freiraums').fill('0,5');
  await page.getByLabel('Breite des Freiraums').press('Enter');
  await page.getByRole('button', { name: 'Löschen' }).click();
  await expect(page.getByText('Keine Probleme im Stand.')).toBeVisible();

  // A fridge in the second tent is a power consumer.
  await page.getByRole('button', { name: /^Kühlschrank/ }).click();
  await editorClick(page, 3, 0);
  await page.keyboard.press('Escape');
  await editorClick(page, 3, 0);
  await expect(page.getByTestId('props-title')).toHaveText('Kühlschrank');
  await expect(page.getByLabel('Leistung in kW', { exact: true })).toHaveValue('0,5');
  await expect(page.getByRole('region', { name: 'Eigenschaften' })).toContainText('nicht angeschlossen');

  // Back on the map at the same scale; the stand counts its items, the fridge waits for power.
  await page.getByRole('button', { name: 'Zurück zur Karte' }).click();
  await expect(page.getByText('0,031 m/px')).toBeVisible();
  expect(page.url()).not.toContain('#/stand/');
  await expect(page.getByText('Kühlschrank ist nicht angeschlossen')).toBeVisible();
});

test('jumps from the check list into the editor; undo works there', async ({ page }) => {
  const c = await bierstand(page);
  await page.getByRole('button', { name: 'Stand einrichten' }).click();
  await page.getByRole('button', { name: /^Bierzeltgarnitur/ }).click();
  await editorClick(page, -1.5, 0); // half outside the stand
  await page.keyboard.press('Escape');
  await expect(page.getByText('Bierzeltgarnitur steht außerhalb der Zelte')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Keine Probleme im Stand.')).toBeVisible();
  await page.keyboard.press('Control+y');
  await page.getByRole('button', { name: 'Zurück zur Karte' }).click();

  await page.getByRole('button', { name: /außerhalb der Zelte/ }).click();
  await expect(page.getByTestId('editor-title')).toBeVisible();
  await expect(page.getByTestId('props-title')).toHaveText('Bierzeltgarnitur');
  // Moving it right by 2 m (arrow keys) brings it inside.
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByText('Keine Probleme im Stand.')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('map')).toBeVisible();
  await page.mouse.click(c.x, c.y);
  await expect(page.getByTestId('stand-item-count')).toHaveText('1');
});
