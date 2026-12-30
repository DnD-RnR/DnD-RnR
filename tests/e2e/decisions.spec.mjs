import { expect, test } from '@playwright/test';
import { act, read, send, startBattle } from './helpers.mjs';
import { fitsPhone, withHero } from './hero.mjs';

const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });

test('MG wyłącza racje, obniża maksimum PW, a długi odpoczynek bez racji je przywraca', ({ browser }) => withHero(browser, 'Testowy Wyczerpany', 10, async ({ gm, player, name, statisticsNow }) => {
  try {
    const card = gm.locator('.card').filter({ hasText: name }).last();
    await card.getByText('Obniżone maksimum PW i cechy').click();
    await card.getByLabel('O ile').fill('4');
    await card.getByRole('button', { name: 'Obniż', exact: true }).click();
    await expect(card.getByText('Maksimum PW: −4. Wróci po długim odpoczynku.')).toBeVisible();
    expect((await statisticsNow()).maxHp).toBe(6);
    await player.getByRole('navigation', { name: 'Zakładki postaci' }).getByRole('button', { name: 'Statystyki' }).click();
    await expect(player.getByText(/Obniżone wartości: Maksimum PW −4/)).toBeVisible();
    await fitsPhone(player);

    await gm.getByRole('button', { name: /Edytuj/ }).first().click();
    await gm.getByLabel(/Długi odpoczynek wymaga racji/).click();
    await expect(gm.getByText('Długi odpoczynek nie wymaga już racji.')).toBeVisible();
    await shot(gm, 'zasady-kampanii');
    await gm.goto('/?gmGame=1');
    await gm.getByText('Odpoczynek i upływ czasu').click();
    await expect(gm.getByRole('spinbutton', { name: /Racje/ })).toHaveCount(0);
    let question = '';
    gm.once('dialog', dialog => { question = dialog.message(); });
    await gm.getByRole('button', { name: 'Zatwierdź długi odpoczynek' }).click();
    await expect(gm.getByText(/Zapisano długi odpoczynek/)).toBeVisible();
    expect(question).toContain('16 godzin');
    const values = await statisticsNow();
    expect([values.hp, values.maxHp]).toEqual([10, 10]);
  } finally { await send(gm, '/games/1/settings', { rationsRequired: true }); }
}));

