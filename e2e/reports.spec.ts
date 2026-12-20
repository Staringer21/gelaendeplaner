import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

/** Resolution after three zoom-in clicks from the default 1 m/px. */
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

async function clickAt(page: Page, east: number, north: number, shift = false) {
  const box = (await page.getByTestId('map').boundingBox())!;
  const p = { x: box.x + box.width / 2 + east / RES, y: box.y + box.height / 2 - north / RES };
  await page.mouse.move(p.x, p.y);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  if (shift) await page.keyboard.up('Shift');
}

/** A stand "Crêpes" of two 3 × 3 tents and one loose tent. */
async function buildStand(page: Page) {
  await page.getByLabel('Projektname').fill('Sommerfest');
  await page.getByLabel('Projektname').press('Enter');
  await page.getByRole('button', { name: /^Zelt 3 × 3/ }).click();
  await clickAt(page, 0, 0);
  await clickAt(page, 3.1, 0);
  await clickAt(page, 12, 0);
  await page.keyboard.press('Escape');
  await clickAt(page, 0, 0);
  await clickAt(page, 3.1, 0, true);
  await page.getByLabel('Name des neuen Stands').fill('Crêpes');
  await page.getByRole('button', { name: 'Zu Stand verbinden' }).click();
  await expect(page.getByLabel('Standname')).toHaveValue('Crêpes');
  await page.keyboard.press('Escape');
}

async function download(page: Page, button: string) {
  const promise = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).click();
  const d = await promise;
  return { name: d.suggestedFilename(), bytes: await readFile((await d.path())!) };
}

test('shows the lists, downloads them and jumps back to the map', async ({ page }) => {
  await buildStand(page);
  await page.getByRole('button', { name: 'Auswertungen' }).click();

  const stands = page.getByTestId('report-stands');
  await expect(stands.getByRole('row', { name: /Crêpes Stand 2 × Zelt 3 × 3 18,0/ })).toBeVisible();

  await page.getByRole('tab', { name: 'Zeltliste' }).click();
  const tents = page.getByTestId('report-tents');
  await expect(tents.getByRole('row', { name: 'Zelt 3 × 3 3 2 1' })).toBeVisible();
  const csv = await download(page, 'CSV herunterladen');
  expect(csv.name).toBe('sommerfest-zeltliste.csv');
  const text = csv.bytes.toString('utf8');
  expect(text.startsWith('﻿')).toBe(true);
  expect(text).toContain('Zelt;Anzahl;in Ständen;lose\r\nZelt 3 × 3;3;2;1\r\n');

  const all = await download(page, 'Alle Listen (ZIP)');
  expect(all.name).toBe('sommerfest-auswertungen.zip');
  expect(Object.keys(unzipSync(all.bytes)).sort()).toEqual(
    ['feuerloescher', 'itemliste', 'kabelliste', 'sonderbauten', 'standliste', 'stromlast', 'wasser', 'zaunmaterial', 'zeltliste'].map((f) => `${f}.csv`),
  );

  const qgis = await download(page, 'Export für QGIS (ZIP)');
  expect(qgis.name).toBe('sommerfest-qgis.zip');
  const files = unzipSync(qgis.bytes);
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['festplan.qgz', 'staende.geojson', 'flaechen.geojson', 'LIESMICH.txt', 'csv/zeltliste.csv']));
  const staende = JSON.parse(strFromU8(files['staende.geojson']!));
  expect(staende.features.map((f: { properties: { name: string } }) => f.properties.name)).toEqual(['Crêpes']);
  const qgs = strFromU8(unzipSync(files['festplan.qgz']!)['festplan.qgs']!);
  expect(qgs).toContain('<title>Sommerfest</title>');

  await page.getByRole('tab', { name: 'Standliste' }).click();
  await stands.getByRole('row', { name: /Crêpes/ }).getByRole('button', { name: 'Karte' }).click();
  await expect(page.getByTestId('map')).toBeVisible();
  await expect(page.getByLabel('Standname')).toHaveValue('Crêpes');
  await expect(page.getByRole('button', { name: 'Auswertungen' })).toHaveAttribute('aria-pressed', 'false');
});

test('saves the visible map as an image', async ({ page }) => {
  await buildStand(page);
  const png = await download(page, 'Als Bild');
  expect(png.name).toBe('sommerfest-karte.png');
  expect([...png.bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(png.bytes.length).toBeGreaterThan(2000);
});
