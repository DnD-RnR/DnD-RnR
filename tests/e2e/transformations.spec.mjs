import { expect, test } from '@playwright/test';
import { act, startBattle } from './helpers.mjs';
import { fitsPhone, withHero } from './hero.mjs';

test.use({ actionTimeout: 8_000 });
// Transformations, summoned spirits and rolls changed by spells, on the phone of a druid.
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
// A druid must prepare the whole list.
const prepared = ['polymorph', 'summon-beast', 'enhance-ability', 'pass-without-trace', 'healing-word', 'goodberry', 'entangle', 'faerie-fire', 'barkskin', 'longstrider', 'jump'];
const druid = { build: { characterClass: 'Druid', subclass: 'Circle of the Moon', level: 7 }, values: { wis: 18, hp: 40, maxHp: 45, hitDice: 7 }, spells: { cantrips: ['guidance', 'druidcraft', 'produce-flame'], prepared }, choices: { order: 'martial', elementalFury: 'strike' } };
const fight = async ({ gm, player, name }) => {
  await startBattle(gm, { [name]: 20, goblin: 1 });
  await gm.goto('/?gmGame=1&battle=1');
  await player.goto('/');
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
};
// Opens the spell form of the action and chooses a spell.
async function choose(page, spell) {
  await page.getByRole('group', { name: 'Rodzaj działania' }).getByRole('button', { name: /^Akcja(?! dodatkowa)/ }).click();
  await page.getByRole('button', { name: 'Rzuć czar', exact: true }).first().click();
  const form = page.locator('form').filter({ has: page.getByRole('combobox', { name: 'Dostępny czar' }) }).filter({ visible: true });
  await form.getByRole('combobox', { name: 'Dostępny czar' }).selectOption(spell);
  return form;
}
async function cast(form) {
  await form.getByLabel(/^Potwierdzam z MG zasięg/).check();
  await form.getByRole('button', { name: 'Rzuć czar', exact: true }).click();
}
const heroNow = async (page, name) => (await (await page.request.get('/api/games/1/battle')).json()).battle.fighters.find(f => f.name === name);

test('Polymorph: druid zmienia się w bestię, walczy jej kartą i wraca do siebie', ({ browser }) => withHero(browser, 'Testowa Druidka', 40, async context => {
  const { gm, player, name } = context;
  await fight(context);
  const form = await choose(player, 'polymorph');
  await expect(form.getByText('Czar automatyczny.')).toBeVisible();
  await form.getByRole('radio', { name }).check();
  const beast = form.getByLabel('Postać bestii');
  // Level 7: the Giant Ape (Challenge Rating 7) is the strongest form.
  await expect(beast.locator('option[value="giant-ape"]')).toHaveText('Giant Ape · SW 7 · 168 PW');
  await expect(beast.locator('option[value="tyrannosaurus-rex"]')).toHaveCount(0);
  await beast.selectOption('giant-ape');
  await expect(form.getByLabel(/^Cel się zgadza/)).toBeChecked();
  await fitsPhone(player); await shot(player, 'polymorph-wybor');
  await cast(form);
  await expect(player.getByText('Polymorph: Giant Ape.')).toBeVisible();
  await expect(button(player, 'Rzuć czar')).toHaveCount(0);
  await expect(player.getByText('168 (Polymorph)').first()).toBeVisible();
  await fitsPhone(player); await shot(player, 'polymorph-karta');
  await button(player, 'Zakończ turę').click();
  await expect(player.getByText('Tura: Goblin Boss')).toBeVisible();
  await act(gm, {}, 'next');
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();

  await player.getByText('Multiattack', { exact: true }).click();
  await button(player, 'Rozpocznij multiatak').click();
  await player.getByRole('combobox', { name: 'Atak potwora' }).filter({ visible: true }).selectOption({ label: 'Fist' });
  await player.getByRole('combobox', { name: 'Cel', exact: true }).filter({ visible: true }).selectOption({ index: 1 });
  await player.getByRole('spinbutton', { name: 'Wynik k20 (bez premii)' }).fill('15');
  await fitsPhone(player); await shot(player, 'polymorph-atak');
  await button(player, 'Użyj wybranej opcji').click();
  await player.getByLabel(/^Kość 1/).waitFor();
  for (const field of await player.getByLabel(/^Kość \d/).all()) await field.fill('1');
  await button(player, 'Zastosuj obrażenia').click();
  await expect(player.getByText('Zasady Multiattack · pozostało 1').first()).toBeVisible();

  await player.getByRole('button', { name: /koncentracj/i }).first().click();
  await expect(player.getByText('Polymorph: Giant Ape.')).toHaveCount(0);
  const back = await heroNow(player, name);
  expect([back.hp, back.tempHp, back.form ?? null]).toEqual([40, 0, null]);
  await act(gm, {}, 'end');
}, druid));

