import { expect, test } from '@playwright/test';
import { endSession, login, openPages, read, send } from './helpers.mjs';

test('gracz przekazuje przedmiot i część złota uczestnikowi tej samej gry', async ({ browser }) => {
  const [gm, giver, receiver] = await openPages(browser, 3);
  await Promise.all([login(gm, 'test-gm'), login(giver, 'test-gracz1'), login(receiver, 'test-gracz2')]);
  await endSession(gm);
  const id = async page => (await read(page, '/characters')).characters[0].id;
  const [from, to] = [await id(giver), await id(receiver)];
  const { items } = await read(gm, '/games/1/equipment');
  const rope = items.find(item => /Lina/.test(item.name));
  await send(gm, '/games/1/equipment/batch', { characterIds: [from], items: [{ itemId: rope.id, quantity: 1 }], gold: 50 });

  await giver.reload();
  await giver.getByRole('button', { name: 'Podgląd' }).click();
  for (const [name, quantity] of [[rope.name, '1'], ['Złoto (GP)', '20']]) {
    await giver.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: /Przekaż/ }).click();
    const dialog = giver.getByRole('dialog');
    await expect(dialog.getByRole('option')).toHaveText(['Wybierz postać', `Testowa Czarodziejka (#${to})`]);
    await dialog.getByLabel('Postać odbiorcy').selectOption(String(to));
    await dialog.getByLabel('Liczba sztuk').fill(quantity);
    await dialog.getByRole('button', { name: 'Przekaż przedmiot' }).click();
    await expect(dialog).toHaveCount(0);
  }
  const amounts = async (page, character) => Object.fromEntries((await read(page, `/characters/${character}/inventory`)).items.map(item => [item.name, item.quantity]));
  expect(await amounts(giver, from)).toEqual({ 'Złoto (GP)': 30 });
  expect(await amounts(receiver, to)).toEqual({ [rope.name]: 1, 'Złoto (GP)': 20 });
});
