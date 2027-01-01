import { expect, test } from '@playwright/test';
import { act, join, login, openPages, read, send, startBattle } from './helpers.mjs';
import { fitsPhone, withAlly, withHero } from './hero.mjs';

// A missing button is reported at once and by its line, not when the whole scenario runs out of time.
test.use({ actionTimeout: 10_000 });
const wizard = spells => ({ build: { characterClass: 'Czarodziej (Wizard)', species: 'Ork (Orc)', background: 'Żołnierz (Soldier)' }, values: { int: 16 }, traits: {}, spells });
const card = (page, name) => page.locator('.card').filter({ has: page.getByRole('heading', { name: new RegExp(`\\d+\\. ${name}`) }) });
const panel = page => page.getByRole('region', { name: /Twoja decyzja|Czekamy na reakcję/ });
async function choose(select, text) { await select.selectOption(await select.locator('option', { hasText: text }).first().getAttribute('value')); }
// The phone leaves the sheet for the session. Questions to several people take longer than an ordinary turn.
async function enter(player, name) {
  test.setTimeout(90_000);
  await player.goto('/');
  await player.locator('.card').filter({ hasText: name }).getByRole('button', { name: 'Wróć do sesji' }).click();
}
// Two characters of two players in one session.
async function withFighter({ browser }, play) {
  const [fighter] = await openPages(browser, 1);
  await login(fighter, 'test-gracz1');
  await join(fighter);
  await play(fighter);
}
async function monsterAttack(gm, target, roll) {
  await gm.getByRole('button', { name: /^Akcja\s*(Dostępna|Pozostałe)/ }).click();
  await choose(gm.getByRole('combobox', { name: 'Cel', exact: true }), target);
  await gm.getByRole('spinbutton', { name: 'Wynik k20 (bez premii)' }).fill(String(roll));
  const range = gm.getByRole('combobox', { name: 'Typ ataku dla osłon' });
  if (await range.count()) await range.selectOption('melee');
  await gm.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
}

test('Shield: pytanie na telefonie, odświeżenie, czekający widzą tylko kto decyduje, a MG może zrezygnować za gracza', async ({ browser }) => {
  await withHero(browser, 'Tarczowniczka', 10, async ({ gm, player, name }) => withFighter({ browser }, async fighter => {
    await startBattle(gm, { [name]: 10, 'Testowy Wojownik': 5, goblin: 20 });
    await gm.goto('/?gmGame=1&battle=1');
    await enter(player, name);
    await expect(player.getByText('Tura: Goblin Boss')).toBeVisible();
    await monsterAttack(gm, name, 14);
    await expect(panel(player).getByRole('heading', { name: 'Twoja decyzja' })).toBeVisible();
    await expect(panel(player).getByText('Shield').first()).toBeVisible();
    await expect(panel(player)).not.toContainText('Czekamy');
    // The roll is known, so the sheet waits until the decision is made.
    const { id } = (await read(gm, '/games/1/battle')).battle.fighters.map(f => ({ id: f.characterId, name: f.name })).find(f => f.name === name);
    const refused = await player.request.post(`/api/characters/${id}/statistics`, { data: {}, headers: { Origin: new URL(player.url()).origin } });
    expect([refused.status(), (await refused.json()).error]).toEqual([409, 'W walce trwa rozliczanie rzutu. Kartę postaci zmienisz zaraz po nim.']);
    const foreign = await fighter.request.post(`/api/characters/${id}/statistics`, { data: {}, headers: { Origin: new URL(fighter.url()).origin } });
    expect(foreign.status()).toBe(404);
    await fitsPhone(player);
    // Somebody else learns only whom the battle is waiting for.
    await expect(panel(fighter)).toContainText(`Decyduje: ${name}`);
    await expect(panel(fighter)).not.toContainText('Shield');
    await expect(fighter.getByRole('button', { name: 'Zakończ turę' })).toHaveCount(0);
    await player.reload();
    await player.getByRole('button', { name: /Użyj: Shield/ }).click();
    await expect(panel(player)).toHaveCount(0);
    await expect(player.getByText(/pudło/i).first()).toBeVisible();
    const { battle } = await read(gm, '/games/1/battle'), hero = battle.fighters.find(f => f.name === name);
    expect([hero.reaction, hero.hp]).toEqual(['Czar: Shield', 10]);

    // Next round: the GM gives up the reaction for the player, who is still in the session.
    for (const expected of [name, 'Testowy Wojownik', 'Goblin Boss']) { await gm.getByRole('button', { name: 'Następna tura' }).click(); await expect(gm.getByText(`Tura: ${expected}`)).toBeVisible(); }
    await monsterAttack(gm, name, 14);
    await gm.getByText(`Rozstrzygnij za gracza: ${name}`).click();
    await expect(gm.getByRole('button', { name: 'Bez reakcji' })).toHaveCount(0);
    await gm.getByLabel(/Potwierdzam: gracz odszedł/).check();
    await gm.getByRole('button', { name: 'Bez reakcji' }).click();
    await expect(gm.getByRole('heading', { name: 'Trafienie — obrażenia' })).toBeVisible();
  }), wizard({ book: ['shield', 'magic-missile'], prepared: ['shield', 'magic-missile'] }));
});

