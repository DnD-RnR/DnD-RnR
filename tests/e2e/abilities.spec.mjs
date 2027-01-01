import { expect, test } from '@playwright/test';
import { act, startBattle } from './helpers.mjs';
import { fitsPhone, giveWeapons, withAlly, withHero } from './hero.mjs';

test.use({ actionTimeout: 8_000 });
// The common panel of abilities, on the phone of a player and on the computer of the GM.
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('region', { name: 'Zdolności postaci' });
const open = async (page, name) => { const item = panel(page).getByRole('listitem').filter({ hasText: name }); await item.locator('summary').click(); return item; };
const fight = async ({ gm, player, name }, others = {}) => {
  await startBattle(gm, { [name]: 20, ...others, goblin: 1 });
  await gm.goto('/?gmGame=1&battle=1');
  await player.goto('/');
  await player.getByRole('button', { name: 'Wróć do sesji' }).click();
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
};

test('Paladyn leczy z panelu, a aura działa bez pytań, dopóki nikt nie zmieni miejsca', ({ browser }) => withHero(browser, 'Testowa Paladynka', 20, async context => {
  const { gm, player, name } = context;
  await withAlly({ browser, ...context }, 'Testowy Ranny', async () => {
    await fight(context, { 'Testowy Ranny': 10 });
    const heal = await open(player, 'Lay on Hands: leczenie');
    await expect(heal).toContainText('akcja dodatkowa');
    await expect(heal).toContainText('30/30 PW');
    await heal.getByLabel('Kogo leczysz').selectOption({ label: 'Testowy Ranny' });
    await heal.getByLabel('PW z puli').fill('4');
    await fitsPhone(player); await shot(player, 'lay-on-hands');
    await heal.getByRole('button', { name: 'Ulecz' }).click();
    await expect(player.getByText('9 / 9')).toBeVisible();
    await expect(panel(player).getByText('Lay on Hands: leczenie')).toHaveCount(0);

    const aura = await open(gm, 'Aura paladyna');
    await aura.getByLabel('Testowy Ranny').check();
    await shot(gm, 'aura-mg');
    await aura.getByRole('button', { name: 'Zapisz' }).click();
    await expect(player.getByText(`Aura of Protection (${name}): +3 do rzutów obronnych`).first()).toBeVisible();
    await expect(player.getByText(`Aura of Protection (${name}): +3 do rzutów obronnych`)).toHaveCount(2);

    // Somebody in the aura is pushed away: the bonus waits until the GM says where they stand now.
    await gm.getByText('Zgłoś zdarzenie (MG)').click();
    const report = gm.locator('.event-reports');
    await report.getByLabel('Co się dzieje').selectOption('moved');
    await report.getByRole('group', { name: 'Kto zmienił miejsce' }).getByLabel('Testowy Ranny').check();
    await report.getByRole('button', { name: 'Zapisz zmianę miejsca' }).click();
    await expect(gm.getByText('Po zmianie miejsca potwierdź, czy stoi w aurze: Testowy Ranny.')).toBeVisible();
    await expect(player.getByText(`Aura of Protection (${name}): +3 do rzutów obronnych`)).toHaveCount(1);
    await shot(gm, 'aura-po-ruchu');
    await aura.getByLabel('Testowy Ranny').check();
    await aura.getByRole('button', { name: 'Zapisz' }).click();
    await expect(player.getByText(`Aura of Protection (${name}): +3 do rzutów obronnych`)).toHaveCount(2);
    await act(gm, {}, 'end');
  }, { hp: 5, username: 'test-gracz1' });
}, { build: { characterClass: 'Paladyn (Paladin)', subclass: 'Oath of Glory', level: 6 }, values: { str: 16, cha: 16, hp: 40, maxHp: 44, hitDice: 6 }, spells: { prepared: ['bless', 'command', 'cure-wounds', 'detect-magic', 'divine-favor', 'searing-smite'] } }));

