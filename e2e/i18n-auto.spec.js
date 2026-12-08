import { test, expect, settings, settle, newFamily, api, instrument, syncCycle } from './helpers.js';

// Tâche 3 (langues): langue du système par défaut. navigator.languages est remplacé avant le chargement par une liste
// modifiable (window.__langs) pour simuler un changement de langue du système (événement languagechange).
const BASE = 'http://localhost:3100';
const open = async (browser, langs, opts = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, locale: 'fr-FR', viewport: { width: 375, height: 812 }, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(l => {
    if (!window.__langs) window.__langs = l;
    Object.defineProperty(Navigator.prototype, 'languages', { configurable: true, get: () => window.__langs });
    Object.defineProperty(Navigator.prototype, 'language', { configurable: true, get: () => window.__langs[0] });
  }, langs);
  await page.clock.install();
  await instrument(page);
  const headers = [];
  page.on('request', r => { if (r.url().endsWith('/api')) headers.push(r.headers()); });
  await page.goto('/');
  await settle(page);
  return { ctx, page, errors, headers };
};
const html = page => page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir }));
const systemTo = async (page, langs) => {
  await page.evaluate(l => { window.__langs = l; window.dispatchEvent(new Event('languagechange')); }, langs);
  await settle(page);
};
const login = async (page, f) => {
  await page.locator('#au-email').fill(f.email);
  await page.locator('#au-pass').fill(f.password);
  await page.locator('[data-action="login"]').click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  await settle(page);
};
const meOf = async (request, f) => (await api(request, 'me', {}, f.token)).body.me;
const langSelect = page => page.locator('#ap-self select[data-ap-lang]');

test('détection: première langue gérée dans l\'ordre (variantes régionales), sinon anglais', async ({ browser }) => {
  for (const [langs, lang, dir] of [[['zh-Hant', 'pt-BR', 'fr'], 'pt', 'ltr'], [['ar-EG'], 'ar', 'rtl'], [['nl', 'ja'], 'en', 'ltr'], [['es-MX', 'en'], 'es', 'ltr']]) {
    const { ctx, page, errors } = await open(browser, langs);
    expect(await html(page), langs.join()).toEqual({ lang, dir });
    expect(errors).toEqual([]);
    await ctx.close();
  }
});