test('ruch na telefonie: licznik, szybkie długości, atak okazyjny potwora, Zryw i Ready z wyzwalaczem', async ({ browser }) => {
  await withHero(browser, 'Biegacz', 10, async ({ gm, player, name }) => {
    await startBattle(gm, { [name]: 20, goblin: 10 });
    await gm.goto('/?gmGame=1&battle=1');
    await enter(player, name);
    await player.getByRole('button', { name: /^Ruch\s*Pozostało 30 stóp/ }).click();
    await player.getByRole('button', { name: '+15 stóp' }).click();
    await player.getByRole('button', { name: '+5 stóp', exact: true }).click();
    await expect(player.getByText('Koszt 20 stóp, zostanie 10.')).toBeVisible();
    await expect(player.getByRole('button', { name: '+15 stóp' })).toBeDisabled();
    await player.getByText('Czyj zasięg opuszczasz').click();
    await player.getByRole('group', { name: 'Opuszczany zasięg' }).getByLabel(/Goblin Boss/).check();
    await fitsPhone(player);
    await player.getByRole('button', { name: 'Wykonaj ruch' }).click();
    // The monster may answer with an Opportunity Attack; the player only waits.
    await expect(panel(player)).toContainText('Decyduje: MG');
    await gm.getByRole('button', { name: /Użyj: Atak okazyjny/ }).click();
    await gm.getByRole('spinbutton', { name: 'Wynik k20 (bez premii)' }).fill('2');
    await gm.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
    await expect(panel(player)).toHaveCount(0);
    await expect(player.getByText('Ruch w tej turze: wykorzystano 20 stóp')).toBeVisible();
    await player.getByRole('button', { name: /^Zryw \(Dash\)/ }).click();
    await expect(player.getByRole('button', { name: /^Ruch\s*Pozostało 40 stóp/ })).toBeVisible();

    // The GM acts on what they see, so the last change of the player has to reach them first.
    await expect(card(gm, name).getByText('20 / 60')).toBeVisible();
    for (const expected of ['Goblin Boss', name]) { await gm.getByRole('button', { name: 'Następna tura' }).click(); await expect(gm.getByText(`Tura: ${expected}`)).toBeVisible(); }
    await player.getByRole('button', { name: /^Akcja\s*Dostępna/ }).click();
    await player.getByRole('button', { name: 'Ready', exact: true }).click();
    await player.getByRole('combobox', { name: 'Reakcja', exact: true }).selectOption('move');
    await player.getByRole('button', { name: 'Przygotuj działanie' }).click();
    await player.getByRole('button', { name: 'Zakończ turę' }).click();
    await expect(gm.getByText('Tura: Goblin Boss')).toBeVisible();
    await expect(gm.getByText(`${name} czeka (Ready): przeciwnik wchodzi w mój zasięg`)).toBeVisible();
    await expect(gm.getByText('Aplikacja sama rozpozna to w walce.')).toBeVisible();
    // The goblin comes closer, and that alone opens the decision of the player.
    await gm.getByRole('button', { name: /^Ruch\s*Pozostało/ }).click();
    await expect(gm.getByText(`Na wejście w zasięg czeka (Ready): ${name}.`)).toBeVisible();
    await gm.getByRole('button', { name: '+5 stóp', exact: true }).click();
    await gm.getByRole('group', { name: 'Wejście w zasięg' }).getByLabel(name).check();
    await gm.getByRole('button', { name: 'Wykonaj ruch' }).click();
    await expect(panel(player).getByRole('heading', { name: 'Ready: Goblin Boss wchodzi w zasięg' })).toBeVisible();
    await player.getByRole('button', { name: /Użyj: Przygotowane działanie/ }).click();
    // The special move has a counter of its own and can be made in stretches.
    await expect(player.getByText('Ruch specjalny: wykorzystano 0 stóp')).toBeVisible();
    await player.getByRole('button', { name: '+10 stóp' }).click();
    await player.getByRole('button', { name: 'Wykonaj ruch' }).click();
    // The goblin has its reaction back, so only the GM can say whether its reach is left.
    await expect(panel(gm).getByRole('group', { name: 'Czyj zasięg opuszcza' })).toBeVisible();
    await panel(gm).getByRole('button', { name: 'Zatwierdź' }).click();
    await expect(player.getByText('Ruch specjalny: wykorzystano 10 stóp')).toBeVisible();
    await fitsPhone(player);
    await player.getByRole('button', { name: 'Zakończ ruch' }).click();
    await expect(panel(player)).toHaveCount(0);
    // The action of the own turn and the reaction were both used for it.
    await expect(card(gm, name).getByText('Ready', { exact: true })).toHaveCount(2);
  });
});

