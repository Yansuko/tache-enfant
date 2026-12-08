import { test, expect, settle, newFamily, instrument, api, task } from './helpers.js';

// Tâche 6 (niveaux et langues): l'arabe RÉEL (dictionnaire complet, navigateur ar-EG): <html dir=rtl lang=ar>, onglets
// et barre du haut inversés, sens du swipe, flèche « retour », barres de niveau et de progression remplies depuis la
// droite, nombres signés lisibles (« +10 XP »), noms latins isolés dans les phrases arabes, aucun débordement à 320/375 px.
const nav = async (p, id) => { await p.locator(`nav button[data-tab="${id}"]`).click(); await settle(p); };
const swipe = async (page, from, dx) => {
  const box = await page.locator(from).first().boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  await touch('touchStart', [{ x, y }]);
  for (let i = 1; i <= 5; i++) await touch('touchMove', [{ x: x + dx * i / 5, y }]);
  await touch('touchEnd', []);
  await cdp.detach();
  await page.waitForTimeout(250);
  await settle(page);
};
const open = async (browser, width = 375) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'ar-EG', hasTouch: true, viewport: { width, height: 812 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await instrument(page);
  await page.goto('/');
  await settle(page);
  return { ctx, page, errors };
};
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('ar: dir/lang, connexion en arabe, onglets et barre du haut inversés, swipe dans le sens de lecture, flèche retour, aucun débordement', async ({ browser, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [task('ترتيب السرير', 10, 5, { done: true }), task('سقي النباتات', 5, 2)];
  }, { lang: 'ar' });
  const { ctx, page, errors } = await open(browser);
  expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual(['ar', 'rtl']);
  await expect(page.getByRole('button', { name: 'تسجيل الدخول' })).toBeVisible();
  await page.locator('#au-email').fill(f.email);
  await page.locator('#au-pass').fill(f.password);
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  await settle(page);
  const pos = await page.evaluate(() => {
    const navs = [...document.querySelectorAll('#nav button')].map(b => b.getBoundingClientRect().left);
    return { title: document.querySelector('.topbar > span').getBoundingClientRect().left, logout: document.getElementById('logout-btn').getBoundingClientRect().left, first: navs[0], last: navs.at(-1) };
  });
  expect(pos.title).toBeGreaterThan(pos.logout);   // titre à droite
  expect(pos.first).toBeGreaterThan(pos.last);     // premier onglet (À valider) à droite
  await expect(page.locator('nav button[data-tab="taches"]')).toContainText('المهام');

  // swipe entre enfants: geste vers la droite = enfant suivant, vers la gauche = précédent
  await nav(page, 'taches');
  const kid = page.locator('#main input[name=child]:checked');
  await expect(kid).toHaveValue('0');
  await swipe(page, '#main h2', 150);
  await expect(kid).toHaveValue('1');
  await swipe(page, '#main h2', -150);
  await expect(kid).toHaveValue('0');

  // flèche « retour » des Réglages retournée (pointe vers la droite)
  await nav(page, 'reglages');
  await page.locator('[data-action="settings-open"][data-section="levels"]').click();
  await settle(page);
  expect(await page.locator('[data-action="settings-back"] .rtl-flip').evaluate(e => getComputedStyle(e).transform)).toMatch(/^matrix\(-1/);
  await expect(page.locator('#main')).toContainText('المستوى 1');

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const id of ['inbox', 'taches', 'sanctions', 'stats', 'reglages']) {
      await nav(page, id);
      expect(await noOverflow(page), `${id} à ${width}px`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
  await ctx.close();
});

test('ar: enfant — barres de niveau et de mission remplies depuis la droite, « +10 XP » lisible, nom latin isolé', async ({ browser, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].xp = 130;
    fam.children[0].tasks = [task('ترتيب السرير', 10, 5, { done: true }), task('سقي النباتات', 5, 2)];
  }, { lang: 'ar' });
  expect((await api(request, 'setLanguage', { language: 'ar', childId: f.family.children[0].id }, f.token)).status).toBe(200);
  const { ctx, page, errors } = await open(browser);
  await page.getByRole('button', { name: '🎮 طفل' }).first().click();
  await page.locator('#ec-famname').fill(f.familyName);
  await page.locator('#ec-name').fill('Emma');
  await page.locator('#ec-pin').fill('1234');
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page.locator('#main')).toContainText('Emma');
  await settle(page);
  // barres: le remplissage colle au bord droit de son rail
  const bars = await page.evaluate(() => [...document.querySelectorAll('#main div[style*="overflow:hidden"] > div[style*="width:"]')].slice(0, 2).map(i => {
    const r = i.getBoundingClientRect(), p = i.parentElement.getBoundingClientRect();
    return { right: Math.abs(r.right - p.right) < 1, left: r.left - p.left > 1 };
  }));
  expect(bars).toEqual([{ right: true, left: true }, { right: true, left: true }]);
  // nombres signés: bloc ltr, le signe reste à gauche du nombre
  const loot = page.locator('#main .tag[dir="ltr"]').first();
  await expect(loot).toHaveText(/^\+\d+ XP$/);
  // nom latin interpolé dans une phrase arabe: isolé (FSI…PDI)
  expect(await page.evaluate(() => t('ui.lock.hello', { name: 'Emma' }))).toBe('مرحبًا ⁨Emma⁩!');
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const id of ['accueil', 'notes', 'recompenses']) {
      await nav(page, id);
      expect(await noOverflow(page), `enfant ${id} à ${width}px`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
  await ctx.close();
});
