import { expect, test } from '@playwright/test';
import { characterTraits } from '../../shared/character-traits.mjs';
import { endSession, freshSession, login, openPages, read, send } from './helpers.mjs';

export const phone = { width: 390, height: 844 };
export const fitsPhone = page => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone.width);
export async function giveItem(gm, characterId, name) {
  const { items } = await read(gm, '/games/1/equipment');
  const item = items.find(entry => typeof name === 'string' ? entry.name === name : name.test(entry.name));
  await send(gm, '/games/1/equipment/batch', { characterIds: [characterId], items: [{ itemId: item.id, quantity: 1 }], gold: 0 });
}
export const giveWeapons = (gm, characterId, weapons) =>
  send(gm, '/games/1/equipment/batch', { characterIds: [characterId], items: weapons.map(weaponId => ({ weaponId, quantity: 1 })), gold: 0 });
export async function startRest(gm, kind) {
  if (kind === 'długi') await gm.getByLabel(/minęło co najmniej 16 godzin/).check();
  await gm.getByRole('button', { name: `Rozpocznij ${kind} odpoczynek` }).click();
  await expect(gm.getByRole('heading', { name: `Trwa ${kind} odpoczynek` })).toBeVisible();
}
export async function shortRest(gm) {
  await startRest(gm, 'krótki');
  await gm.getByRole('button', { name: 'Zakończ krótki odpoczynek' }).click();
  await expect(gm.getByText(/Zapisano krótki odpoczynek/)).toBeVisible();
}
export async function longRest(gm, name) {
  await startRest(gm, 'długi');
  if (name) await gm.getByRole('spinbutton', { name: new RegExp(`Racje.*${name}`) }).fill('1');
  await gm.getByRole('button', { name: 'Zakończ długi odpoczynek' }).click();
  await expect(gm.getByText(/Zapisano długi odpoczynek/)).toBeVisible();
}

// A complete level 1 character of player 2, in the current session of game 1. Deleted at the end.
export async function withHero(browser, name, hp, play, { build = {}, values = {}, traits = { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] }, spells = null, choices = null } = {}) {
  // Several battles or rests in one scenario; a slow CI runner needs more than 30 seconds.
  test.setTimeout(60_000);
  const [gm, player, admin] = await openPages(browser, 3);
  await player.setViewportSize(phone);
  await Promise.all([login(gm, 'test-gm'), login(player, 'test-gracz2'), login(admin, 'test-admin')]);
  await endSession(gm);
  const hero = { name, characterClass: 'Łotrzyk (Rogue)', level: 1, species: 'Ork (Orc)', background: 'Rzemieślnik (Artisan)', subclass: '', ...build };
  // Only the administrator creates a character above level 1.
  if (hero.level === 1) await send(player, '/characters', hero);
  else await send(admin, '/admin/characters', { ...hero, userId: (await read(player, '/me')).user.id });
  const { id } = (await read(admin, '/admin/characters')).characters.find(entry => entry.name === name);
  try {
    const { statistics, revision } = await read(player, `/characters/${id}/statistics`);
    Object.assign(statistics.values, { str: 10, dex: 16, con: 14, int: 12, wis: 12, cha: 10, hp, maxHp: 10, tempHp: 0, speed: 30, hitDice: 1, ...values });
    statistics.traits = structuredClone(traits);
    if (spells) statistics.spells.selections = { ...statistics.spells.selections, ...spells };
    if (choices) statistics.spells.choices = { ...statistics.spells.choices, ...choices };
    // A choice can remove an option from another group, so fill them one at a time.
    for (let group; (group = characterTraits({ ...hero, class: hero.characterClass }, statistics).groups.find(entry => (statistics.traits[entry.id]?.length ?? 0) < entry.limit));) {
      const used = Object.values(statistics.traits).flat(), own = statistics.traits[group.id] ?? [];
      // Expertise picks from the skills chosen before.
      const free = group.options.find(option => !used.includes(option.id)) ?? group.options.find(option => !own.includes(option.id));
      statistics.traits[group.id] = [...own, free.id];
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
    await play({ gm, player, admin, id, name, statisticsNow });
  } finally {
    await endSession(gm);
    await send(admin, `/admin/characters/${id}/delete`, {});
  }
}

// A second character in the same session, an Orc without inspiration, of player 2 unless told otherwise.
export async function withAlly({ browser, gm, admin }, name, play, { hp = 9, spells = null, username = 'test-gracz2' } = {}) {
  const [friend] = await openPages(browser, 1);
  await login(friend, username);
  const ally = { name, characterClass: 'Bard', level: 1, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)', subclass: '' };
  ally.id = (await send(friend, '/characters', ally)).id;
  try {
    const { statistics, revision } = await read(friend, `/characters/${ally.id}/statistics`);
    Object.assign(statistics.values, { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 14, hp, maxHp: 9, tempHp: 0, speed: 30, hitDice: 1 });
    if (spells) statistics.spells.selections = { ...statistics.spells.selections, ...spells };
    await send(friend, `/characters/${ally.id}/statistics`, { ...statistics, expectedRevision: revision });
    await send(gm, '/games/1/invitations', { characterId: ally.id });
    await send(friend, `/invitations/${(await read(friend, '/invitations')).invitations[0].id}/accept`, {});
    await send(friend, `/characters/${ally.id}/session/join`, { sessionId: (await read(gm, '/games/1')).activeSession.id });
    const resources = async () => (await read(friend, `/characters/${ally.id}/spell-resources`)).spellcasting;
    const inspired = async () => (await resources()).species.heroicInspirationAvailable;
    const spend = async () => send(friend, `/characters/${ally.id}/spell-resources`, { kind: 'species-outside', ability: 'species-inspiration', version: (await resources()).resourceVersion, roll: 5, sides: 6 });
    await play({ ally, friend, inspired, spend });
  } finally {
    // A failed scenario may leave a battle running.
    await endSession(gm);
    await send(admin, `/admin/characters/${ally.id}/delete`, {});
  }
}