test('scena poza walką: MG zgłasza pułapkę i upadek, gracz odpowiada Feather Fall, scena nie ma podsumowania', async ({ browser }) => {
  await withHero(browser, 'Lotniczka', 10, async ({ gm, player, id, name, statisticsNow }) => {
    await gm.goto('/?gmGame=1');
    await gm.getByRole('link', { name: 'Scena poza walką' }).click();
    await gm.getByRole('button', { name: 'Otwórz scenę' }).click();
    await enter(player, name);
    for (const page of [gm, player]) await expect(page.getByRole('heading', { name: 'Scena poza walką' })).toBeVisible();
    await expect(player.getByText('Działania w turze')).toHaveCount(0);
    await gm.getByText('Zgłoś zdarzenie (MG)').click();
    await gm.getByLabel('Co się dzieje').selectOption('harm');
    await gm.getByLabel('Co zadaje obrażenia').fill('Strzałka z pułapki');
    await gm.getByRole('group', { name: 'Kto otrzymuje obrażenia' }).getByLabel(name).check();
    await gm.getByRole('spinbutton', { name: 'Obrażenia' }).fill('3');
    await gm.getByRole('button', { name: 'Zgłoś obrażenia' }).click();
    await expect.poll(async () => (await statisticsNow()).hp).toBe(7);
    const { battle } = await read(gm, '/games/1/battle');
    await act(gm, { kind: 'fall-start', targetIds: [battle.fighters[0].id] });
    await player.getByRole('button', { name: /Użyj: Feather Fall/ }).click();
    // The caster saves only themselves, so there is nothing for the GM to confirm.
    await expect(panel(player)).toHaveCount(0);
    // The sheet is not blocked: a spell for oneself works in the open scene.
    const sheet = player.locator('.card').filter({ hasText: `Czary i zdolności: ${name}` });
    await sheet.getByText('Rzuć czar poza walką / wykonaj rytuał').click();
    await choose(sheet.getByRole('combobox', { name: 'Czar', exact: true }), 'Longstrider');
    await sheet.getByLabel(/Potwierdzam z MG pełny czas/).check();
    await sheet.getByRole('button', { name: 'Zapisz rzucenie czaru' }).click();
    await expect(sheet.getByText(/Aktywny efekt zastosowany do własnej postaci/)).toBeVisible();
    await expect(gm.getByText(`${name}: Longstrider (1. krąg) z karty postaci.`).first()).toBeVisible();
    await fitsPhone(player);
    await gm.getByRole('button', { name: 'MG: spadanie zatrzymane przed lądowaniem' }).click();
    await gm.getByRole('combobox', { name: 'Upływ czasu w grze' }).selectOption('3600');
    await gm.getByRole('button', { name: /Mija ten czas/ }).click();
    await expect(gm.getByText(/Mija 1 godz\.: reakcje wracają/).first()).toBeVisible();
    await expect.poll(async () => (await read(player, `/characters/${id}/spell-resources`)).spellcasting.activeEffects?.length ?? 0).toBe(0);
    await gm.getByRole('button', { name: 'Zamknij scenę' }).click();
    await expect(player.getByRole('heading', { name: 'Scena zamknięta' })).toBeVisible();
    await expect(player.getByText('Podsumowanie walki')).toHaveCount(0);
  }, wizard({ book: ['feather-fall', 'longstrider'], prepared: ['feather-fall', 'longstrider'] }));
});

