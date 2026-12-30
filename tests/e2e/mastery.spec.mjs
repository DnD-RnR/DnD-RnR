import { expect, test } from '@playwright/test';
import { act, read, send } from './helpers.mjs';
import { fitsPhone, giveWeapons, withHero } from './hero.mjs';

const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });

// A new battle of the hero, holding the given weapons, against two goblin bosses.
async function duel({ gm, player, id, name }, main, offHand) {
  const { battle: previous } = await read(gm, '/games/1/battle');
  if (previous?.active) await act(gm, {}, 'end');
  const { items } = await read(player, `/characters/${id}/inventory`);
  for (const item of items.filter(entry => entry.equipped)) await send(player, `/characters/${id}/inventory/${item.id}/unequip`, {});
  for (const [weapon, slot] of [[main, 'main-hand'], [offHand, 'off-hand']].filter(([weapon]) => weapon))
    await send(player, `/characters/${id}/inventory/${items.find(entry => entry.weapon?.id === weapon).id}/equip`, { slot, grip: ['glaive', 'greataxe'].includes(weapon) ? 'two' : 'one' });
  const { activeSession, members } = await read(gm, '/games/1');
  const { battle: last } = await read(gm, '/games/1/battle');
  const boss = { enemyId: 'srd521-goblin-boss', enemySource: 'srd' };
  const { battle } = await send(gm, '/games/1/battle/start', { sessionId: activeSession.id, version: last?.version ?? 0, fighters: [
    { memberId: members.find(member => member.name === name).id, initiative: 20 }, { ...boss, initiative: 10 }, { ...boss, initiative: 5 } ] });
  await gm.goto('/?gmGame=1&battle=1');
  await player.goto('/');
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
  return battle.fighters.map(fighter => fighter.id);
}
async function attack(player, targetId, roll, roll2) {
  await player.getByRole('button', { name: /^Akcja(?! dodatkowa)/ }).click();
  await player.getByRole('combobox', { name: 'Cel', exact: true }).selectOption(targetId);
  await player.getByLabel('Wynik k20 (bez premii)').fill(String(roll));
  if (roll2) await player.getByLabel(/^Drugi/).fill(String(roll2));
  await button(player, 'Użyj wybranej opcji').click();
}
const hit = async (player, die = 1) => {
  await player.getByLabel(/^Kość 1 /).fill(String(die));
  await button(player, 'Zastosuj obrażenia').click();
  await expect(button(player, 'Zastosuj obrażenia')).toHaveCount(0);
};
const nextTurn = async (gm, player, name) => {
  await button(player, 'Zakończ turę').click();
  for (let i = 0; i < 2; i++) { await expect(gm.getByText(`Tura: Goblin Boss`)).toBeVisible(); await act(gm, {}, 'next'); }
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
};
const hero = weaponMastery => ({ build: { characterClass: 'Wojownik (Fighter)', weaponMastery }, values: { str: 16, hp: 12, maxHp: 12 } });

test('Graze, Push i Topple: gracz stosuje je na telefonie, a MG widzi skutki', ({ browser }) => withHero(browser, 'Testowy Mistrz', 12, async context => {
  const { gm, player, id } = context;
  await giveWeapons(gm, id, ['glaive', 'warhammer', 'quarterstaff']);

  let [, goblin] = await duel(context, 'glaive');
  await attack(player, goblin, 2);
  await expect(player.getByRole('heading', { name: 'Graze' })).toBeVisible();
  await fitsPhone(player);
  await shot(player, 'graze');
  await button(player, 'Zadaj obrażenia Graze').click();
  await expect(player.getByRole('heading', { name: 'Graze' })).toHaveCount(0);
  await expect(gm.getByText('18 / 21')).toBeVisible();

  [, goblin] = await duel(context, 'warhammer');
  await attack(player, goblin, 18);
  await player.getByLabel(/Odepchnij cel/).check();
  await player.getByLabel(/rozmiar Large lub mniejszy/).check();
  await fitsPhone(player);
  await shot(player, 'push');
  await hit(player);
  await expect(gm.getByText(/Push 10 stóp/)).toBeVisible();

  [, goblin] = await duel(context, 'quarterstaff');
  await attack(player, goblin, 18);
  await expect(player.getByLabel(/Topple/)).toBeChecked();
  await shot(player, 'topple');
  await hit(player);
  await expect(player.getByText(/oczekiwanie na rzuty obronne/)).toBeVisible();
  await gm.getByLabel(/k20/).first().fill('1');
  await shot(gm, 'topple-mg');
  await button(gm, 'Zatwierdź rzuty').click();
  await button(player, 'Zatwierdź rzuty').click();
  await expect(gm.getByText(/Topple — Prone/)).toBeVisible();
  await expect(player.getByText('Prone — Powalony')).toBeVisible();
  await fitsPhone(player);
}, hero(['glaive', 'warhammer', 'quarterstaff'])));

