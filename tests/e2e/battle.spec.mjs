import { expect, test } from '@playwright/test';
import { endSession, freshSession, join, login, openPages, startBattle } from './helpers.mjs';

test('zakończenie sesji w trakcie walki kończy walkę u wszystkich i nie blokuje następnej', async ({ browser }) => {
  const [gm, player] = await openPages(browser, 2);
  await login(gm, 'test-gm');
  await freshSession(gm);
  await login(player, 'test-gracz1');
  await join(player);
  await startBattle(gm, { 'Testowy Wojownik': 20, goblin: 10 });
  await expect(player.getByRole('heading', { name: 'Runda 1' })).toBeVisible();

  await gm.goto('/?gmGame=1');
  await expect(gm.getByRole('link', { name: 'Wróć do walki' })).toBeVisible();
  const question = gm.waitForEvent('dialog').then(async dialog => { const text = dialog.message(); await dialog.accept(); return text; });
  await gm.getByRole('button', { name: 'Zakończ sesję' }).click();
  expect(await question).toContain('Trwająca walka też się zakończy.');
  await expect(gm.getByText('Sesja zakończona.')).toBeVisible();
  await expect(player.getByRole('heading', { name: 'Sesja niedostępna' })).toBeVisible();

  await gm.getByRole('button', { name: 'Rozpocznij sesję' }).click();
  await expect(gm.getByRole('link', { name: 'Rozpocznij walkę' })).toBeVisible();
  await join(player);
  await startBattle(gm, { 'Testowy Wojownik': 20, goblin: 10 });
  await expect(player.getByRole('heading', { name: 'Runda 1' })).toBeVisible();
  await endSession(gm);
});
