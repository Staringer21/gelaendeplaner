import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

// Keep tests offline and fast: no aerial or OSM tiles.
test.beforeEach(async ({ page }) => {
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  await page.goto('/');
  await expect(nameInput(page)).toHaveValue('Neues Projekt');
});

const nameInput = (page: Page) => page.getByLabel('Projektname');
const saveStatus = (page: Page) => page.getByTestId('save-status');

async function rename(page: Page, name: string) {
  await nameInput(page).fill(name);
  await nameInput(page).press('Enter');
  await expect(saveStatus(page)).toHaveText('Lokal gespeichert');
}

test('keeps the project after a reload', async ({ page }) => {
  await rename(page, 'Sommerfest 2027');
  await page.reload();
  await expect(nameInput(page)).toHaveValue('Sommerfest 2027');
  await expect(page.getByTestId('props-name')).toHaveText('Sommerfest 2027');
});

test('undoes and redoes with buttons and keyboard', async ({ page }) => {
  await rename(page, 'Erster Name');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(nameInput(page)).toHaveValue('Neues Projekt');
  await page.getByRole('button', { name: 'Wiederholen' }).click();
  await expect(nameInput(page)).toHaveValue('Erster Name');

  await page.getByTestId('map').click();
  await page.keyboard.press('Control+z');
  await expect(nameInput(page)).toHaveValue('Neues Projekt');
  await page.keyboard.press('Control+y');
  await expect(nameInput(page)).toHaveValue('Erster Name');
});

test('stores the home view in the project', async ({ page }) => {
  const home = page.getByTestId('props-home');
  const before = await home.textContent();
  const box = (await page.getByTestId('map').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 200, box.y + box.height / 2 - 100, { steps: 10 });
  await page.mouse.up();

  await page.getByRole('button', { name: 'Startansicht ändern' }).click();
  await page.getByRole('menuitem', { name: 'Als Startansicht setzen' }).click();
  await expect(home).not.toHaveText(before!);
  const after = await home.textContent();
  await expect(saveStatus(page)).toHaveText('Lokal gespeichert');

  await page.reload();
  await expect(page.getByTestId('props-home')).toHaveText(after!);
});

test('saves a backup file and loads it again', async ({ page, browser }) => {
  await rename(page, 'Straßenfest Backup');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Datei', exact: true }).click();
  // The open menu hangs below the header and must not scroll it sideways.
  await expect(page.getByRole('menuitem', { name: 'Als Datei sichern' })).toBeInViewport();
  expect(await page.locator('.header').evaluate((el) => el.scrollLeft)).toBe(0);
  await page.getByRole('menuitem', { name: 'Als Datei sichern' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('strassenfest-backup.festplan.json');
  const file = await readFile((await download.path())!, 'utf8');
  expect(JSON.parse(file)).toMatchObject({ schemaVersion: 10, name: 'Straßenfest Backup', crs: 'EPSG:25832' });

  // Same browser: the file becomes a copy next to the original.
  await page.getByTestId('file-input').setInputFiles({
    name: 'backup.festplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(file),
  });
  await expect(nameInput(page)).toHaveValue('Straßenfest Backup (Kopie)');

  // Fresh browser (empty storage): the file restores the original project.
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  await other.goto('/');
  await expect(nameInput(other)).toHaveValue('Neues Projekt');
  await other.getByTestId('file-input').setInputFiles({
    name: 'backup.festplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(file),
  });
  await expect(nameInput(other)).toHaveValue('Straßenfest Backup');
  await other.reload();
  await expect(nameInput(other)).toHaveValue('Straßenfest Backup');
  await context.close();
});

test('rejects files that are not projects', async ({ page }) => {
  await page.getByTestId('file-input').setInputFiles({
    name: 'falsch.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": "world"}'),
  });
  await expect(page.getByRole('alert')).toContainText('keine Projektdatei');
  await expect(nameInput(page)).toHaveValue('Neues Projekt');
});

test('creates, switches and deletes local projects', async ({ page }) => {
  await rename(page, 'Projekt A');
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name des neuen Projekts').fill('Projekt B');
  await dialog.getByRole('button', { name: 'Neues Projekt' }).click();
  await expect(dialog).toBeHidden();
  await expect(nameInput(page)).toHaveValue('Projekt B');

  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const rowA = dialog.getByRole('listitem').filter({ hasText: 'Projekt A' });
  await rowA.getByRole('button', { name: 'Öffnen' }).click();
  await expect(nameInput(page)).toHaveValue('Projekt A');

  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  page.once('dialog', (d) => void d.accept());
  await dialog.getByRole('listitem').filter({ hasText: 'Projekt B' }).getByRole('button', { name: 'Löschen' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  await expect(dialog.getByRole('listitem')).toContainText('Projekt A');
});

test('switches the background layer', async ({ page }) => {
  await page.getByRole('radio', { name: 'OSM' }).click();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'OSM' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Luftbild' })).not.toBeChecked();
});