test('gracz na telefonie ogłusza przeciwnika, udziela pierwszej pomocy i sam budzi się po krótkim odpoczynku', ({ browser }) => withHero(browser, 'Testowy Łagodny', 10, async ({ gm, player, id, name, statisticsNow }) => {
  const { battle } = await startBattle(gm, { [name]: 20, goblin: 1 });
  const goblin = battle.fighters.find(fighter => !fighter.characterId), hero = battle.fighters.find(fighter => fighter.characterId);
  await act(gm, { kind: 'resolve', note: 'Wcześniejsze rany', targetId: goblin.id, effect: 'damage', amount: goblin.hp - 1, damageType: 'ogień' });
  await gm.goto('/?gmGame=1&battle=1');
  await player.reload();
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();

  await player.getByRole('button', { name: /^Akcja\s*Dostępna/ }).click();
  await player.getByRole('combobox', { name: 'Cel', exact: true }).selectOption(goblin.id);
  await player.getByLabel('Wynik k20 (bez premii)').fill('19');
  await player.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
  await player.getByLabel(/Ogłusz zamiast zabić/).check();
  await fitsPhone(player);
  await shot(player, 'wybor-ogluszenia');
  await player.getByRole('button', { name: 'Zastosuj obrażenia' }).click();
  await expect(player.getByText('Goblin Boss traci przytomność zamiast zginąć.')).toBeVisible();
  await expect(player.getByText(/istota jest nieprzytomna przy 1 PW/)).toBeVisible();
  await expect(gm.getByText(/Na polu bitwy nie ma już potworów zdolnych do walki/)).toBeVisible();
  await fitsPhone(player);
  await shot(player, 'ogluszony');

  await player.getByRole('button', { name: 'Zakończ turę' }).click();
  await expect(gm.getByText(/Goblin Boss jest bez przytomności i pomija turę/)).toBeVisible();
  await gm.getByRole('button', { name: 'Następna tura' }).click();
  await player.getByText('Pierwsza pomoc dla nieprzytomnego').click();
  await player.getByLabel('k20 bez premii', { exact: true }).fill('15');
  await fitsPhone(player);
  await shot(player, 'pierwsza-pomoc');
  await player.getByRole('button', { name: 'Udziel pierwszej pomocy' }).click();
  await expect(player.getByText(/pierwsza pomoc dla Goblin Boss — sukces/)).toBeVisible();
  await expect(player.getByText(/istota jest nieprzytomna przy 1 PW/)).toHaveCount(0);

  // An outdated view would be refused with a version conflict.
  await expect(gm.getByText(/pierwsza pomoc dla Goblin Boss — sukces/)).toBeVisible();
  await gm.getByText('Rozstrzygnięcie GM: obrażenia lub leczenie').click();
  await gm.getByLabel('Opis rozstrzygnięcia').fill('Pałka w głowę');
  await gm.getByRole('combobox', { name: 'Cel', exact: true }).selectOption(hero.id);
  await gm.getByRole('combobox', { name: 'Typ obrażeń' }).selectOption('obuchowe');
  await gm.getByLabel('Obrażenia przed odpornością').fill('30');
  await gm.getByLabel(/Ogłusz zamiast zabić/).check();
  await gm.getByRole('button', { name: 'Zastosuj rozstrzygnięcie' }).click();
  await expect(player.getByText(`${name} jest bez przytomności i pomija turę.`, { exact: false })).toBeVisible();
  expect((await statisticsNow()).hp).toBe(1);

  await gm.getByRole('button', { name: 'Zakończ walkę', exact: true }).click();
  await expect(gm.getByRole('heading', { name: 'Podsumowanie walki' })).toBeVisible();
  await gm.goto('/?gmGame=1');
  await expect(gm.getByText('Nieprzytomność po ogłuszeniu.')).toBeVisible();
  await shot(gm, 'mg-pierwsza-pomoc');
  await gm.getByText('Odpoczynek i upływ czasu').click();
  await gm.getByRole('button', { name: 'Zatwierdź krótki odpoczynek' }).click();
  await expect(gm.getByText(/Zapisano krótki odpoczynek/)).toBeVisible();
  await expect(gm.getByText('Nieprzytomność po ogłuszeniu.')).toHaveCount(0);
  expect((await read(player, `/characters/${id}/spell-resources`)).spellcasting.knockedOut).toBe(false);
}));

test('wybór puli tymczasowych PW mieści się na karcie i nie zasłania walki', ({ browser }) => withHero(browser, 'Testowy Obdarowany', 10, async ({ gm, player, name }) => {
  const { battle } = await startBattle(gm, { [name]: 20, goblin: 1 });
  const hero = battle.fighters.find(fighter => fighter.characterId);
  // Only the World Tree gift offers a choice. The rule itself is covered by the server tests.
  let offered = true, sent;
  await player.route('**/api/games/1/battle', async route => {
    const response = await route.fetch(), data = await response.json();
    if (offered) Object.assign(data.battle.fighters.find(fighter => fighter.id === hero.id), { tempHp: 8, treeGift: { sourceId: hero.id }, tempHpChoice: { amount: 5, treeGift: null } });
    await route.fulfill({ response, json: data });
  });
  await player.route('**/api/games/1/battle/act', async route => { sent = route.request().postDataJSON(); offered = false; await route.fulfill({ status: 409, json: { error: 'Test' } }); });
  await player.reload();
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();
  const choice = player.getByRole('button', { name: /Weź zamiast nich 5/ });
  await expect(choice).toBeVisible();
  await expect(player.getByRole('dialog')).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Zakończ turę' })).toBeEnabled();
  await fitsPhone(player);
  await shot(player, 'wybor-puli');
  await choice.click();
  await expect.poll(() => sent?.kind).toBe('temp-hp-choice');
  expect(sent.actorId).toBe(hero.id);
}));