test('chowaniec: przywołanie na karcie, własna inicjatywa, sterowanie przez gracza i odesłanie', async ({ browser }) => {
  await withHero(browser, 'Sowiarka', 10, async ({ gm, player, id, name }) => {
    const { spellcasting } = await read(player, `/characters/${id}/spell-resources`);
    await send(player, `/characters/${id}/spell-resources`, { kind: 'cast-outside-combat', version: spellcasting.resourceVersion, spellId: 'find-familiar', source: 'ritual', level: 1, confirmed: true, companion: { form: 'owl', spirit: 'Fey', name: 'Puszek' } });
    await expect(player.getByText(/^Puszek \(Find Familiar\)/)).toHaveCount(1);
    await gm.goto('/?gmGame=1&battle=1');
    await gm.getByLabel('Wyszukaj przeciwnika').fill('goblin boss');
    await gm.getByRole('option', { name: /Goblin Boss/ }).click();
    await gm.getByRole('button', { name: 'Dalej: postacie' }).click();
    await gm.getByRole('checkbox', { name: new RegExp(`${name}.*razem z: Puszek`) }).check();
    await gm.getByRole('button', { name: 'Dalej: inicjatywa' }).click();
    await gm.getByRole('group', { name: /Goblin Boss/ }).getByLabel('Wynik końcowy').fill('1');
    await gm.getByRole('group', { name: new RegExp(`^${name}`) }).getByLabel('Wynik k20').fill('20');
    await gm.getByRole('group', { name: /^Puszek/ }).getByLabel('Wynik k20').fill('10');
    await gm.getByRole('button', { name: 'Rozpocznij bitwę' }).click();
    await expect(gm.getByText(`Tura: ${name}`)).toBeVisible();
    await enter(player, name);
    await expect(player.getByText(`Tura: ${name}`)).toBeVisible();
    await fitsPhone(player);
    await player.getByRole('button', { name: 'Zakończ turę' }).click();
    // The owner leads the creature on its own turn.
    await expect(player.getByText('Tura: Puszek')).toBeVisible();
    await player.getByRole('button', { name: /^Akcja\s*Dostępna/ }).click();
    await player.getByRole('button', { name: 'Pomoc', exact: true }).click();
    await player.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
    await player.getByRole('button', { name: 'Zakończ turę' }).click();
    await expect(gm.getByText('Tura: Goblin Boss')).toBeVisible();
    await gm.getByRole('button', { name: 'Następna tura' }).click();
    await player.getByRole('button', { name: /Odeślij do kieszonkowego wymiaru/ }).click();
    for (const page of [player, gm]) await expect(card(page, 'Puszek')).toHaveCount(0);
    await gm.getByRole('button', { name: 'Zakończ walkę' }).click();
    await expect(player.getByRole('heading', { name: 'Podsumowanie walki' })).toBeVisible();
  }, wizard({ book: ['find-familiar', 'shield'], prepared: ['shield'] }));
});

