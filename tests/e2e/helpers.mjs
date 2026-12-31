import { expect } from '@playwright/test';
import { localPassword } from '../../scripts/local/seed.mjs';

// The server limits login attempts, so each account uses the form once per run.
const signedIn = new Map();
export async function login(page, username) {
  if (signedIn.has(username)) {
    await page.context().addCookies(signedIn.get(username));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /^(Moje postacie|Twoje gry)$/ })).toBeVisible();
    return;
  }
  await page.goto('/');
  await page.getByLabel('Login').fill(username);
  await page.getByLabel('Hasło').fill(localPassword);
  await page.getByRole('button', { name: /Wejdź do drużyny/ }).click();
  // Several accounts sign in at once from one address and share the attempt counter, so they wait for each other.
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toHaveCount(0, { timeout: 15_000 });
  signedIn.set(username, await page.context().cookies());
}
export async function logout(page, username) {
  await page.getByRole('button', { name: 'Wyloguj się' }).click();
  await expect(page.getByLabel('Hasło')).toBeVisible();
  signedIn.delete(username);
}
export const openPages = (browser, count) =>
  Promise.all(Array.from({ length: count }, async () => (await browser.newContext()).newPage()));

// Prepares state through the API of the logged-in page. Assertions stay in the interface.
export async function send(page, path, body) {
  const response = await page.request.post(`/api${path}`, { data: body, headers: { Origin: new URL(page.url()).origin } });
  const data = await response.json();
  expect(response.ok(), `${path}: ${data.error}`).toBe(true);
  return data;
}
export const read = async (page, path) => (await page.request.get(`/api${path}`)).json();

// Leaves game 1 with a fresh session, whatever the previous test did.
export async function freshSession(gm) {
  const { activeSession } = await read(gm, '/games/1');
  if (activeSession) await send(gm, '/games/1/sessions/end', { sessionId: activeSession.id, discardUnresolved: true });
  await send(gm, '/games/1/sessions/start', {});
}
export async function endSession(gm) {
  const { activeSession } = await read(gm, '/games/1');
  if (activeSession) await send(gm, '/games/1/sessions/end', { sessionId: activeSession.id, discardUnresolved: true });
}
export async function join(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Wejdź do gry' }).click();
  await expect(page.getByRole('heading', { name: 'Testowa kampania' })).toBeVisible();
}
export async function act(page, body, action = 'act') {
  const { battle } = await read(page, '/games/1/battle');
  return send(page, `/games/1/battle/${action}`, { sessionId: battle.sessionId, version: battle.version, ...body });
}
// Leaves the suggestions open, exactly as after choosing with a mouse.
export async function addGoblin(gm) {
  await gm.goto('/?gmGame=1&battle=1');
  await gm.getByLabel('Wyszukaj przeciwnika').fill('goblin boss');
  await gm.getByRole('option', { name: /Goblin Boss/ }).click();
  await expect(gm.getByRole('listitem').filter({ hasText: 'Goblin Boss' })).toHaveCount(1);
  await expect(gm.getByRole('listbox')).toBeVisible();
}
export async function startBattle(gm, initiatives) {
  const { activeSession, members } = await read(gm, '/games/1');
  const { battle } = await read(gm, '/games/1/battle');
  return send(gm, '/games/1/battle/start', { sessionId: activeSession.id, version: battle?.version ?? 0, fighters: [
    ...members.filter(m => m.participating).map(m => ({ memberId: m.id, initiative: initiatives[m.name] })),
    { enemyId: 'srd521-goblin-boss', enemySource: 'srd', initiative: initiatives.goblin },
  ] });
}