test('Polymorph w Wild Shape: poprzednia forma czeka i wraca po czarze', ({ browser }) => withHero(browser, 'Testowa Druidka', 100, async context => {
  const { gm, player, name } = context;
  await fight(context);
  await act(player, { kind: 'wild-shape', formId: 'wolf', equipment: 'merge' });
  await expect(player.getByText(/Wild Shape \d\/\d/).filter({ visible: true }).first()).toBeVisible();
  const form = await choose(player, 'polymorph');
  await form.getByRole('radio', { name }).check();
  await form.getByLabel('Postać bestii').selectOption('giant-ape');
  await cast(form);
  await expect(player.getByText('Zawieszone, ale ich czas płynie: Wild Shape: Wolf.')).toBeVisible();
  await fitsPhone(player); await shot(player, 'polymorph-zawieszony-wild-shape');
  await player.getByRole('button', { name: /koncentracj/i }).first().click();
  await expect(player.getByText('Polymorph: Giant Ape.')).toHaveCount(0);
  const back = await heroNow(player, name);
  expect([back.wildShape?.formId, back.form ?? null]).toEqual(['wolf', null]);
  await act(gm, {}, 'end');
}, { ...druid, build: { ...druid.build, level: 18 }, values: { ...druid.values, hp: 100, maxHp: 120, hitDice: 18 }, spells: { cantrips: [...druid.spells.cantrips, 'shillelagh'], prepared: [...prepared, 'animal-friendship', 'charm-person', 'create-or-destroy-water', 'detect-magic', 'detect-poison-and-disease', 'fog-cloud', 'purify-food-and-drink', 'heat-metal', 'hold-person'] } }));

test('Summon Beast: duch bestii działa na telefonie właściciela i odchodzi z koncentracją', ({ browser }) => withHero(browser, 'Testowa Druidka', 40, async context => {
  const { gm, player, name } = context;
  await fight(context);
  const form = await choose(player, 'summon-beast');
  await form.getByLabel('Forma').selectOption({ index: 1 });
  await form.getByLabel('Imię (opcjonalnie)').fill('Burza');
  await form.getByLabel('Miejsce na czar / źródło').selectOption('slot:3');
  await fitsPhone(player); await shot(player, 'summon-beast-wybor');
  await cast(form);
  await expect.poll(async () => (await heroNow(player, 'Burza'))?.maxHp).toBe(35);
  await button(player, 'Zakończ turę').click();
  await expect(player.getByText('Tura: Burza')).toBeVisible();
  await fitsPhone(player); await shot(player, 'summon-beast-tura');
  await button(player, 'Zakończ turę').click();
  await expect(player.getByText('Tura: Goblin Boss')).toBeVisible();
  await act(gm, {}, 'next');
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
  await player.getByRole('button', { name: /koncentracj/i }).first().click();
  await expect.poll(async () => Boolean(await heroNow(player, 'Burza'))).toBe(false);
  await act(gm, {}, 'end');
}, druid));

test('Guidance: kość czaru pojawia się tylko przy wybranej umiejętności', ({ browser }) => withHero(browser, 'Testowa Druidka', 40, async context => {
  const { gm, player, name } = context;
  await fight(context);
  const form = await choose(player, 'guidance');
  await form.getByRole('radio', { name }).check();
  await form.getByLabel('Efekt').selectOption({ label: 'Skradanie się' });
  await fitsPhone(player); await shot(player, 'guidance-wybor');
  await cast(form);
  const check = player.locator('details').filter({ hasText: 'Test cechy / rzut obronny' }).locator('form').first();
  const decision = player.getByRole('region', { name: 'Twoja decyzja' });
  const declare = async skill => {
    // The panel closes for the time of a question.
    await player.getByText('Test cechy / rzut obronny').click();
    await check.getByLabel(/^Umiejętność/).selectOption(skill);
    await check.getByRole('button', { name: 'Zadeklaruj rzut' }).click();
    await expect(decision).toBeVisible();
  };
  const answer = async value => {
    await decision.getByRole('spinbutton').first().fill(value);
    await decision.getByRole('button', { name: /^Zatwierdź/ }).click();
  };
  // Another skill is not helped, so nobody asks for the die.
  await declare('perception');
  await expect(decision.getByText(/Guidance/)).toHaveCount(0);
  await answer('10');
  await expect(decision).toHaveCount(0);
  await declare('stealth');
  await expect(decision.getByText(/Guidance/).first()).toBeVisible();
  await fitsPhone(player); await shot(player, 'guidance-test');
  await answer('4');
  await expect(decision.getByText(/Guidance/)).toHaveCount(0);
  await answer('10');
  await expect(decision).toHaveCount(0);
  // Dexterity +3 without the proficiency, 10 on the die and 4 from the spell.
  await expect(player.getByText(/Skradanie.*17/).first()).toBeVisible();
  await act(gm, {}, 'end');
}, druid));
