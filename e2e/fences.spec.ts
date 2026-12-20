import { expect, test, type Locator, type Page } from '@playwright/test';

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
  await page.getByRole('tab', { name: 'Zaun' }).click();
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

/** Value of a row ("Füße") in a material table. */
const row = (table: Locator, name: string) => table.locator('dt', { hasText: name }).locator('+ dd');

test('draws a fence with a kink and counts its material', async ({ page }) => {
  await page.getByRole('button', { name: /Zaun zeichnen/ }).click();
  await expect(page.getByTestId('tool-hint')).toContainText('Klick setzt den Startpunkt');
  await clickAt(page, -20, 0);
  await expect(page.getByTestId('tool-hint')).toContainText('Klick bestätigt den Abschnitt');
  await clickAt(page, 22.8, 0.1); // 42.8 m: 12 elements
  await clickAt(page, 22, 10.6); // 10.5 m: 3 elements
  await page.keyboard.press('Enter');

  const total = page.getByTestId('fence-total');
  await expect(row(total, 'Elemente')).toHaveText('15');
  await expect(row(total, 'Länge')).toHaveText('52,50 m');
  await expect(row(total, 'Füße')).toHaveText('16');
  await expect(total.getByText('Gewichte')).toHaveCount(0);
  await expect(row(total, 'Schellen')).toHaveText('14');
  await expect(page.getByRole('heading', { name: 'Zaunzug' })).toBeVisible();

  // Undo removes one run at a time.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(row(total, 'Elemente')).toHaveText('12');
  await page.keyboard.press('Control+y');
  await expect(row(total, 'Elemente')).toHaveText('15');

  // Drag the free end further north: 17.5 m = 5 elements.
  await clickAt(page, 0, 0);
  const end = await at(page, 22, 10.5);
  const target = await at(page, 22, 17.6);
  await page.mouse.move(end.x, end.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y - 20, { steps: 4 });
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.mouse.up();
  await expect(row(total, 'Elemente')).toHaveText('17');
  await expect(page.getByText('Keine Probleme gefunden.')).toBeVisible();
});

test('makes an element movable with a wheel', async ({ page }) => {
  await page.getByRole('button', { name: /Zaun zeichnen/ }).click();
  await clickAt(page, -10, 0);
  await clickAt(page, 4, 0); // 14 m: 4 elements
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  // First click selects the chain (already selected after drawing), the next one the element.
  await clickAt(page, -5, 0);
  await expect(page.getByTestId('fence-element-position')).toHaveText('2 von 4');
  await page.getByRole('button', { name: 'Beweglich machen' }).click();
  await expect(page.getByTestId('fence-element-roller')).toHaveText('ja, Rolle am Anfang');
  const total = page.getByTestId('fence-total');
  await expect(row(total, 'Rollen')).toHaveText('1');
  await expect(row(total, 'Füße')).toHaveText('5');
  await expect(row(total, 'Schellen')).toHaveText('2');

  await page.getByRole('button', { name: 'Seite wechseln' }).click();
  await expect(page.getByTestId('fence-element-roller')).toHaveText('ja, Rolle am Ende');

  // A wheel at the free end replaces the foot.
  await clickAt(page, -9, 0);
  await expect(page.getByTestId('fence-element-position')).toHaveText('1 von 4');
  await page.getByRole('button', { name: 'Beweglich machen' }).click();
  await expect(row(total, 'Füße')).toHaveText('4');
  await page.getByRole('button', { name: 'Rolle entfernen' }).click();
  await expect(row(total, 'Füße')).toHaveText('5');
});

test('closes a ring on its own start point', async ({ page }) => {
  await page.getByRole('button', { name: /Zaun zeichnen/ }).click();
  await clickAt(page, -7, -3.5);
  await clickAt(page, 7, -3.5);
  await clickAt(page, 7, 3.5);
  await clickAt(page, -7, 3.5);
  await clickAt(page, -6.9, -3.4);
  const total = page.getByTestId('fence-total');
  await expect(row(total, 'Elemente')).toHaveText('12');
  await expect(row(total, 'Füße')).toHaveText('12');
  await expect(row(total, 'Schellen')).toHaveText('12');
  await expect(page.getByText('geschlossener Ring')).toBeVisible();
});

test('marks the outer boundary and turns elements into one emergency exit', async ({ page }) => {
  await page.getByRole('button', { name: /Zaun zeichnen/ }).click();
  await clickAt(page, -10, 0);
  await clickAt(page, 4, 0); // 14 m: 4 elements
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  // The chain is selected after drawing; only marked fences go into the permit plans.
  const boundary = page.getByRole('checkbox', { name: /Außenbegrenzung/ });
  await expect(boundary).not.toBeChecked();
  await boundary.check();
  await expect(boundary).toBeChecked();

  // A click with the exit tool on an element opens it; the neighbour widens it to 2 elements.
  await page.getByRole('tab', { name: /Sicherheit/ }).click();
  await page.getByRole('button', { name: 'Notausgang', exact: true }).click();
  await clickAt(page, -5, 0); // element 2 of 4
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 1');
  await expect(page.getByTestId('exit-width')).toHaveText('3,50 m');
  await clickAt(page, -1.5, 0); // element 3: next to it
  await expect(page.getByTestId('exit-width')).toHaveText('7,00 m');
  await expect(page.getByTestId('exit-capacity')).toHaveText('3.300 Pers.');
  // A third element does not widen it further: it becomes an exit of its own.
  await clickAt(page, 2, 0); // element 4
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 2');
  await expect(page.getByTestId('exit-width')).toHaveText('3,50 m');
});
