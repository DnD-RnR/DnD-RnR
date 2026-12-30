import { expect, test } from '@playwright/test';
import { characterTraits } from '../../shared/character-traits.mjs';
import { endSession, freshSession, login, openPages, read, send } from './helpers.mjs';

const phone = { width: 390, height: 844 };
const fitsPhone = page => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone.width);
async function giveItem(gm, characterId, name) {
  const { items } = await read(gm, '/games/1/equipment');
  const item = items.find(entry => typeof name === 'string' ? entry.name === name : name.test(entry.name));
  await send(gm, '/games/1/equipment/batch', { characterIds: [characterId], items: [{ itemId: item.id, quantity: 1 }], gold: 0 });
}
async function longRest(gm, name) {
  await gm.getByRole('spinbutton', { name: new RegExp(`Racje.*${name}`) }).fill('1');
  await gm.getByRole('button', { name: 'Zatwierdź długi odpoczynek' }).click();
  await expect(gm.getByText(/Zapisano długi odpoczynek/)).toBeVisible();
}

// A complete level 1 character of player 2, in the current session of game 1. Deleted at the end.
async function withHero(browser, name, hp, play) {
  const [gm, player, admin] = await openPages(browser, 3);
  await player.setViewportSize(phone);
  await Promise.all([login(gm, 'test-gm'), login(player, 'test-gracz2'), login(admin, 'test-admin')]);
  await endSession(gm);
  const hero = { name, characterClass: 'Łotrzyk (Rogue)', level: 1, species: 'Ork (Orc)', background: 'Rzemieślnik (Artisan)', subclass: '' };
  const { id } = await send(player, '/characters', hero);
  try {
    const { statistics, revision } = await read(player, `/characters/${id}/statistics`);
    Object.assign(statistics.values, { str: 10, dex: 16, con: 14, int: 12, wis: 12, cha: 10, hp, maxHp: 10, tempHp: 0, speed: 30, hitDice: 1 });
    statistics.traits = { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] };
    // A choice can remove an option from another group, so fill them one at a time.
    for (let group; (group = characterTraits({ ...hero, class: hero.characterClass }, statistics).groups.find(entry => (statistics.traits[entry.id]?.length ?? 0) < entry.limit));) {
      const used = Object.values(statistics.traits).flat();
      statistics.traits[group.id] = [...statistics.traits[group.id] ?? [], group.options.find(option => !used.includes(option.id)).id];
    }
    await send(player, `/characters/${id}/statistics`, { ...statistics, expectedRevision: revision });
    await send(gm, '/games/1/invitations', { characterId: id });
    const { invitations } = await read(player, '/invitations');
    await send(player, `/invitations/${invitations[0].id}/accept`, {});
    await freshSession(gm);
    const { activeSession } = await read(gm, '/games/1');
    await send(player, `/characters/${id}/session/join`, { sessionId: activeSession.id });
    await giveItem(gm, id, 'Narzędzia kowalskie');
    await giveItem(gm, id, /^Racje/);
    await player.goto('/');
    await player.locator('.card').filter({ hasText: name }).getByRole('button', { name: 'Podgląd' }).click();
    await expect(player.getByRole('heading', { name })).toBeVisible();
    gm.on('dialog', dialog => dialog.accept());
    await gm.goto('/?gmGame=1');
    await gm.getByText('Odpoczynek i upływ czasu').click();
    const statisticsNow = async () => (await read(player, `/characters/${id}/statistics`)).statistics.values;
    await play({ gm, player, id, name, statisticsNow });
  } finally {
    await endSession(gm);
    await send(admin, `/admin/characters/${id}/delete`, {});
  }
}

test('gracz na telefonie wydaje Kość Wytrzymałości po krótkim odpoczynku, a długi odnawia PW i kości', ({ browser }) => withHero(browser, 'Testowy Ranny', 1, async ({ gm, player, name, statisticsNow }) => {
  const panel = player.getByRole('region', { name: 'Krótki odpoczynek' });
  await expect(panel).toHaveCount(0);
  await gm.getByRole('button', { name: 'Zatwierdź krótki odpoczynek' }).click();
  await expect(gm.getByText(/Zapisano krótki odpoczynek/)).toBeVisible();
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
