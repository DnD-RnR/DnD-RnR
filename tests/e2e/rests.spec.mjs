import { expect, test } from '@playwright/test';
import { act, login, openPages, read, send, startBattle } from './helpers.mjs';
import { fitsPhone, giveItem, longRest, phone, shortRest, startRest, withHero } from './hero.mjs';

test('gracz na telefonie wydaje Kość Wytrzymałości po krótkim odpoczynku, a długi odnawia PW i kości', ({ browser }) => withHero(browser, 'Testowy Ranny', 1, async ({ gm, player, name, statisticsNow }) => {
  const panel = player.getByRole('region', { name: 'Krótki odpoczynek' });
  await expect(panel).toHaveCount(0);
  await shortRest(gm);
  await expect(panel).toContainText('1 / 10');
  await panel.getByRole('spinbutton').fill('5');
  await panel.getByRole('button', { name: 'Wydaj Kość Wytrzymałości' }).click();
  await expect(panel.getByText('Odzyskano 7 PW.')).toBeVisible();
  await expect(panel).toContainText('8 / 10');
  await expect(panel).toContainText('Nie masz już Kości Wytrzymałości');
  await fitsPhone(player);

  await longRest(gm, name);
  await expect(panel).toHaveCount(0);
  const values = await statisticsNow();
  expect([values.hp, values.hitDice]).toEqual([10, 1]);
}));

test('Łotrzyk na telefonie używa zdolności gatunku, wybiera mistrzostwo broni i wytwarza przedmiot', ({ browser }) => withHero(browser, 'Testowy Rzemieślnik', 10, async ({ gm, player, id, name, statisticsNow }) => {
  const tabs = player.getByRole('navigation', { name: 'Zakładki postaci' });
  await tabs.getByRole('button', { name: 'Walka' }).click();
  await player.getByText(/Zasoby gatunku/).click();
  await player.getByLabel(/Potwierdzono z MG/).check();
  await player.getByRole('button', { name: 'Użyj poza walką' }).click();
  await expect.poll(async () => (await statisticsNow()).tempHp).toBe(2);

  await tabs.getByRole('button', { name: 'Wybory' }).click();
  const [first, second] = [player.getByLabel('Broń 1'), player.getByLabel('Broń 2')];
  await expect(first.locator('option[value=shortsword]')).toHaveCount(1);
  await expect(first.locator('option[value=greataxe]')).toHaveCount(0);
  await first.selectOption('shortsword');
  await second.selectOption('dagger');
  await player.getByRole('button', { name: 'Zapisz wybory' }).click();
  await expect.poll(async () => (await read(player, `/characters/${id}/choices`)).choices.weaponMastery).toEqual(['shortsword', 'dagger']);
  await expect(player.getByText('Wytwarzanie będzie dostępne po długim odpoczynku')).toBeVisible();

  await longRest(gm, name);
  await player.getByLabel('Przedmiot do wytworzenia').selectOption({ label: 'Wiadro · Narzędzia kowalskie' });
  await player.getByRole('button', { name: 'Wytwórz przedmiot' }).click();
  await expect(player.getByText('Wytworzono: Wiadro.')).toBeVisible();
  await fitsPhone(player);
  expect((await read(player, `/characters/${id}/inventory`)).items.map(item => item.name)).toContain('Wiadro');
  expect((await statisticsNow()).tempHp).toBe(0);
}));