test('avant connexion: languagechange appliqué en direct sans rechargement; dk-lang explicite l\'emporte, « auto » suit le système', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, ['fr-FR']);
  await page.evaluate(() => { window.__noReload = 1; });
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await systemTo(page, ['en-US', 'fr']);
  expect((await html(page)).lang).toBe('en');
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await systemTo(page, ['ar-EG']);
  expect(await html(page)).toEqual({ lang: 'ar', dir: 'rtl' });
  expect(await page.evaluate(() => window.__noReload)).toBe(1);
  await page.evaluate(() => localStorage.setItem('dk-lang', 'fr'));
  await systemTo(page, ['de-DE']);
  expect((await html(page)).lang).toBe('fr');                    // choix explicite de l'appareil
  await page.evaluate(() => localStorage.setItem('dk-lang', 'auto'));
  await systemTo(page, ['it-IT']);
  expect((await html(page)).lang).toBe('it');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('profil auto: option Automatique en tête et sélectionnée, suit le système (languagechange, retour au premier plan), langue détectée envoyée au serveur', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect((await meOf(request, f)).language).toBe('auto');
  const { ctx, page, errors, headers } = await open(browser, ['fr-FR']);
  await login(page, f);
  await settings(page, 'Apparence et langue');
  const sel = langSelect(page);
  await expect(sel.locator('option')).toHaveText(['Automatique (langue du système)', 'Français', 'English', 'Español', 'العربية', 'Deutsch', 'Italiano', 'Português']);
  await expect(sel).toHaveValue('auto');
  expect(headers.some(h => h['x-lang-system'] === 'fr')).toBe(true);
  expect((await meOf(request, f)).detectedLanguage).toBe('fr');

  await systemTo(page, ['en-GB']);
  expect((await html(page)).lang).toBe('en');
  await expect(page.locator('nav')).toContainText('Settings');
  await expect(langSelect(page).locator('option').first()).toHaveText('Automatic (system language)');
  await syncCycle(page);
  expect((await meOf(request, f)).detectedLanguage).toBe('en');
  expect((await meOf(request, f)).language).toBe('auto');        // aucune langue explicite écrite

  // retour au premier plan: la langue du système est relue
  await page.evaluate(() => {
    window.__langs = ['de-AT'];
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await settle(page);
  expect((await html(page)).lang).toBe('de');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('choix explicite: l\'emporte sur le système; « Automatique » permet d\'y revenir', async ({ browser, request }) => {
  const f = await newFamily(request);
  const { ctx, page, errors } = await open(browser, ['fr-FR']);
  await login(page, f);
  await settings(page, 'Apparence et langue');
  await langSelect(page).selectOption('en');
  await settle(page);
  expect((await meOf(request, f)).language).toBe('en');
  await systemTo(page, ['es-ES']);
  expect((await html(page)).lang).toBe('en');
  await expect(langSelect(page)).toHaveValue('en');
  await langSelect(page).selectOption('auto');
  await settle(page);
  expect((await html(page)).lang).toBe('es');
  expect((await meOf(request, f)).language).toBe('auto');
  expect(await page.evaluate(() => localStorage.getItem('dk-lang'))).toBe('auto');
  await expect(langSelect(page)).toHaveValue('auto');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('profil existant avec une langue enregistrée: conservée (explicite), le système ne la change pas', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect((await api(request, 'setLanguage', { language: 'fr' }, f.token)).status).toBe(200);
  const { ctx, page, errors } = await open(browser, ['en-GB']);
  await login(page, f);
  expect((await html(page)).lang).toBe('fr');
  await settings(page, 'Apparence et langue');
  await expect(langSelect(page)).toHaveValue('fr');
  await systemTo(page, ['de-DE']);
  expect((await html(page)).lang).toBe('fr');
  expect((await meOf(request, f)).language).toBe('fr');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('appareil partagé: profil enfant auto suit le système, celui du parent (explicite) garde sa langue', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect((await api(request, 'setLanguage', { language: 'en' }, f.token)).status).toBe(200);
  const { ctx, page, errors } = await open(browser, ['it-IT', 'fr']);
  await login(page, f);
  expect((await html(page)).lang).toBe('en');
  await page.locator('[data-action="logout"]').first().click();
  await settle(page);
  await page.getByRole('button', { name: /Enfant|Child|Bambino/ }).first().click();
  await page.locator('#ec-famname').fill(f.familyName);
  await page.locator('#ec-name').fill('Lucas');
  await page.locator('#ec-pin').fill('4321');
  await page.locator('[data-action="unlock-child-direct"]').click();
  await settle(page);
  await expect.poll(async () => (await html(page)).lang).toBe('it');
  const lucas = (await api(request, 'me', {}, f.token)).body.families[0].children.find(c => c.name === 'Lucas');
  expect(lucas).toMatchObject({ language: 'auto', detectedLanguage: 'it' });
  expect((await meOf(request, f)).language).toBe('en');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('arabe: police de repli avec glyphes arabes sur les titres et le texte', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, ['ar']);
  expect(await html(page)).toEqual({ lang: 'ar', dir: 'rtl' });
  const fonts = await page.evaluate(() => [getComputedStyle(document.body).fontFamily, getComputedStyle(document.querySelector('h1, h2, .brand, button') || document.body).fontFamily]);
  for (const ff of fonts) expect(ff).toContain('Noto Sans Arabic');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-heading'))).toContain('Noto Sans Arabic');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('revue I3/I1: profil auto = langue du système (ancienne clé dk-lang-device ignorée et supprimée); X-Lang-System envoyé une fois puis à chaque changement, cohérent avec l\'interface', async ({ browser, request }) => {
  const f = await newFamily(request);
  const ctx = await browser.newContext({ baseURL: BASE, locale: 'fr-FR', viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    if (!window.__langs) window.__langs = ['fr-FR'];
    Object.defineProperty(Navigator.prototype, 'languages', { configurable: true, get: () => window.__langs });
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', 1); localStorage.setItem('dk-lang-device', 'en'); }
  });
  await page.clock.install();
  await instrument(page);
  const sys = [];
  page.on('request', r => { if (r.url().endsWith('/api')) sys.push([r.postDataJSON()?.action, r.headers()['x-lang-system']]); });
  await page.goto('/');
  await settle(page);
  await login(page, f);
  expect((await html(page)).lang).toBe('fr');                       // système fr, pas l'ancienne langue de l'appareil
  expect(await page.evaluate(() => localStorage.getItem('dk-lang-device'))).toBeNull();
  expect((await meOf(request, f)).detectedLanguage).toBe('fr');
  sys.length = 0;
  await syncCycle(page);
  await syncCycle(page);
  expect(sys.length).toBeGreaterThan(1);
  expect(sys.filter(([, h]) => h)).toEqual([]);                      // synchros: plus de langue du système renvoyée
  await systemTo(page, ['de-AT']);
  expect((await html(page)).lang).toBe('de');
  await syncCycle(page);
  expect(sys.filter(([, h]) => h).map(([, h]) => h)).toEqual(['de']); // une seule fois, la langue affichée
  expect((await meOf(request, f)).detectedLanguage).toBe('de');
  expect(errors).toEqual([]);
  await ctx.close();
});
