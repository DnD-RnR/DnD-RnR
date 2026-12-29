import { expect, test } from '@playwright/test';
import { addGoblin, freshSession, join, login } from './helpers.mjs';

// The tests use the built application with the headers from vercel.json.
test('polityka bezpieczeństwa strony nie blokuje żadnego widoku ani karty PDF', async ({ browser }) => {
  const blocked = [];
  const open = async () => {
    const page = await (await browser.newContext()).newPage();
    page.on('console', message => { if (/content.security.policy|refused to/i.test(message.text())) blocked.push(message.text()); });
    page.on('pageerror', error => blocked.push(String(error)));
    return page;
  };
  const gm = await open(), player = await open();
  const response = await gm.goto('/');
  expect(response.headers()['content-security-policy']).toContain("script-src 'self';");
  expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN');
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
  expect(response.headers()['referrer-policy']).toBe('same-origin');

  await login(gm, 'test-gm');
  await freshSession(gm);
  await login(player, 'test-gracz1');
  await join(player);
  await addGoblin(gm);
  await gm.goto('/?gmGame=1');
  await expect(gm.getByRole('button', { name: 'Zakończ sesję' })).toBeVisible();
  const download = player.waitForEvent('download');
  await player.getByRole('button', { name: 'Statystyki' }).click();
  await player.getByRole('button', { name: /PDF/ }).first().click();
  expect((await download).suggestedFilename()).toMatch(/-karta\.pdf$/);

  await player.goto('/mobile-preview.html');
  await player.getByLabel('Szerokość ekranu').selectOption('320');
  await expect(player.locator('#phone')).toHaveCSS('width', '320px');
  await expect(player.frameLocator('#phone').getByRole('heading', { name: 'Moje postacie' })).toBeVisible();
  // The policy really is active: an inline script must not run.
  expect(blocked).toEqual([]);
  await player.evaluate(() => { const script = document.createElement('script'); script.textContent = 'window.injected = true'; document.head.append(script); });
  expect(await player.evaluate(() => window.injected)).toBeUndefined();
});
