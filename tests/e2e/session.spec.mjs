import { expect, test } from '@playwright/test';
import { localPassword } from '../../scripts/local/seed.mjs';

async function login(page, username) {
  await page.goto('/');
  await page.getByLabel('Login').fill(username);
  await page.getByLabel('Hasło').fill(localPassword);
  await page.getByRole('button', { name: /Wejdź do drużyny/ }).click();
}

test('niezalogowana osoba widzi tylko logowanie, a złe hasło jest odrzucane', async ({ page }) => {
  await page.goto('/?gmGame=1');
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
  await page.getByLabel('Login').fill('test-gm');
  await page.getByLabel('Hasło').fill('nieprawidlowe');
  await page.getByRole('button', { name: /Wejdź do drużyny/ }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('gracz widzi własną postać i nie otwiera panelu MG', async ({ page }) => {
  await login(page, 'test-gracz1');
  await expect(page.getByRole('heading', { name: 'Testowy Wojownik' })).toBeVisible();
  await expect(page.getByText('Testowa Czarodziejka')).toHaveCount(0);
  await page.goto('/?gmGame=1');
  await expect(page.getByText('Widok gry jest dostępny tylko dla prowadzącego ją GM.')).toBeVisible();
});

test('MG rozpoczyna sesję, dwoje graczy dołącza i pojawia się u MG bez odświeżania', async ({ browser }) => {
  const [gm, first, second] = await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage()));
  await login(gm, 'test-gm');
  await expect(gm.getByRole('heading', { name: 'Twoje gry' })).toBeVisible();
  await gm.goto('/?gmGame=1');
  await gm.getByRole('button', { name: 'Rozpocznij sesję' }).click();
  await expect(gm.getByRole('button', { name: 'Zakończ sesję' })).toBeVisible();
  for (const [page, username] of [[first, 'test-gracz1'], [second, 'test-gracz2']]) {
    await login(page, username);
    await page.getByRole('button', { name: 'Wejdź do gry' }).click();
    await expect(page.getByRole('heading', { name: 'Testowa kampania' })).toBeVisible();
  }
  await expect(gm.getByRole('heading', { name: 'Postacie w bieżącej sesji (2)' })).toBeVisible();
});
