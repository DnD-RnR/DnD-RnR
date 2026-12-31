import { expect, test } from '@playwright/test';
import { addGoblin, freshSession, endSession, join, login, openPages } from './helpers.mjs';

test('remis inicjatywy: gracz na telefonie ustala kolejność postaci, a MG miejsce potwora', async ({ browser }) => {
  test.setTimeout(60_000);
  const [gm, fighter, wizard] = await openPages(browser, 3);
  await fighter.setViewportSize({ width: 360, height: 740 });
  await login(gm, 'test-gm');
  await freshSession(gm);
  await login(fighter, 'test-gracz1'); await join(fighter);
  await login(wizard, 'test-gracz2'); await join(wizard);

  await addGoblin(gm);
  await gm.getByRole('button', { name: 'Dalej: postacie' }).click();
  await gm.getByRole('checkbox', { name: /Testowy Wojownik/ }).check();
  await gm.getByRole('checkbox', { name: /Testowa Czarodziejka/ }).check();
  await gm.getByRole('button', { name: 'Dalej: inicjatywa' }).click();
  // The modifiers from the cards are added on the server, so the rolls are chosen to give 15 for everyone.
  const total = 15;
  await gm.getByRole('group', { name: /Goblin Boss/ }).getByLabel('Wynik końcowy').fill(String(total));
  for (const name of ['Testowy Wojownik', 'Testowa Czarodziejka']) {
    const group = gm.getByRole('group', { name: new RegExp(name) });
    const modifier = Number((await group.getByText(/Modyfikator z karty/).textContent()).match(/[+-]\d+/)[0]);
    await group.getByLabel('Wynik k20').fill(String(total - modifier));
  }
  await gm.getByRole('button', { name: 'Rozpocznij bitwę' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByRole('heading', { name: 'Remis inicjatywy' })).toBeVisible();
  await expect(fighter.getByText('Goblin Boss')).toHaveCount(0);
  await expect(fighter.getByRole('button', { name: 'Zapisz kolejność potworów' })).toHaveCount(0);

  // The wizard goes first, chosen on the fighter's phone.
  const down = fighter.getByRole('button', { name: 'Testowy Wojownik: później' });
  if (await down.isEnabled()) await down.click();
  await expect(fighter.getByRole('listitem')).toHaveText([/Testowa Czarodziejka/, /Testowy Wojownik/]);
  expect(await fighter.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await fighter.screenshot({ path: test.info().outputPath('telefon.png') });
  await gm.screenshot({ path: test.info().outputPath('mg.png'), fullPage: true });
  await fighter.getByRole('button', { name: 'Zapisz naszą kolejność' }).click();
  for (const page of [fighter, wizard]) await expect(page.getByText('MG ustala kolejność przy remisie.')).toBeVisible();

  // The GM moves the monster to the front; the characters stay in the order of the players.
  const place = gm.getByRole('listitem');
  await expect(place.filter({ hasText: /Testowa|Testowy/ })).toHaveText([/Czarodziejka/, /Wojownik/]);
  const up = gm.getByRole('button', { name: 'Goblin Boss: wcześniej' });
  while (await up.isEnabled()) await up.click();
  await expect(place).toHaveText([/Goblin Boss/, /Testowa Czarodziejka/, /Testowy Wojownik/]);
  await expect(gm.getByRole('button', { name: 'Testowy Wojownik: wcześniej' })).toBeDisabled();
  await gm.getByRole('button', { name: 'Zapisz kolejność potworów' }).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByText('Tura: Goblin Boss')).toBeVisible();
  await gm.getByRole('button', { name: 'Następna tura' }).or(gm.getByRole('button', { name: 'Zakończ turę' })).click();
  for (const page of [gm, fighter, wizard]) await expect(page.getByText('Tura: Testowa Czarodziejka')).toBeVisible();
  await endSession(gm);
});
