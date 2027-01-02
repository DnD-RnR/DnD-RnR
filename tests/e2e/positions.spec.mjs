import { expect, test } from '@playwright/test';
import { act, startBattle } from './helpers.mjs';
import { fitsPhone, withHero } from './hero.mjs';

test.use({ actionTimeout: 8_000 });
// Areas that depend on who stands where, and a flight that ends in the air: what the
// GM sees on the computer and the player on the phone.
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('region', { name: 'Zdolności postaci' });
const open = async (page, name) => { const item = panel(page).getByRole('listitem').filter({ hasText: name }); await item.locator('summary').click(); return item; };
const fight = async ({ gm, player, name }) => {
  await startBattle(gm, { [name]: 20, goblin: 1 });
  await gm.goto('/?gmGame=1&battle=1');
  await player.goto('/');
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
};
const battleNow = async page => (await (await page.request.get('/api/games/1/battle')).json()).battle;
const fighterNow = async (page, name) => (await battleNow(page)).fighters.find(f => f.name === name);
// A click from a view older than the battle is refused (409), so wait until the screen has caught up.
const caughtUp = page => expect.poll(async () => await page.locator('.battle-log').getAttribute('start') === String((await battleNow(page)).log.length), { timeout: 15_000 }).toBe(true);
async function reportMove(gm, name) {
  await caughtUp(gm);
  const report = gm.locator('.event-reports');
  if (!await report.getByLabel('Co się dzieje').isVisible()) await gm.getByText('Zgłoś zdarzenie (MG)').click();
  await report.getByLabel('Co się dzieje').selectOption('moved');
  await report.getByRole('group', { name: 'Kto zmienił miejsce' }).getByLabel(name).check();
  await report.getByRole('button', { name: 'Zapisz zmianę miejsca' }).click();
}

test('Wilk i Lew: MG wskazuje wrogów raz i ponownie dopiero po ruchu', ({ browser }) => withHero(browser, 'Testowa Wilczyca', 100, async context => {
  const { gm, player, name } = context;
  await fight(context);
  await act(player, { kind: 'rage', feet: 0, animal: 'wolf', power: 'lion' });
  await caughtUp(gm);
  for (const [title, list] of [['Wilk: kto stoi do 5 stóp', 'wolfTargets'], ['Lew: kto stoi do 5 stóp', 'lionTargets']]) {
    const near = await open(gm, title);
    await near.getByLabel('Goblin Boss').check();
    await near.getByRole('button', { name: 'Zapisz' }).click();
    await expect.poll(async () => (await fighterNow(gm, name)).rage[list]?.length).toBe(1);
  }
  const notice = gm.getByText('Po zmianie miejsca potwierdź, czy stoi do 5 stóp: Goblin Boss.');
  await expect(notice).toHaveCount(0);
  await expect(panel(player).getByText(/kto stoi do 5 stóp/)).toHaveCount(0);
  await reportMove(gm, 'Goblin Boss');
  await expect(notice).toHaveCount(2);
  expect((await fighterNow(gm, name)).rage).toMatchObject({ wolfTargets: [], lionTargets: [] });
  await shot(gm, 'wilk-po-ruchu'); await fitsPhone(player);
  await act(gm, {}, 'end');
}, { build: { characterClass: 'Barbarzyńca (Barbarian)', subclass: 'Path of the Wild Heart', level: 14 }, values: { str: 18, con: 16, hp: 100, maxHp: 140, hitDice: 14 } }));

const druid = { values: { wis: 18, hp: 90, maxHp: 100 }, spells: { cantrips: ['guidance', 'druidcraft', 'produce-flame', 'shillelagh'] }, choices: { order: 'martial', elementalFury: 'strike' } };
const prepared = ['enhance-ability', 'pass-without-trace', 'healing-word', 'goodberry', 'entangle', 'faerie-fire', 'barkskin', 'longstrider', 'jump', 'animal-friendship', 'charm-person', 'create-or-destroy-water', 'detect-magic', 'detect-poison-and-disease', 'fog-cloud', 'purify-food-and-drink', 'thunderwave'];

