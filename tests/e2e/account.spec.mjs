import { expect, test } from '@playwright/test';
import { login, openPages } from './helpers.mjs';

test('nowe konto ustawia własne hasło, a zmiana hasła wylogowuje inne urządzenia', async ({ browser }) => {
  const [admin, phone, laptop] = await openPages(browser, 3);
  await login(admin, 'test-admin');
  await admin.getByRole('button', { name: 'Administracja' }).click();
  const form = admin.locator('form').filter({ hasText: 'Utwórz konto' });
  await form.getByLabel('Imię gracza').fill('Nowa Osoba');
  await form.getByLabel(/^Login/).fill('nowa-osoba');
  await form.getByLabel(/^Hasło/).fill('od-administratora');
  await form.getByRole('button', { name: 'Utwórz konto' }).click();
  await expect(admin.getByText('Konto utworzone.')).toBeVisible();

  const enter = async (page, password) => {
    await page.goto('/');
    await page.getByLabel('Login').fill('nowa-osoba');
    await page.getByLabel('Hasło').fill(password);
    await page.getByRole('button', { name: /Wejdź do drużyny/ }).click();
  };
  const change = async (page, current, next, repeated = next) => {
    await page.getByLabel('Obecne hasło').fill(current);
    await page.getByLabel(/^Nowe hasło/).fill(next);
    await page.getByLabel('Powtórz nowe hasło').fill(repeated);
    await page.getByRole('button', { name: 'Zmień hasło' }).click();
  };
  await enter(phone, 'od-administratora');
  await expect(phone.getByRole('heading', { name: 'Ustaw własne hasło.' })).toBeVisible();
  await change(phone, 'od-administratora', 'moje-wlasne-haslo', 'moje-inne-haslo');
  await expect(phone.getByRole('alert')).toContainText('Powtórzone hasło jest inne');
  await change(phone, 'od-administratora', 'moje-wlasne-haslo');
  await expect(phone.getByRole('heading', { name: 'Moje postacie' })).toBeVisible();

  await enter(laptop, 'moje-wlasne-haslo');
  await laptop.getByRole('button', { name: 'Moje konto' }).click();
  await change(laptop, 'moje-wlasne-haslo', 'calkiem-nowe-haslo');
  await expect(laptop.getByText('Hasło zmienione.')).toBeVisible();
  await phone.reload();
  await expect(phone.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
  await laptop.reload();
  await expect(laptop.getByRole('heading', { name: 'Moje postacie' })).toBeVisible();
});