test('dwoje graczy pytanych naraz: jedno traci połączenie, po powrocie widzi to samo pytanie, a odpowiedzi się nie blokują', async ({ browser }) => {
  await withHero(browser, 'Spadająca', 10, async ({ gm, player, admin, name }) => withAlly({ browser, gm, admin }, 'Spadający', async ({ ally, friend }) => {
    const { battle } = await startBattle(gm, { [name]: 15, [ally.name]: 10, goblin: 20 });
    await gm.goto('/?gmGame=1&battle=1');
    await enter(player, name);
    await enter(friend, ally.name);
    const use = page => page.getByRole('button', { name: /Użyj: Feather Fall/ });
    for (const page of [player, friend]) await expect(page.getByText('Tura: Goblin Boss')).toBeVisible();
    await player.context().setOffline(true);
    await act(gm, { kind: 'fall-start', targetIds: battle.fighters.filter(f => f.characterId).map(f => f.id) });
    await expect(use(friend)).toBeVisible();
    await expect(gm.getByText(`Decyduje: ${name}, ${ally.name}.`)).toBeVisible();
    await player.context().setOffline(false);
    await expect(use(player)).toBeVisible();
    // The choice of one person does not spoil the choice that the other is just making.
    await friend.getByRole('button', { name: 'Bez reakcji' }).click();
    await expect(panel(friend)).toContainText(`Decyduje: ${name}`);
    await use(player).click();
    await panel(gm).getByRole('button', { name: 'Zatwierdź' }).click();
    for (const page of [gm, player, friend]) await expect(panel(page)).toHaveCount(0);
    const { battle: after } = await read(gm, '/games/1/battle'), reactions = Object.fromEntries(after.fighters.filter(f => f.characterId).map(f => [f.name, f.reaction]));
    expect(reactions).toEqual({ [name]: 'Czar: Feather Fall', [ally.name]: '' });
  }, { username: 'test-gracz1', spells: { prepared: ['feather-fall'] } }), wizard({ book: ['feather-fall', 'shield'], prepared: ['feather-fall', 'shield'] }));
});

