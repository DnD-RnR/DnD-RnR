import { expect, test } from '@playwright/test';
import { addGoblin, endSession, join, login, logout, openPages } from './helpers.mjs';

// The main path of a game night, driven only through the interface.
test('walka MG i dwojga graczy: start, atak, tury, powrót po odświeżeniu i ponownym logowaniu, koniec', async ({ browser }) => {
  test.setTimeout(60_000);
  const [gm, fighter, wizard] = await openPages(browser, 3);
  await login(gm, 'test-gm');
  await endSession(gm);
  await gm.goto('/?gmGame=1');
  await gm.getByRole('button', { name: 'Rozpocznij sesję' }).click();
  await expect(gm.getByRole('button', { name: 'Zakończ sesję' })).toBeVisible();
  await login(fighter, 'test-gracz1'); await join(fighter);
  await login(wizard, 'test-gracz2'); await join(wizard);

  await addGoblin(gm);
  await gm.getByRole('button', { name: 'Dalej: postacie' }).click();
  await gm.getByRole('checkbox', { name: /Testowy Wojownik/ }).check();
  await gm.getByRole('checkbox', { name: /Testowa Czarodziejka/ }).check();
  await gm.getByRole('button', { name: 'Dalej: inicjatywa' }).click();
  await gm.getByRole('group', { name: /Goblin Boss/ }).getByLabel('Wynik końcowy').fill('1');
  await gm.getByRole('group', { name: /Testowy Wojownik/ }).getByLabel('Wynik k20').fill('20');
  await gm.getByRole('group', { name: /Testowa Czarodziejka/ }).getByLabel('Wynik k20').fill('10');
  await gm.getByRole('button', { name: 'Rozpocznij bitwę' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByText('Tura: Testowy Wojownik')).toBeVisible();
  await expect(wizard.getByRole('button', { name: 'Zakończ turę' })).toHaveCount(0);

  await fighter.getByRole('button', { name: /^Akcja\s*Dostępna/ }).click();
  const target = fighter.getByRole('combobox', { name: 'Cel', exact: true });
  await target.selectOption(await target.locator('option', { hasText: 'Goblin Boss' }).getAttribute('value'));
  await fighter.getByLabel('Wynik k20 (bez premii)').fill('18');
  await fighter.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
  await fighter.getByRole('button', { name: 'Zastosuj obrażenia' }).click();
  // Players see the damage they dealt, never the monster's hit points.
  const received = page => page.locator('dt', { hasText: 'Otrzymane obrażenia' }).locator('+ dd');
  for (const page of [fighter, wizard]) await expect(received(page)).toHaveText('4');
  await expect(gm.getByText('17 / 21')).toBeVisible();

  await fighter.getByRole('button', { name: 'Zakończ turę' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByText('Tura: Testowa Czarodziejka')).toBeVisible();

  await gm.reload();
  await expect(gm.getByText('Tura: Testowa Czarodziejka')).toBeVisible();
  await logout(wizard, 'test-gracz2');
  await login(wizard, 'test-gracz2');
  await wizard.getByRole('button', { name: 'Wróć do sesji' }).click();
  await expect(wizard.getByText('Tura: Testowa Czarodziejka')).toBeVisible();
  await expect(received(wizard)).toHaveText('4');
  await wizard.getByRole('button', { name: 'Zakończ turę' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByText('Tura: Goblin Boss')).toBeVisible();
  await gm.getByRole('button', { name: 'Następna tura' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByRole('heading', { name: 'Runda 2' })).toBeVisible();

  gm.once('dialog', dialog => dialog.accept());
  await gm.getByRole('button', { name: 'Zakończ walkę' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByRole('heading', { name: 'Podsumowanie walki' })).toBeVisible();
  await endSession(gm);
});