test('Kleryk rozdziela Preserve Life na telefonie i nie może przekroczyć puli', ({ browser }) => withHero(browser, 'Testowa Kapłanka', 5, async context => {
  const { player, gm, statisticsNow } = context;
  await fight(context);
  const life = await open(player, 'Preserve Life');
  const amount = life.getByRole('spinbutton');
  await amount.fill('40');
  await expect(life.getByText('O 25 za dużo.')).toBeVisible();
  await expect(life.getByRole('button', { name: 'Rozdziel PW' })).toBeDisabled();
  await amount.fill('9');
  await expect(life.getByText('Zostało do rozdzielenia: 6 z 15.')).toBeVisible();
  await fitsPhone(player); await shot(player, 'preserve-life');
  await life.getByRole('button', { name: 'Rozdziel PW' }).click();
  await expect.poll(async () => (await statisticsNow()).hp).toBe(14);
  await act(gm, {}, 'end');
}, { build: { characterClass: 'Kleryk (Cleric)', subclass: 'Life Domain', level: 3 }, values: { wis: 16, hp: 5, maxHp: 30, hitDice: 3 } }));

test('Mnich: seria ciosów z panelu otwiera atak, a Stunning Strike jest przy obrażeniach', ({ browser }) => withHero(browser, 'Testowa Mniszka', 30, async context => {
  const { gm, player } = context;
  await giveWeapons(gm, context.id, ['club']);
  await fight(context);
  const flurry = await open(player, 'Grad ciosów');
  await expect(flurry).toContainText('Punkty skupienia: 5/5');
  await flurry.getByRole('button', { name: 'Zadaj grad ciosów' }).click();
  await expect(player.getByText('Pozostałe ciosy: 2')).toBeVisible();
  await player.getByRole('combobox', { name: 'Cel', exact: true }).selectOption({ index: 1 });
  await player.getByRole('spinbutton', { name: 'Wynik k20 (bez premii)' }).fill('19');
  await button(player, 'Użyj wybranej opcji').click();
  await player.getByLabel('Użyj: Stunning Strike').check();
  await player.getByLabel(/^Kość 1 /).fill('1');
  await fitsPhone(player); await shot(player, 'stunning-strike');
  await button(player, 'Zastosuj obrażenia').click();
  await expect(player.getByText('Walka czeka na decyzję.')).toBeVisible();
  await gm.getByLabel(/^Wynik k20|^k20/).first().fill('1');
  await shot(gm, 'stunning-strike-rzut');
  await gm.getByRole('button', { name: /^Rozstrzygnij|^Zatwierdź/ }).first().click();
  await expect(player.getByText(/Stunning Strike — Stunned do początku następnej tury/)).toBeVisible();
  await act(gm, {}, 'end');
}, { build: { characterClass: 'Mnich (Monk)', subclass: 'Warrior of Mercy', level: 5 }, values: { dex: 16, wis: 14, hp: 30, maxHp: 30, hitDice: 5 } }));

test('Łotrzyk chowa się akcją dodatkową za zgodą MG, a MG może zakończyć ukrycie', ({ browser }) => withHero(browser, 'Testowy Cień', 12, async context => {
  const { gm, player } = context;
  await fight(context);
  const hide = await open(player, 'Cunning Action: Ukrycie');
  await hide.getByRole('button', { name: 'Ukryj się' }).click();
  // Only the GM knows whether there is a place to hide. A refusal costs nothing.
  await expect(gm.getByText(/miejsce jest mocno przesłonięte/)).toBeVisible();
  await expect(player.getByText(/Skradanie się, ST 15/)).toHaveCount(0);
  await fitsPhone(player); await shot(player, 'ukrycie-czeka-na-mg'); await shot(gm, 'ukrycie-pytanie-mg');
  await button(gm, 'Nie').click();
  await expect(player.getByText(/w tym miejscu nie można się teraz ukryć/).first()).toBeVisible();
  const second = panel(player).getByRole('listitem').filter({ hasText: 'Cunning Action: Ukrycie' }), retry = second.getByRole('button', { name: 'Ukryj się' });
  if (!await retry.isVisible()) await second.locator('summary').click();
  await retry.click();
  await button(gm, 'Tak').click();
  await expect(player.getByText(/Skradanie się, ST 15/)).toBeVisible();
  await player.getByLabel(/^Wynik k20|^k20/).first().fill('18');
  await fitsPhone(player); await shot(player, 'ukrycie');
  await player.getByRole('button', { name: /^Rozstrzygnij/ }).click();
  await expect(player.getByText(/Invisible — Niewidzialny/).first()).toBeVisible();
  await expect(panel(player).getByText(/Cunning Action/)).toHaveCount(0);
  const end = await open(gm, 'Koniec ukrycia');
  await end.getByRole('button', { name: 'Zakończ ukrycie' }).click();
  await expect(panel(player).getByText(/Koniec ukrycia/)).toHaveCount(0);

  await player.getByRole('button', { name: /^Akcja(?! dodatkowa)/ }).click();
  await button(player, 'Szukanie').click();
  await fitsPhone(player); await shot(player, 'szukanie');
  await button(player, 'Użyj wybranej opcji').click();
  await player.getByLabel(/^Wynik k20|^k20/).first().fill('11');
  await player.getByRole('button', { name: /^Rozstrzygnij/ }).click();
  await expect(player.getByText(/Szukanie \(Search\), wynik/)).toBeVisible();
  await act(gm, {}, 'end');
}, { build: { level: 2 }, values: { hp: 12, maxHp: 14, hitDice: 2 } }));