test('Vow of Enmity na telefonie: przysięga przy ataku, Soul of Vengeance i przeniesienie po śmierci celu', async ({ browser }) => {
  await withHero(browser, 'Mścicielka', 60, async ({ gm, player, name }) => withFighter({ browser }, async () => {
    await startBattle(gm, { [name]: 20, goblin: 10, 'Testowy Wojownik': 5 });
    await gm.goto('/?gmGame=1&battle=1');
    await enter(player, name);
    await player.getByRole('button', { name: /^Akcja\s*Dostępna/ }).click();
    await choose(player.getByRole('combobox', { name: 'Cel', exact: true }), 'Goblin Boss');
    await expect(player.getByRole('spinbutton', { name: /^Drugi k20/ })).toHaveCount(0);
    await choose(player.getByRole('combobox', { name: /^Vow of Enmity \(Channel Divinity 3\/3/ }), 'Goblin Boss');
    await fitsPhone(player);
    await player.getByRole('spinbutton', { name: 'Wynik k20 (bez premii)' }).fill('2');
    await player.getByRole('spinbutton', { name: /^Drugi k20 · ułatwienie/ }).fill('3');
    await player.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
    await expect(player.getByText(/Vow of Enmity \(Mścicielka\): ułatwienie ataków przeciw: Goblin Boss/)).toBeVisible();
    await player.getByRole('button', { name: 'Zakończ turę' }).click();

    await expect(gm.getByText('Tura: Goblin Boss')).toBeVisible();
    await monsterAttack(gm, 'Testowy Wojownik', 2);
    await player.getByRole('button', { name: /Użyj: Soul of Vengeance/ }).click();
    await player.getByRole('spinbutton', { name: 'Wynik k20 (bez premii)' }).fill('2');
    await player.getByRole('spinbutton', { name: /^Drugi k20 · ułatwienie/ }).fill('3');
    await player.getByRole('button', { name: 'Użyj wybranej opcji' }).click();
    await expect(panel(player)).toHaveCount(0);

    // The GM writes down enough damage for the target to fall.
    const { battle } = await read(gm, '/games/1/battle'), goblin = battle.fighters.find(f => f.name === 'Goblin Boss');
    await act(gm, { kind: 'resolve', targetId: goblin.id, effect: 'damage', amount: 200, damageType: 'cięte', note: 'Pułapka' });
    await choose(player.getByRole('combobox', { name: 'Nowy cel przysięgi' }), 'Testowy Wojownik');
    await fitsPhone(player);
    await player.getByRole('button', { name: 'Przenieś przysięgę' }).click();
    await expect(player.getByText(/ułatwienie ataków przeciw: Testowy Wojownik/)).toBeVisible();
  }), { build: { characterClass: 'Paladyn (Paladin)', subclass: 'Oath of Vengeance', level: 15, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)' }, values: { str: 18, cha: 16, maxHp: 60, hitDice: 15 }, traits: {}, spells: { prepared: 'bless command compelled-duel cure-wounds detect-evil-and-good detect-magic detect-poison-and-disease divine-favor heroism protection-from-evil-and-good purify-food-and-drink searing-smite'.split(' ') } });
});

test('deklaracja przed kośćmi: Warding Flare na telefonie, MG rzuca dopiero po decyzji, a gracz ustawia pytania', async ({ browser }) => {
  await withHero(browser, 'Świetlista', 20, async ({ gm, player, name }) => withFighter({ browser }, async () => {
    await startBattle(gm, { goblin: 20, [name]: 10, 'Testowy Wojownik': 5 });
    await gm.goto('/?gmGame=1&battle=1');
    await enter(player, name);
    await gm.getByRole('button', { name: /^Akcja\s*(Dostępna|Pozostałe)/ }).click();
    await choose(gm.getByRole('combobox', { name: 'Cel', exact: true }), 'Testowy Wojownik');
    const range = gm.getByRole('combobox', { name: 'Typ ataku dla osłon' });
    if (await range.count()) await range.selectOption('melee');
    // Somebody may react before the roll, so the form of the attack has no dice.
    await expect(gm.getByText(/^Jeszcze nie rzucaj/)).toBeVisible();
    await expect(gm.getByRole('spinbutton', { name: /k20/ })).toHaveCount(0);
    await gm.getByRole('button', { name: 'Zadeklaruj atak' }).click();
    await expect(panel(player).getByRole('heading', { name: 'Twoja decyzja' })).toBeVisible();
    await expect(panel(gm)).toContainText(`Decyduje: ${name}`);
    await expect(panel(gm).getByRole('spinbutton')).toHaveCount(0);
    await fitsPhone(player);
    await player.getByRole('button', { name: /Użyj: Warding Flare/ }).click();
    await panel(gm).getByRole('button', { name: /^Tak/ }).click();
    await expect(panel(gm).getByText('Rzuć dwiema kośćmi k20: utrudnienie.')).toBeVisible();
    // The question and its dice survive a reload.
    await gm.reload();
    await panel(gm).getByRole('spinbutton', { name: /^Kość 1/ }).fill('18');
    await panel(gm).getByRole('spinbutton', { name: /^Kość 2/ }).fill('2');
    await panel(gm).getByRole('button', { name: 'Zatwierdź kości' }).click();
    await expect(panel(gm)).toHaveCount(0);
    await expect(gm.getByRole('heading', { name: 'Trafienie — obrażenia' })).toHaveCount(0);
    const { battle } = await read(gm, '/games/1/battle');
    expect(battle.fighters.find(f => f.name === name).reaction).toMatch(/Warding Flare/);
    await player.getByText(/^Pytania o reakcje/).first().click();
    await player.getByRole('combobox', { name: 'Warding Flare' }).selectOption('never');
    await expect(player.getByText('Pytania o reakcje (wyciszone: 1)')).toBeVisible();
    await fitsPhone(player);
  }), { build: { characterClass: 'Kleryk (Cleric)', subclass: 'Light Domain', level: 3, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)' }, values: { wis: 16, maxHp: 20, hitDice: 3 }, traits: {} });
});

test('Misty Escape na telefonie: efekt wybierany w tym samym oknie, a MG raz podaje odległości', async ({ browser }) => {
  await withHero(browser, 'Umykająca', 40, async ({ gm, player, name }) => {
    await gm.goto('/?gmGame=1');
    await gm.getByRole('link', { name: 'Scena poza walką' }).click();
    await gm.getByRole('button', { name: 'Otwórz scenę' }).click();
    await enter(player, name);
    await gm.getByRole('combobox', { name: 'Odległości i widoczność' }).selectOption('60');
    await expect(gm.getByText('MG: wszyscy widzą się teraz nawzajem i są w odległości do 60 stóp.').first()).toBeVisible();
    await expect(player.getByRole('combobox', { name: 'Odległości i widoczność' })).toHaveCount(0);
    const { battle } = await read(gm, '/games/1/battle');
    await act(gm, { kind: 'event-report', event: 'harm', title: 'Pułapka', hits: [{ targetId: battle.fighters[0].id, parts: [{ amount: 5, type: 'ogień' }] }] });
    // Nothing is chosen in advance, so the button waits for the choice.
    const use = player.getByRole('button', { name: /Użyj: Misty Escape/ });
    await expect(use).toBeDisabled();
    await player.getByRole('combobox', { name: 'Steps of the Fey' }).selectOption('disappearing');
    await fitsPhone(player);
    await use.click();
    await panel(gm).getByRole('button', { name: 'Tak', exact: true }).click();
    await expect(gm.getByText(`${name}: Disappearing Step — Invisible.`).first()).toBeVisible();
    await expect(panel(player)).toHaveCount(0);
  }, { build: { characterClass: 'Czarnoksiężnik (Warlock)', subclass: 'Archfey Patron', level: 6, species: 'Ork (Orc)', background: 'Żołnierz (Soldier)' }, values: { cha: 16, maxHp: 40, hitDice: 6 }, traits: {}, spells: { cantrips: ['eldritch-blast', 'mage-hand', 'minor-illusion'], prepared: 'hex hellish-rebuke charm-person protection-from-evil-and-good unseen-servant darkness invisibility'.split(' ') } });
});

test('odległości po ruchu i Ready na rozpoczęcie czaru: MG potwierdza jednym kliknięciem, a gracz reaguje, zanim czar zadziała', async ({ browser }) => {
  await withHero(browser, 'Czujna', 40, async ({ gm, player, name }) => {
    await startBattle(gm, { [name]: 20, goblin: 10 });
    await gm.goto('/?gmGame=1&battle=1');
    await enter(player, name);
    await gm.getByRole('combobox', { name: 'Odległości i widoczność' }).selectOption('30');
    await expect(gm.getByText('MG: wszyscy widzą się teraz nawzajem i są w odległości do 30 stóp.').first()).toBeVisible();
    await player.getByRole('button', { name: /^Akcja\s*Dostępna/ }).click();
    await player.getByRole('button', { name: 'Ready', exact: true }).click();
    await player.getByRole('combobox', { name: 'Wyzwalacz' }).selectOption('casting');
    await expect(player.getByText('Reagujesz, zanim czar zadziała, tak jak przy Counterspell.')).toBeVisible();
    await player.getByRole('combobox', { name: 'Reakcja', exact: true }).selectOption('move');
    await fitsPhone(player);
    await player.getByRole('button', { name: 'Przygotuj działanie' }).click();
    await player.getByRole('button', { name: 'Zakończ turę' }).click();
    await expect(gm.getByText('Tura: Goblin Boss')).toBeVisible();
    // A move ends what was said about the goblin; one click says it again.
    await gm.getByRole('button', { name: /^Ruch\s*Pozostało/ }).click();
    await gm.getByRole('button', { name: '+5 stóp', exact: true }).click();
    await gm.getByRole('button', { name: 'Wykonaj ruch' }).click();
    const outdated = gm.getByText('Po ruchu albo zmianie widoczności nie obejmuje już: Goblin Boss.');
    await expect(outdated).toBeVisible();
    await gm.getByRole('button', { name: 'Nadal wszyscy blisko' }).click();
    await expect(outdated).toHaveCount(0);
    const { battle } = await read(gm, '/games/1/battle');
    await act(gm, { kind: 'monster-cast', actorId: battle.fighters.find(f => f.name === 'Goblin Boss').id, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: false });
    await expect(panel(player).getByRole('heading', { name: 'Goblin Boss rzuca Fireball (3. krąg)' })).toBeVisible();
    await player.getByRole('button', { name: /Użyj: Przygotowane działanie/ }).click();
    await expect(player.getByText('Ruch specjalny: wykorzystano 0 stóp')).toBeVisible();
    await player.getByRole('button', { name: 'Zostań na miejscu' }).click();
    await expect(panel(player)).toHaveCount(0);
    // Only now the GM settles the spell.
    await expect(gm.getByText(/Fireball:/).first()).toBeVisible();
  });
});
