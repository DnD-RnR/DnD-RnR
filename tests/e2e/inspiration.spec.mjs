import { expect, test } from '@playwright/test';
import { act, send, read, startBattle } from './helpers.mjs';
import { fitsPhone, phone, withAlly, withHero } from './hero.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const surplus = page => page.getByRole('form', { name: /Nadmiarowa inspiracja/ });
const inBattle = async (player, gm, name) => {
  await gm.goto('/?gmGame=1&battle=1');
  await player.goto('/');
  await player.locator('.card').filter({ hasText: name }).getByRole('button', { name: 'Wróć do sesji' }).click();
};

test('nadmiarowa inspiracja od MG: gracz oddaje ją na telefonie, MG rozstrzyga za niego, a w walce czeka na nią tura', ({ browser }) => withHero(browser, 'Testowy Bohater', 10, async ({ gm, player, admin, name }) => {
  await withAlly({ browser, gm, admin }, 'Testowy Kompan', async ({ ally, inspired, spend }) => {
    await gm.setViewportSize(phone);
    const award = button(gm, `Przyznaj heroiczną inspirację: ${name}`);
    await award.click();
    await expect(surplus(player).getByLabel('Kto ją dostaje')).toHaveValue(String(ally.id));
    await expect(surplus(gm)).toBeVisible();
    await expect(award).toHaveCount(0);
    await fitsPhone(player); await fitsPhone(gm);
    await surplus(player).scrollIntoViewIfNeeded();
    await player.screenshot({ path: test.info().outputPath('oddanie.png') });
    await surplus(player).getByRole('button', { name: 'Oddaj inspirację' }).click();
    await expect(player.getByText(`Dostaje ją ${ally.name}.`)).toBeVisible();
    await expect(surplus(gm)).toHaveCount(0);
    expect(await inspired()).toBe(true);

    // The GM decides for a player who is away.
    await spend();
    await award.click();
    await surplus(gm).getByRole('button', { name: 'Zrezygnuj' }).click();
    await expect(surplus(gm)).toHaveCount(0);
    await expect(surplus(player)).toHaveCount(0);
    expect(await inspired()).toBe(false);

    await startBattle(gm, { [name]: 20, [ally.name]: 10, goblin: 1 });
    await inBattle(player, gm, name);
    await award.click();
    await expect(surplus(player)).toBeVisible();
    await button(player, 'Zakończ turę').click();
    await expect(player.getByText(`${name} ma nadmiarową heroiczną inspirację.`, { exact: false })).toBeVisible();
    await fitsPhone(player); await fitsPhone(gm);
    await surplus(player).getByRole('button', { name: 'Oddaj inspirację' }).click();
    await expect(gm.getByText(`Dostaje ją ${ally.name}.`, { exact: false })).toBeVisible();
    await button(player, 'Zakończ turę').click();
    await expect(gm.getByText(`Tura: ${ally.name}`)).toBeVisible();
    await act(gm, {}, 'end');
  });
  // Named, because the first feat on the list is Alert, and a battle then waits for the initiative swap.
}, { build: { species: 'Człowiek (Human)' }, traits: { humanFeat: ['Arcane Undertaker'], crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"] } }));

test('Inspiring Magic po czarze Iluzji: wybór sojusznika na telefonie, raz na długi odpoczynek', ({ browser }) => withHero(browser, 'Testowy Iluzjonista', 10, async ({ gm, player, admin, id }) => {
  await withAlly({ browser, gm, admin }, 'Testowy Widz', async ({ ally, inspired }) => {
    const cast = async () => send(player, `/characters/${id}/spell-resources`, { kind: 'cast-outside-combat', spellId: 'minor-illusion', level: 0, source: 'cantrip', confirmed: true, version: (await read(player, `/characters/${id}/spell-resources`)).spellcasting.resourceVersion });
    const form = player.getByRole('form', { name: 'Inspiring Magic' });
    await expect(form).toHaveCount(0);
    await cast();
    await expect(form.getByLabel('Sojusznik')).toHaveValue(String(ally.id));
    await expect(form.getByRole('button', { name: 'Daj inspirację' })).toBeDisabled();
    await form.getByRole('checkbox').check();
    await fitsPhone(player);
    await form.getByRole('button', { name: 'Daj inspirację' }).click();
    await expect(player.getByText(`${ally.name} zyskuje heroiczną inspirację.`, { exact: false })).toBeVisible();
    expect(await inspired()).toBe(true);
    await cast();
    await expect(form).toHaveCount(0);
  });
}, { build: { species: 'Człowiek (Human)' }, traits: { humanFeat: ['Arcane Artist'], 'origin:Arcane Artist:ability': ['int'] } }));

test('pierwsza pomoc na telefonie stabilizuje umierającego, a Understanding of Death daje inspirację', ({ browser }) => withHero(browser, 'Testowy Grabarz', 10, async ({ gm, player, admin, name }) => {
  await withAlly({ browser, gm, admin }, 'Testowy Umierający', async ({ ally, inspired }) => {
    await startBattle(gm, { [name]: 20, [ally.name]: 10, goblin: 1 });
    await inBattle(player, gm, name);
    await player.getByText('Pierwsza pomoc', { exact: true }).click();
    await expect(player.getByRole('combobox', { name: 'Cel', exact: true })).toContainText(`${ally.name} (0 PW)`);
    // 6 + 1 for Wisdom + 3 on the d4 of Knowledge from the Dead.
    await player.getByLabel('k20 bez premii').fill('6');
    await player.getByLabel(/Knowledge from the Dead/).fill('3');
    await fitsPhone(player);
    await button(player, 'Udziel pierwszej pomocy').click();
    await expect(gm.getByText(`${ally.name}: stan stabilny.`)).toBeVisible();
    await surplus(player).getByRole('button', { name: 'Oddaj inspirację' }).click();
    await expect(gm.getByText(`Dostaje ją ${ally.name}.`, { exact: false })).toBeVisible();
    expect(await inspired()).toBe(true);
    await act(gm, {}, 'end');
  }, { hp: 0 });
}, { build: { species: 'Człowiek (Human)' }, traits: { humanFeat: ['Arcane Undertaker'] } }));
