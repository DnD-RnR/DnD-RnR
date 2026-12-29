import { expect, test } from '@playwright/test';
import { act, addGoblin, endSession, freshSession, join, login, openPages, startBattle } from './helpers.mjs';

test('zakończenie sesji w trakcie walki kończy walkę u wszystkich i nie blokuje następnej', async ({ browser }) => {
  const [gm, player] = await openPages(browser, 2);
  await login(gm, 'test-gm');
  await freshSession(gm);
  await login(player, 'test-gracz1');
  await join(player);
  await startBattle(gm, { 'Testowy Wojownik': 20, goblin: 10 });
  await expect(player.getByRole('heading', { name: 'Runda 1' })).toBeVisible();

  await gm.goto('/?gmGame=1');
  await expect(gm.getByRole('link', { name: 'Wróć do walki' })).toBeVisible();
  const question = gm.waitForEvent('dialog').then(async dialog => { const text = dialog.message(); await dialog.accept(); return text; });
  await gm.getByRole('button', { name: 'Zakończ sesję' }).click();
  expect(await question).toContain('Trwająca walka też się zakończy.');
  await expect(gm.getByText('Sesja zakończona.')).toBeVisible();
  await expect(player.getByRole('heading', { name: 'Sesja niedostępna' })).toBeVisible();

  await gm.getByRole('button', { name: 'Rozpocznij sesję' }).click();
  await expect(gm.getByRole('link', { name: 'Rozpocznij walkę' })).toBeVisible();
  await join(player);
  await startBattle(gm, { 'Testowy Wojownik': 20, goblin: 10 });
  await expect(player.getByRole('heading', { name: 'Runda 1' })).toBeVisible();
  await endSession(gm);
});

test('MG rozstrzyga koncentrację nieobecnego gracza i walka idzie dalej', async ({ browser }) => {
  const [gm, player] = await openPages(browser, 2);
  await login(gm, 'test-gm');
  await freshSession(gm);
  await login(player, 'test-gracz2');
  await join(player);
  const { battle } = await startBattle(gm, { 'Testowa Czarodziejka': 20, goblin: 10 });
  const [caster, goblin] = battle.fighters;
  const cast = await act(player, { kind: 'cast', slot: 'action', spellId: 'witch-bolt', source: 'slot', level: 1, targetIds: [goblin.id] });
  if (cast.battle.pending.kind === 'casting') await act(player, { kind: 'casting-continue', castingId: cast.battle.pending.id });
  await act(player, { kind: 'spell-attack', roll: 15 });
  await act(gm, { kind: 'spell-defense', targetId: goblin.id, multiplier: 1, damageType: 'Lightning' });
  await act(player, { kind: 'spell-effect', rolls: [1, 1] });
  await player.context().close();
  await act(gm, { kind: 'resolve', note: 'Upadek kamienia', targetId: caster.id, effect: 'damage', amount: 2, damageType: 'obuchowe' });

  await gm.goto('/?gmGame=1&battle=1');
  await expect(gm.getByRole('heading', { name: 'Runda 1' })).toBeVisible();
  await gm.getByRole('button', { name: 'Następna tura' }).click();
  await expect(gm.getByRole('alert')).toContainText('koncentracji');
  await gm.getByText('Rozstrzygnij za gracza: Testowa Czarodziejka').click();
  // The browser is gone, but the player never left the session: rolling needs a confirmation.
  await expect(gm.getByLabel(/koncentracja, ST 10/)).toHaveCount(0);
  await expect(gm.getByRole('button', { name: 'Utrzymana' })).toHaveCount(0);
  await gm.getByLabel(/Potwierdzam: gracz odszedł/).check();
  await gm.getByLabel(/koncentracja, ST 10/).fill('15');
  await gm.getByRole('button', { name: 'Sprawdź koncentrację' }).click();
  await expect(gm.getByText('MG rozstrzyga za gracza obecnego w sesji: Testowa Czarodziejka — koncentracja.')).toBeVisible();
  await gm.getByRole('button', { name: 'Następna tura' }).click();
  await expect(gm.getByRole('status').filter({ hasText: 'Tura:' })).toContainText('Goblin Boss');
  await endSession(gm);
});

for (const [device, options] of [['komputerze', {}], ['telefonie', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
  test(`przygotowanie walki: jedno kliknięcie „Dalej” wystarcza na ${device}`, async ({ browser }) => {
    const gm = await (await browser.newContext(options)).newPage();
    await login(gm, 'test-gm');
    await freshSession(gm);
    await addGoblin(gm);
    const next = gm.getByRole('button', { name: 'Dalej: postacie' });
    // A real press at the button's current position, as a person would do it.
    await next.scrollIntoViewIfNeeded();
    const box = await next.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (options.hasTouch) await gm.touchscreen.tap(x, y);
    else { await gm.mouse.move(x, y); await gm.mouse.down(); await gm.waitForTimeout(80); await gm.mouse.up(); }
    await expect(gm.getByRole('heading', { name: '2. Postacie z aktywnej sesji' })).toBeVisible();
    await endSession(gm);
  });
}

test('lista przeciwników: klawiatura działa, a kliknięcie obok i Tab ją zamykają', async ({ browser }) => {
  const [gm] = await openPages(browser, 1);
  await login(gm, 'test-gm');
  await freshSession(gm);
  await addGoblin(gm);
  const list = gm.getByRole('listbox');
  await gm.getByRole('heading', { name: 'Przygotowanie walki' }).click();
  await expect(list).toHaveCount(0);
  await gm.getByLabel('Wyszukaj przeciwnika').click();
  await expect(list).toBeVisible();
  await gm.keyboard.press('ArrowDown');
  await gm.keyboard.press('Enter');
  await expect(gm.getByRole('listitem').filter({ hasText: 'Goblin Boss' })).toHaveCount(2);
  await gm.keyboard.press('Tab');
  await expect(list).toHaveCount(0);
  await endSession(gm);
});
