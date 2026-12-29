import { expect, test } from '@playwright/test';
import { act, endSession, freshSession, join, login, openPages, startBattle } from './helpers.mjs';

const lost = page => page.getByText('Brak połączenia. Dane mogą być nieaktualne.');

test('po utracie sieci widok walki sam wraca do aktualnego stanu', async ({ browser }) => {
  const [gm, player] = await openPages(browser, 2);
  await login(gm, 'test-gm');
  await freshSession(gm);
  await login(player, 'test-gracz1');
  await join(player);
  await startBattle(gm, { 'Testowy Wojownik': 20, goblin: 10 });
  await expect(player.getByText('Tura: Testowy Wojownik')).toBeVisible();

  await player.context().setOffline(true);
  await expect(lost(player)).toHaveCount(1);
  await act(gm, {}, 'next');
  await expect(player.getByText('Tura: Testowy Wojownik')).toBeVisible();
  await player.context().setOffline(false);
  await expect(player.getByText('Tura: Goblin Boss')).toBeVisible({ timeout: 5000 });
  await expect(lost(player)).toHaveCount(0);
  await endSession(gm);
});

test('chwilowa awaria serwera nie wymaga odświeżenia strony ani ponownego logowania', async ({ browser }) => {
  const [player] = await openPages(browser, 1);
  await login(player, 'test-gracz1');
  let broken = true;
  await player.route('**/api/**', route => broken
    ? route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' }) : route.continue());
  await player.reload();
  await expect(lost(player)).toHaveCount(1);
  await expect(player.getByLabel('Hasło')).toHaveCount(0);
  broken = false;
  await expect(player.getByRole('heading', { name: 'Testowy Wojownik' })).toBeVisible();
  await expect(lost(player)).toHaveCount(0);
});