test('Nature’s Sanctuary stoi w miejscu, a po przesunięciu MG potwierdza, kto jest w środku', ({ browser }) => withHero(browser, 'Testowa Strażniczka', 90, async context => {
  const { gm, player, name } = context;
  await fight(context);
  const create = await open(player, 'Nature’s Sanctuary');
  await create.getByRole('button', { name: 'Stwórz sanktuarium' }).click();
  const inside = async () => Boolean((await fighterNow(gm, name)).natureSanctuaryCover);
  await expect.poll(inside).toBe(true);
  const notice = gm.getByText(`Po zmianie miejsca potwierdź, czy stoi w sanktuarium: ${name}.`);
  await expect(notice).toHaveCount(0);
  await reportMove(gm, name);
  await expect(notice).toBeVisible();
  expect(await inside()).toBe(false);
  await shot(gm, 'sanktuarium-po-ruchu');

  const move = await open(player, 'Nature’s Sanctuary: przesunięcie');
  await move.getByLabel(name).check();
  await fitsPhone(player); await shot(player, 'sanktuarium-przesuniecie');
  await caughtUp(player);
  await move.getByRole('button', { name: 'Przesuń' }).click();
  await expect(gm.getByText(`W przesuniętym sanktuarium stoją: ${name}.`).first()).toBeVisible();
  await shot(gm, 'sanktuarium-pytanie-mg');
  await button(gm, 'Tak').click();
  await expect.poll(inside).toBe(true);
  await expect(notice).toHaveCount(0);
  await act(gm, {}, 'end');
}, { ...druid, build: { characterClass: 'Druid', subclass: 'Circle of the Land', level: 14 }, values: { ...druid.values, hitDice: 14 }, spells: { ...druid.spells, prepared: [...prepared.filter(id => id !== 'fog-cloud'), 'heat-metal'] }, choices: { ...druid.choices, land: 'polar' } }));

test('Koniec latającego Wild Shape w powietrzu: MG dostaje powiadomienie i rozlicza lądowanie', ({ browser }) => withHero(browser, 'Testowa Orlica', 60, async context => {
  const { gm, player, name } = context;
  await fight(context);
  await act(player, { kind: 'wild-shape', formId: 'eagle', equipment: 'merge' });
  const { id } = await fighterNow(gm, name);
  await act(gm, { kind: 'flight-state', actorId: id, aloft: true });
  const alert = page => page.getByRole('alert').filter({ hasText: 'Koniec lotu w powietrzu' });
  await expect(alert(gm)).toHaveCount(0);
  // The form has taken the Bonus Action of this turn.
  for (let turn = 0; turn < 2; turn++) await act(gm, {}, 'next');
  await act(player, { kind: 'wild-shape-end' });
  await expect(alert(gm).first()).toBeVisible();
  await expect(alert(player).first()).toBeVisible();
  await fitsPhone(player); await shot(player, 'koniec-lotu'); await shot(gm, 'koniec-lotu-mg');
  await act(gm, { kind: 'flight-state', actorId: id, aloft: false });
  await expect(alert(gm)).toHaveCount(0);
  await act(gm, {}, 'end');
}, { ...druid, build: { characterClass: 'Druid', subclass: 'Circle of the Moon', level: 9 }, values: { ...druid.values, hp: 60, hitDice: 9 }, traits: { crafter: ["Smith's Tools", "Weaver's Tools", "Mason's Tools"], druidForms: ['eagle', 'wolf', 'rat', 'spider', 'cat', 'deer', 'riding-horse', 'giant-bat'] }, spells: { cantrips: druid.spells.cantrips.slice(0, 3), prepared: prepared.slice(0, 14) } }));
