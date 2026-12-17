import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// Runs against the in-browser fake backend (VITE_BACKEND=fake, see playwright.config.ts):
// pages of one browser context share the fake server, each page is its own person.

async function openApp(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.route(/owsproxy\.lgl-bw\.de|tile\.openstreetmap\.org/, (route) => route.abort());
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await expect(page.getByLabel('Projektname')).toHaveValue('Neues Projekt');
  return page;
}

async function signUp(page: Page, email: string) {
  await page.getByTestId('account-button').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('E-Mail-Adresse').fill(email);
  await dialog.getByLabel('Passwort').fill('geheim123');
  await dialog.getByRole('button', { name: 'Konto erstellen' }).click();
  await expect(page.getByTestId('account-button')).toHaveText(email);
}

const status = (page: Page) => page.getByTestId('cloud-status');
const nameInput = (page: Page) => page.getByLabel('Projektname');

test('two people share a cloud project with an edit lock', async ({ context }) => {
  const anna = await openApp(context);
  await signUp(anna, 'anna@example.org');

  // Anna creates a cloud project and invites Ben, who has no account yet.
  await anna.getByRole('button', { name: 'Projekte', exact: true }).click();
  await anna.getByLabel('Name des neuen Cloud-Projekts').fill('Sommerfest');
  await anna.getByRole('button', { name: 'Neues Cloud-Projekt' }).click();
  await expect(status(anna)).toHaveText('Du bearbeitest');
  await expect(nameInput(anna)).toHaveValue('Sommerfest');
  await expect(anna.getByTestId('save-status')).toHaveText('In der Cloud gespeichert');

  await anna.getByRole('button', { name: 'Mitglieder …' }).click();
  await anna.getByLabel('E-Mail-Adresse der eingeladenen Person').fill('ben@example.org');
  await anna.getByLabel('Rolle der eingeladenen Person').selectOption('editor');
  await anna.getByRole('button', { name: 'Einladen' }).click();
  await expect(anna.getByRole('list', { name: 'Offene Einladungen' })).toContainText('ben@example.org');
  await anna.getByRole('dialog').getByRole('button', { name: 'Schließen' }).click();

  // Ben signs up and finds the project; Anna is editing, so he only views it.
  const ben = await openApp(context);
  await signUp(ben, 'ben@example.org');
  await ben.getByRole('button', { name: 'Projekte', exact: true }).click();
  const row = ben.getByRole('region', { name: 'Cloud-Projekte' }).getByRole('listitem').filter({ hasText: 'Sommerfest' });
  await expect(row).toContainText('in Bearbeitung von anna@example.org');
  await row.getByRole('button', { name: 'Öffnen' }).click();
  await expect(status(ben)).toHaveText('Wird gerade von anna@example.org bearbeitet');
  await expect(nameInput(ben)).toBeDisabled();
  await expect(ben.getByRole('button', { name: 'Bearbeiten starten' })).toHaveCount(0);
  await expect(ben.getByTestId('save-status')).toHaveText('Nur ansehen');

  // Anna's changes show up live.
  await nameInput(anna).fill('Sommerfest 2027');
  await nameInput(anna).press('Enter');
  await expect(anna.getByTestId('save-status')).toHaveText('In der Cloud gespeichert');
  await expect(nameInput(ben)).toHaveValue('Sommerfest 2027');

  // Anna stops, Ben takes over editing.
  await anna.getByRole('button', { name: 'Bearbeiten beenden' }).click();
  await expect(status(ben)).toHaveText('Niemand bearbeitet');
  await ben.getByRole('button', { name: 'Bearbeiten starten' }).click();
  await expect(status(ben)).toHaveText('Du bearbeitest');
  await expect(nameInput(ben)).toBeEnabled();
  await expect(status(anna)).toHaveText('Wird gerade von ben@example.org bearbeitet');

  // As owner, Anna can take the lock over; Ben falls back to viewing.
  await anna.getByRole('button', { name: 'Sperre übernehmen' }).click();
  await expect(status(anna)).toHaveText('Du bearbeitest');
  await expect(status(ben)).toHaveText('Wird gerade von anna@example.org bearbeitet');
  await expect(ben.getByRole('alert')).toContainText('übernommen');
  await expect(nameInput(ben)).toBeDisabled();
});

test('uploads a local project to the cloud', async ({ context }) => {
  const page = await openApp(context);
  await nameInput(page).fill('Lokales Fest');
  await nameInput(page).press('Enter');
  await expect(page.getByTestId('save-status')).toHaveText('Lokal gespeichert');
  await signUp(page, 'chef@example.org');

  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  const local = page.getByRole('region', { name: 'Projekte in diesem Browser' }).getByRole('listitem').filter({ hasText: 'Lokales Fest' });
  await local.getByRole('button', { name: 'In die Cloud übernehmen' }).click();
  await expect(status(page)).toHaveText('Du bearbeitest');
  await expect(page.getByTestId('cloud-bar')).toContainText('Eigentümer');

  // After a reload the cloud project opens again (view mode until editing starts).
  await page.reload();
  await expect(nameInput(page)).toHaveValue('Lokales Fest');
  await expect(status(page)).toHaveText('Niemand bearbeitet');
  await expect(page.getByRole('button', { name: 'Bearbeiten starten' })).toBeVisible();
});

test('keeps the header on one line in every state', async ({ context }) => {
  const page = await openApp(context);
  const header = page.locator('header');
  const height = (await header.boundingBox())!.height;
  const same = async () => expect((await header.boundingBox())!.height).toBe(height);

  await nameInput(page).fill('Ein ziemlich langer Projektname für das Sommerfest');
  await nameInput(page).press('Enter');
  await same();
  await signUp(page, 'eine.sehr.lange.adresse@beispiel-verein.example.org');
  await page.getByRole('button', { name: 'Projekte', exact: true }).click();
  await page.getByRole('button', { name: 'Neues Cloud-Projekt' }).click();
  await expect(status(page)).toHaveText('Du bearbeitest');
  await same();
  expect((await nameInput(page).boundingBox())!.width).toBeGreaterThan(150);
});