test('Cleave, Sap i Slow w walce: drugi cel, utrudnienie i szybkość do następnej tury', ({ browser }) => withHero(browser, 'Testowy Rębacz', 12, async context => {
  const { gm, player, id, name } = context;
  await giveWeapons(gm, id, ['greataxe', 'longsword', 'club']);

  let [, goblin, second] = await duel(context, 'greataxe');
  await attack(player, goblin, 18);
  await hit(player);
  const cleave = player.locator('details').filter({ has: player.getByText('Cleave · atak na drugi cel') }).last();
  await cleave.locator('summary').first().click();
  await cleave.getByRole('combobox', { name: 'Cel', exact: true }).selectOption(second);
  await cleave.getByLabel('Wynik k20 (bez premii)').fill('18');
  await cleave.getByLabel(/Drugi cel jest w zasięgu/).check();
  await fitsPhone(player);
  await shot(player, 'cleave');
  await button(cleave, 'Użyj wybranej opcji').click();
  await hit(player);
  const { battle } = await read(gm, '/games/1/battle');
  // 1 on each die: with the Strength modifier, then without it.
  expect(battle.fighters.slice(1).map(fighter => fighter.damageTaken)).toEqual([4, 1]);

  for (const [weapon, text] of [['longsword', 'Sap: utrudnienie następnego ataku.'], ['club', 'Slow: szybkość mniejsza o 10 stóp.']]) {
    [, goblin] = await duel(context, weapon);
    await attack(player, goblin, 18);
    await hit(player);
    for (const page of [player, gm]) await expect(page.getByText(text)).toBeVisible();
    await shot(gm, weapon);
    await nextTurn(gm, player, name);
    for (const page of [player, gm]) await expect(page.getByText(text)).toHaveCount(0);
  }
}, hero(['greataxe', 'longsword', 'club'])));

test('Vex i Nick w walce: druga kość przy następnym ataku i dodatkowy atak bez akcji bonusowej', ({ browser }) => withHero(browser, 'Testowy Szermierz', 12, async context => {
  const { gm, player, id, name } = context;
  await giveWeapons(gm, id, ['handaxe', 'dagger', 'shortsword']);

  const [, goblin] = await duel(context, 'handaxe');
  await attack(player, goblin, 18);
  await hit(player);
  await expect(player.getByText(/Vex: ułatwienie następnego ataku/)).toBeVisible();
  await nextTurn(gm, player, name);
  await attack(player, goblin, 2, 18);
  await hit(player);

  const [, target] = await duel(context, 'shortsword', 'dagger');
  await attack(player, target, 2);
  await expect(player.getByText(/Nick/).first()).toBeVisible();
  await fitsPhone(player);
  await shot(player, 'nick');
  const { battle } = await read(player, '/games/1/battle');
  const dagger = battle.fighters[0].attacks.find(entry => entry.nick);
  const extra = await act(player, { kind: 'attack', slot: 'action', attackId: dagger.id, useNick: true, targetId: target, roll: 2 });
  expect([extra.battle.fighters[0].bonus, extra.battle.log.some(entry => /chybia|pudł/i.test(entry))]).toEqual(['', true]);
}, hero(['handaxe', 'dagger', 'shortsword'])));

test('Champion trafia krytycznie przy 19, broni się Unikiem i przerzuca kość inspiracją na telefonie', ({ browser }) => withHero(browser, 'Testowy Czempion', 28, async context => {
  const { gm, player, id } = context;
  await giveWeapons(gm, id, ['longsword']);
  let [hero, goblin] = await duel(context, 'longsword');
  await attack(player, goblin, 19);
  await expect(player.getByText(/krytyczn/i).first()).toBeVisible();
  await fitsPhone(player);

  [hero, goblin] = await duel(context, 'longsword');
  await player.getByText('Zdolności gatunku').click();
  await player.getByRole('combobox', { name: 'Zdolność', exact: true }).selectOption('species-inspiration');
  await player.getByRole('combobox', { name: 'Przerzucana kość' }).selectOption('8');
  await player.getByLabel('Nowy wynik k8').fill('7');
  await fitsPhone(player);
  await shot(player, 'inspiracja');
  await button(player, 'Użyj zdolności').click();
  await expect(gm.getByText(/Heroiczna inspiracja, nowy wynik k8: 7/)).toBeVisible();

  await button(gm, 'Przyznaj heroiczną inspirację: Testowy Czempion').click();
  await expect(button(gm, 'Cofnij heroiczną inspirację: Testowy Czempion')).toBeVisible();
  await expect(player.getByText(/MG przyznaje heroiczną inspirację/)).toBeVisible();

  await player.getByRole('button', { name: /^Akcja(?! dodatkowa)/ }).click();
  await button(player, 'Unik').click();
  await button(player, 'Użyj wybranej opcji').click();
  await expect(player.getByText(/Unik: ataki widzianych przeciwników/)).toBeVisible();
  await fitsPhone(player);
  await button(player, 'Zakończ turę').click();
  await expect(gm.getByText('Tura: Goblin Boss')).toBeVisible();
  await gm.getByRole('button', { name: /^Akcja(?! dodatkowa)/ }).click();
  await gm.getByRole('combobox', { name: 'Cel', exact: true }).selectOption(hero);
  await expect(gm.getByLabel(/^Drugi/)).toBeVisible();
}, { build: { characterClass: 'Wojownik (Fighter)', subclass: 'Champion', level: 3, species: 'Człowiek (Human)', weaponMastery: ['longsword', 'glaive', 'warhammer'] }, values: { str: 16, hp: 28, maxHp: 28, hitDice: 3 } }));