test('MG na telefonie przerywa długi odpoczynek walką, wznawia go i kończy, a gracz widzi stan', ({ browser }) => withHero(browser, 'Testowy Śpioch', 1, async ({ gm, player, id, name, statisticsNow }) => {
  const shot = label => gm.screenshot({ path: test.info().outputPath(`${label}.png`) });
  await gm.setViewportSize(phone);
  await startRest(gm, 'długi');
  await expect(player.getByText('Długi odpoczynek trwa. Zakończy go MG.')).toBeVisible();
  await gm.getByText('Przerwij odpoczynek').first().click();
  await gm.getByLabel(/Minuty odpoczynku/).fill('30');
  await expect(gm.getByText('Mniej niż godzina odpoczynku: bez korzyści.')).toBeVisible();
  await gm.getByLabel(/Minuty odpoczynku/).fill('120');
  await expect(gm.getByText(`Korzyści krótkiego odpoczynku: ${name}.`)).toBeVisible();
  await fitsPhone(gm);
  await shot('przerwanie');
  await gm.getByRole('button', { name: 'Przerwij odpoczynek' }).click();
  await expect(gm.getByText(/zaliczono 2 godz. z 9 godz./)).toBeVisible();

  // The interruption gave the benefits of a Short Rest.
  const panel = player.getByRole('region', { name: 'Krótki odpoczynek' });
  await panel.getByRole('spinbutton').fill('5');
  await panel.getByRole('button', { name: 'Wydaj Kość Wytrzymałości' }).click();
  await expect(panel.getByText('Odzyskano 7 PW.')).toBeVisible();
  await startBattle(gm, { [name]: 20, goblin: 1 });
  await expect(gm.getByRole('link', { name: 'Wróć do walki' })).toBeVisible();
  await act(gm, {}, 'end');

  await expect(gm.getByRole('button', { name: 'Wznów długi odpoczynek' })).toBeVisible();
  await gm.getByRole('button', { name: 'Wznów długi odpoczynek' }).click();
  await expect(gm.getByText('Do końca brakuje 7 godz. czasu gry.')).toBeVisible();
  await fitsPhone(gm);
  await shot('wznowiony');
  await gm.getByRole('spinbutton', { name: new RegExp(`Racje.*${name}`) }).fill('1');
  await gm.getByRole('button', { name: 'Zakończ długi odpoczynek' }).click();
  await expect(gm.getByText(/Zapisano długi odpoczynek.*Zużyto 1 racji/)).toBeVisible();
  await expect(gm.getByRole('button', { name: 'Rozpocznij długi odpoczynek' })).toBeVisible();
  const values = await statisticsNow();
  expect([values.hp, values.hitDice]).toEqual([10, 1]);
  expect((await read(player, `/characters/${id}/inventory`)).items.some(item => /^Racje/.test(item.name))).toBe(false);
}));