test('Kapłanka: Divine Intervention w walce, tymczasowe PW po sztuczce i leczenie z karty po walce', ({ browser }) => withHero(browser, 'Testowa Arcykapłanka', 30, async context => {
  const { gm, player, name, statisticsNow } = context;
  await fight(context);
  await player.getByRole('button', { name: /^Akcja(?! dodatkowa)/ }).click();
  await button(player, 'Rzuć czar').click();
  await player.getByRole('combobox', { name: 'Dostępny czar' }).selectOption('sacred-flame');
  await player.getByRole('radio', { name: 'Goblin Boss' }).check();
  await player.getByLabel(/^Potwierdzam z MG zasięg/).check();
  await button(player, 'Rzuć czar').last().click();
  await gm.getByLabel('k20 bez premii').fill('1');
  await button(gm, 'Zatwierdź rzuty').click();
  await gm.getByLabel('Goblin Boss Radiant').selectOption('1');
  for (const die of [1, 2, 3]) await player.getByLabel(`Kość ${die}`, { exact: true }).fill('2');
  await expect(player.getByLabel(/^Improved Potent Spellcasting: 8 tymczasowych PW/)).toHaveValue(/.+/);
  await fitsPhone(player); await shot(player, 'improved-potent');
  await button(player, 'Zatwierdź rzuty').click();
  await expect.poll(async () => (await statisticsNow()).tempHp).toBe(8);

  await button(player, 'Zakończ turę').click();
  await expect(player.getByText('Tura: Goblin Boss')).toBeVisible();
  await act(gm, {}, 'next');
  await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
  await panel(player).getByText('Divine Intervention', { exact: true }).click();
  const prayer = panel(player).locator('details').filter({ hasText: 'Divine Intervention' });
  await prayer.getByRole('combobox', { name: 'Dostępny czar' }).selectOption('mass-cure-wounds');
  await prayer.getByRole('checkbox', { name, exact: true }).check();
  await prayer.getByLabel(/^Potwierdzam z MG zasięg/).check();
  await fitsPhone(player); await shot(player, 'divine-intervention');
  await prayer.getByRole('button', { name: 'Rzuć czar' }).click();
  await expect(player.getByRole('heading', { name: 'Mass Cure Wounds' })).toBeVisible();
  await player.getByLabel(/^Kość 1/).first().waitFor();
  for (const field of await player.getByLabel(/^Kość \d/).all()) await field.fill('1');
  await button(player, 'Zatwierdź rzuty').click();
  await expect.poll(async () => (await statisticsNow()).hp).toBeGreaterThan(30);
  await expect(panel(player).getByText('Divine Intervention', { exact: true })).toHaveCount(0);
  await act(gm, {}, 'end');

  await player.goto('/');
  await player.locator('.card').filter({ hasText: name }).getByRole('button', { name: 'Podgląd' }).click();
  await player.getByRole('navigation', { name: 'Zakładki postaci' }).getByRole('button', { name: 'Walka' }).click();
  const sheet = player.getByRole('region', { name: 'Zdolności i przywołane istoty' });
  const life = sheet.getByRole('listitem').filter({ hasText: 'Preserve Life' });
  await life.locator('summary').click();
  await fitsPhone(player); await shot(player, 'karta');
  const before = (await statisticsNow()).hp;
  await life.getByRole('spinbutton').fill('2');
  await life.getByRole('button', { name: 'Rozdziel PW' }).click();
  await expect.poll(async () => (await statisticsNow()).hp).toBe(before + 2);
}, { build: { characterClass: 'Kleryk (Cleric)', subclass: 'Life Domain', level: 14 }, values: { wis: 18, hp: 30, maxHp: 120, hitDice: 14 }, spells: { cantrips: ['sacred-flame'] }, choices: { blessedStrikes: 'potent' } }));
