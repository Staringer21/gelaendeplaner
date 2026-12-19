import { expect, test, type Page } from '@playwright/test';

async function start(page: Page) {
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByLabel('Projektname')).toHaveValue('Neues Projekt');
  await page.getByRole('tab', { name: /Sicherheit/ }).click();
  const box = (await page.getByTestId('map').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const checks = (page: Page) => page.getByRole('region', { name: 'Prüfliste' });

test('exits, width proof and escape routes', async ({ page }) => {
  const c = await start(page);
  const visitors = page.getByLabel('Besucher', { exact: true });
  await visitors.fill('1000');
  await visitors.press('Enter');
  await expect(checks(page).getByText('Keine Ausgänge eingezeichnet: mindestens 2 nötig')).toBeVisible();

  // Two exits of 2.40 m: 2 × 1200 places.
  await page.getByRole('button', { name: 'Notausgang setzen' }).click();
  await page.mouse.click(c.x - 150, c.y);
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 1');
  await expect(page.getByTestId('exit-capacity')).toHaveText('1.200 Pers.');
  await page.getByRole('button', { name: 'Tor setzen' }).click();
  await page.mouse.click(c.x + 150, c.y);
  const proof = page.getByTestId('width-proof');
  await expect(proof.getByRole('row')).toHaveCount(4);
  await expect(page.getByTestId('width-proof-status')).toHaveText('Ausreichend: 2.400 Plätze für 1.000 Personen.');

  await visitors.fill('3000');
  await visitors.press('Enter');
  await expect(page.getByTestId('width-proof-status')).toHaveText('Zu schmal: 600 Personen mehr als die Ausgänge zulassen.');
  await expect(checks(page).getByText('Ausgänge zu schmal: 600 Personen mehr als die Breiten zulassen')).toBeVisible();

  // An escape route: click, double click to finish; it is selected afterwards.
  await page.getByRole('button', { name: 'Rettungsweg zeichnen' }).click();
  await page.mouse.click(c.x - 100, c.y + 100);
  // Wait out the double-click time, else the two clicks count as one double click.
  await page.waitForTimeout(300);
  await page.mouse.dblclick(c.x + 100, c.y + 100);
  await expect(page.getByTestId('props-title')).toHaveText('Rettungsweg');
  const width = page.getByLabel('Breite in Metern', { exact: true });
  await width.fill('1');
  await width.press('Enter');
  await expect(checks(page).getByText('Rettungsweg: 1 m sind schmaler als 1,20 m')).toBeVisible();

  // Back to the selection tool; Delete removes the route, undo brings it back.
  await page.keyboard.press('Escape');
  await page.getByTestId('map').focus();
  await page.keyboard.press('Delete');
  await expect(checks(page).getByText(/schmaler als 1,20 m/)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(checks(page).getByText('Rettungsweg: 1 m sind schmaler als 1,20 m')).toBeVisible();

  // A click on the exit selects it; dragging moves it in one undo step.
  await page.mouse.click(c.x + 400, c.y - 200);
  await page.mouse.click(c.x - 150, c.y);
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 1');
  await page.mouse.move(c.x - 150, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x - 150, c.y - 80, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveAttribute('title', 'Rückgängig: Verschieben (Strg+Z)');
});

test('signs and the staff of a stand', async ({ page }) => {
  const c = await start(page);
  await page.getByRole('button', { name: 'Feuerstelle / Grill' }).click();
  await page.mouse.click(c.x, c.y);
  await expect(checks(page).getByText('Feuerstelle / Grill: kein Feuerlöscher im Umkreis von 10 m')).toBeVisible();
  await page.getByRole('button', { name: 'Feuerlöscher ABC' }).click();
  await page.mouse.click(c.x + 10, c.y);
  await expect(checks(page).getByText(/kein Feuerlöscher/)).toHaveCount(0);
  await page.keyboard.press('Escape');

  // A stand with staff counts towards the Mitwirkende.
  await page.getByRole('tab', { name: /Zelte/ }).click();
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await page.mouse.click(c.x, c.y + 150);
  await page.keyboard.press('Escape');
  await page.mouse.click(c.x, c.y + 150);
  await page.getByLabel('Name des neuen Stands').fill('Bar');
  await page.getByLabel('Name des neuen Stands').press('Enter');
  await expect(page.getByLabel('Standname')).toHaveValue('Bar');
  const staff = page.getByLabel('Mitwirkende', { exact: true });
  await staff.fill('5');
  await staff.press('Enter');
  await page.getByRole('tab', { name: /Sicherheit/ }).click();
  await expect(page.getByTestId('staff-objects')).toHaveText('5');
  await expect(page.getByTestId('persons-total')).toHaveText('5');
});