test('Artysta na telefonie gra po odpoczynku i raz daje sojusznikowi heroiczną inspirację', ({ browser }) => withHero(browser, 'Testowy Lutnista', 10, async ({ gm, player, admin, id, name }) => {
  const [friend] = await openPages(browser, 1);
  await login(friend, 'test-gracz2');
  const ally = { name: 'Testowy Słuchacz', characterClass: 'Bard', level: 1, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)', subclass: '' };
  ally.id = (await send(friend, '/characters', ally)).id;
  try {
    const { statistics, revision } = await read(friend, `/characters/${ally.id}/statistics`);
    Object.assign(statistics.values, { hp: 9, maxHp: 9, tempHp: 0, hitDice: 1 });
    await send(friend, `/characters/${ally.id}/statistics`, { ...statistics, expectedRevision: revision });
    await send(gm, '/games/1/invitations', { characterId: ally.id });
    await send(friend, `/invitations/${(await read(friend, '/invitations')).invitations[0].id}/accept`, {});
    await send(friend, `/characters/${ally.id}/session/join`, { sessionId: (await read(gm, '/games/1')).activeSession.id });

    const panel = player.getByRole('region', { name: 'Pieśń po odpoczynku' }), song = player.getByRole('button', { name: 'Zagraj pieśń' });
    await expect(panel).toHaveCount(0);
    await shortRest(gm);
    await expect(panel).toContainText(/Potrzebujesz instrumentu w ekwipunku: .*Lutnia/);
    await giveItem(gm, id, 'Lutnia');
    await expect(panel.getByLabel('Instrument')).toHaveValue('lute');
    await expect(song).toBeDisabled();
    await panel.getByRole('checkbox', { name: ally.name }).check();
    await expect(panel.getByText('Kto słyszy pieśń (1 / 2)')).toBeVisible();
    await fitsPhone(player);
    await player.screenshot({ path: test.info().outputPath('piesn.png') });
    await song.click();
    await expect(player.getByText(`Heroiczna inspiracja: ${ally.name}.`)).toBeVisible();
    await expect(panel).toHaveCount(0);
    await friend.goto('/');
    await friend.locator('.card').filter({ hasText: ally.name }).getByRole('button', { name: 'Podgląd' }).click();
    await friend.getByRole('navigation', { name: 'Zakładki postaci' }).getByRole('button', { name: 'Statystyki' }).click();
    await expect(friend.locator('dl div').filter({ hasText: 'Heroiczna inspiracja' })).toContainText('Tak');
    await expect(gm.locator('.session-characters > *').filter({ hasText: ally.name })).toContainText('Heroiczna inspiracja: dostępna.');

    // The next rest opens a new song, but the ally still holds the inspiration.
    await shortRest(gm);
    await expect(panel.getByRole('checkbox', { name: `${ally.name} — ma już inspirację` })).toBeDisabled();

    // A Human who still holds inspiration after a Long Rest passes the new one on.
    const { spellcasting } = await read(friend, `/characters/${ally.id}/spell-resources`);
    await send(friend, `/characters/${ally.id}/spell-resources`, { kind: 'species-outside', ability: 'species-inspiration', version: spellcasting.resourceVersion, roll: 5, sides: 6 });
    await giveItem(gm, ally.id, /^Racje/);
    await startRest(gm, 'długi');
    for (const eater of [name, ally.name]) await gm.getByRole('spinbutton', { name: new RegExp(`Racje.*${eater}`) }).fill('1');
    await gm.getByRole('button', { name: 'Zakończ długi odpoczynek' }).click();
    const spare = player.getByRole('region', { name: 'Nadmiarowa inspiracja' });
    await expect(spare.getByLabel('Kto ją dostaje')).toHaveValue(String(ally.id));
    await fitsPhone(player);
    await spare.getByRole('button', { name: 'Oddaj inspirację' }).click();
    await expect(player.getByText(`Heroiczna inspiracja: ${ally.name}.`)).toBeVisible();
    await expect(spare).toHaveCount(0);
  } finally {
    await send(admin, `/admin/characters/${ally.id}/delete`, {});
  }
}, { build: { species: 'Człowiek (Human)', background: 'Artysta (Entertainer)' }, traits: { musician: ['Lute', 'Lyre', 'Drum'] } }));

test('Łowca na telefonie używa Tireless na karcie i w walce', ({ browser }) => withHero(browser, 'Testowy Tropiciel', 60, async ({ gm, player, name, statisticsNow }) => {
  await player.getByRole('navigation', { name: 'Zakładki postaci' }).getByRole('button', { name: 'Walka' }).click();
  await player.getByText(/Zasoby gatunku.*Tireless/).click();
  await player.getByRole('combobox', { name: 'Zdolność', exact: true }).selectOption('ranger-tireless');
  await player.getByLabel(/Wynik k8/).fill('3');
  await fitsPhone(player);
  await player.getByRole('button', { name: 'Użyj poza walką' }).click();
  await expect.poll(async () => (await statisticsNow()).tempHp).toBe(6);
  await startBattle(gm, { [name]: 20, goblin: 1 });
  await player.goto('/');
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();
  await player.getByText('Zdolności gatunku i inspiracja, Tireless').click();
  await player.getByRole('combobox', { name: 'Zdolność', exact: true }).selectOption('ranger-tireless');
  await player.getByLabel(/Wynik k8/).fill('8');
  await fitsPhone(player);
  await player.getByRole('button', { name: 'Użyj zdolności' }).click();
  await expect.poll(async () => (await statisticsNow()).tempHp).toBe(11);
  await act(gm, {}, 'end');
}, { build: { characterClass: 'Łowca (Ranger)', subclass: 'Hunter', level: 10, weaponMastery: ['longbow', 'shortsword'] }, values: { wis: 16, hp: 60, maxHp: 80, hitDice: 10 } }));
