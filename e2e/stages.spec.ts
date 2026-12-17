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
});

/** Screen position of a point given in metres east/north of the map centre. */
async function at(page: Page, east: number, north: number) {
  const box = (await page.getByTestId('map').boundingBox())!;
  return { x: box.x + box.width / 2 + east / RES, y: box.y + box.height / 2 - north / RES };
}

async function clickAt(page: Page, east: number, north: number, shift = false) {
  const p = await at(page, east, north);
  await page.mouse.move(p.x, p.y);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
}

async function dragFromTo(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from);
  const b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x, a.y - 20, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

test('builds a stage from areas and connects its power', async ({ page }) => {
  await page.getByRole('tab', { name: 'Bühnen' }).click();
  await page.getByRole('button', { name: /^Bühne 8 × 6/ }).click();
  await clickAt(page, 0, 0); // x −4…4, y −3…3; Ton and Licht along the back edge (y −2,7)
  await page.getByRole('button', { name: /^Bühnenpodest 2 × 1/ }).click();
  await clickAt(page, 5.1, -2.4); // snaps against the right edge
  await page.keyboard.press('Escape');
  await expect(page.getByText('Bühne 8 × 6 hat keinen angeschlossenen Stromverbraucher')).toBeVisible();
  await expect(page.getByText('Ton ist nicht angeschlossen')).toBeVisible();
  await expect(page.getByText('Licht ist nicht angeschlossen')).toBeVisible();

  await clickAt(page, 0, 1);
  await clickAt(page, 5, -2.5, true);
  await page.getByLabel('Name der neuen Bühne').fill('Hauptbühne');
  await page.getByRole('button', { name: 'Zu Bühne verbinden' }).click();
  await expect(page.getByLabel('Bühnenname')).toHaveValue('Hauptbühne');
  await expect(page.getByTestId('owner-power')).toHaveText('2 Verbraucher · 33 kW');
  await expect(page.getByRole('button', { name: 'Stand einrichten' })).toHaveCount(0);
  await expect(page.getByText('Bühne „Hauptbühne“ hat keinen angeschlossenen Stromverbraucher')).toBeVisible();

  // A cable from a socket to "Ton" powers the stage.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Strom' }).click();
  await page.getByRole('button', { name: 'Steckdose setzen' }).click();
  await clickAt(page, -20, -2.7);
  await page.getByRole('button', { name: 'Kabel ziehen' }).click();
  await clickAt(page, -20, -2.7);
  await clickAt(page, -4 + 8 / 3, -2.7);
  await expect(page.getByTestId('cable-list')).toContainText('Steckdose 1 → Ton');
  await expect(page.getByText(/keinen angeschlossenen Stromverbraucher/)).toHaveCount(0);
});

test('special structures bring their consumers and take them along', async ({ page }) => {
  await page.getByRole('tab', { name: 'Sonderbauten' }).click();
  await page.getByRole('button', { name: /^Kühlanhänger/ }).click();
  await clickAt(page, 0, 0); // 6 × 2,5 m; its consumer sits at (0, −0,95)
  await page.keyboard.press('Escape');
  const warning = page.getByText('Kühlanhänger ist nicht angeschlossen');
  await expect(warning).toHaveCount(1);

  await clickAt(page, 1, 0.5);
  await expect(page.getByTestId('props-title')).toHaveText('Kühlanhänger');
  await page.getByLabel('Bezeichnung').fill('Kühlung Nord');
  await page.getByLabel('Bezeichnung').press('Enter');
  await expect(page.getByTestId('owner-power')).toHaveText('1 Verbraucher · 3 kW');

  // Second click on the consumer selects it: it belongs to the trailer for good.
  await clickAt(page, 0, -0.95);
  await expect(page.getByTestId('props-title')).toHaveText('Kühlanhänger');
  await expect(page.getByTestId('consumer-owner')).toHaveText('Kühlanhänger „Kühlung Nord“');
  await expect(page.getByLabel('Gehört zu')).toHaveCount(0);

  // Duplicating the trailer copies its consumer, deleting the copy removes it again.
  await clickAt(page, 1, 0.5);
  await page.keyboard.press('Control+d');
  await expect(warning).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(warning).toHaveCount(1);
});

test('locks a fence chain against moving and reshaping', async ({ page }) => {
  await page.getByRole('tab', { name: 'Zaun' }).click();
  await page.getByRole('button', { name: /Zaun zeichnen/ }).click();
  await clickAt(page, -20, 0);
  await clickAt(page, 22.8, 0.1); // 12 elements, end at x = 22,75
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape'); // leaves the fence tool, the chain stays selected
  await expect(page.getByRole('heading', { name: 'Zaunzug' })).toBeVisible();
  await page.getByLabel(/gesperrt/).check();
  await expect(page.getByTestId('tool-hint')).toContainText('Lage gesperrt');

  // Neither dragging the chain nor its end changes anything.
  await dragFromTo(page, [0, 0], [0, 10]);
  await dragFromTo(page, [22.75, 0], [22.75, 10]);
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveAttribute('title', /Zaun sperren/);
  await page.keyboard.press('Escape');
  await clickAt(page, 0, 10);
  await expect(page.getByRole('heading', { name: 'Zaunzug' })).toHaveCount(0);

  // Unlocked, the chain moves again.
  await clickAt(page, 0, 0);
  await page.getByLabel(/gesperrt/).uncheck();
  await dragFromTo(page, [0, 0], [0, 10]);
  await page.keyboard.press('Escape');
  await clickAt(page, 0, 10);
  await expect(page.getByRole('heading', { name: 'Zaunzug' })).toBeVisible();
});

test('keeps display thresholds per device in the settings tab', async ({ page }) => {
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await expect(page.getByLabel('Querstreben der Zaunelemente ab')).toHaveValue('0.1');
  await page.getByLabel('Items in Ständen ab').selectOption('0.2');
  await page.reload();
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await expect(page.getByLabel('Items in Ständen ab')).toHaveValue('0.2');
  await page.getByRole('button', { name: 'Standardwerte' }).click();
  await expect(page.getByLabel('Items in Ständen ab')).toHaveValue('0.05');
});
