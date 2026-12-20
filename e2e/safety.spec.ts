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

test('exits with corridors and the width proof', async ({ page }) => {
  const c = await start(page);
  const visitors = page.getByLabel('Besucher', { exact: true });
  await visitors.fill('1000');
  await visitors.press('Enter');
  await expect(checks(page).getByText('Keine Ausgänge eingezeichnet: mindestens 2 nötig')).toBeVisible();

  // Two exits with corridors of 2.40 m: 2 × 1200 places. Click, double click to finish.
  const draftWidth = page.getByLabel('Korridor: Breite in Metern');
  await draftWidth.fill('2,4');
  await draftWidth.press('Enter');
  // The tool stays active after a corridor; a second click on its button would end it.
  await page.getByRole('button', { name: 'Notausgang', exact: true }).click();
  const corridor = async (y: number) => {
    await page.mouse.click(c.x - 150, y);
    // Wait out the double-click time, else the two clicks count as one double click.
    await page.waitForTimeout(300);
    await page.mouse.dblclick(c.x - 150, y - 100);
  };
  await corridor(c.y);
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 1');
  await expect(page.getByTestId('exit-capacity')).toHaveText('1.200 Pers.');
  await corridor(c.y + 200);
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 2');
  const proof = page.getByTestId('width-proof');
  await expect(proof.getByRole('row')).toHaveCount(4);
  await expect(page.getByTestId('width-proof-status')).toHaveText('Ausreichend: 2.400 Plätze für 1.000 Personen.');

  // The arrow at the end turns in 45° steps.
  await page.getByRole('button', { name: 'Pfeil 45° im Uhrzeigersinn drehen' }).click();
  await expect(page.getByLabel('Richtung des Pfeils')).toHaveValue('1');

  await visitors.fill('3000');
  await visitors.press('Enter');
  await expect(page.getByTestId('width-proof-status')).toHaveText('Zu schmal: 600 Personen mehr als die Ausgänge zulassen.');
  await expect(checks(page).getByText('Ausgänge zu schmal: 600 Personen mehr als die Breiten zulassen')).toBeVisible();

  // A corridor narrower than 1.20 m.
  await page.getByTestId('map').focus();
  await page.keyboard.press('Escape');
  await page.mouse.click(c.x - 150, c.y + 200);
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 2');
  const width = page.getByLabel('Breite in Metern', { exact: true });
  await width.fill('1');
  await width.press('Enter');
  await expect(checks(page).getByText('Notausgang 2: lichte Breite 1 m, mindestens 1,20 m nötig')).toBeVisible();

  // Delete removes the exit, undo brings it back.
  await page.getByTestId('map').focus();
  await page.keyboard.press('Delete');
  await expect(checks(page).getByText(/mindestens 1,20 m nötig/)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(checks(page).getByText('Notausgang 2: lichte Breite 1 m, mindestens 1,20 m nötig')).toBeVisible();

  // A click on the corridor selects it; dragging its band (not a point) moves it in one undo step.
  await page.mouse.click(c.x + 400, c.y - 200);
  await page.mouse.click(c.x - 150, c.y - 25);
  await expect(page.getByTestId('props-title')).toHaveText('Notausgang 1');
  await page.mouse.move(c.x - 150, c.y - 25);
  await page.mouse.down();
  await page.mouse.move(c.x - 100, c.y - 25, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveAttribute('title', 'Rückgängig: Verschieben (Strg+Z)');
  // Dragging its start point reshapes it.
  await page.mouse.move(c.x - 100, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x - 120, c.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveAttribute('title', 'Rückgängig: Form ändern (Strg+Z)');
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
