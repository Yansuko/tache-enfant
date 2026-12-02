import { readFileSync } from 'node:fs';
import { test, expect, settings, settle, newFamily, instrument, tab, api } from './helpers.js';

// Tâche 5 i18n: support droite-à-gauche. Une fausse langue `ar-test` (dir rtl) est ajoutée au registre AVANT le
// chargement de l'app (comme le ferait une vraie langue: entrée LOCALES + I18n.register), le reste retombe en fr.
const fakeRtl = page => page.addInitScript(() => {
  let I;
  Object.defineProperty(window, 'I18n', { configurable: true, get: () => I, set: v => {
    v.LOCALES['ar-test'] = { name: 'عربي تجريبي', dir: 'rtl', intl: 'ar' };
    v.register('ar-test', { 'ui.app.title': 'ديلي كيدز', 'ui.nav.quests': 'المهام', 'ui.common.back': '← رجوع' });
    I = v;
  } });
  if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', 1); localStorage.setItem('dk-lang', 'ar-test'); }
});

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

const open = async (browser, f, opts = {}) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'fr-FR', hasTouch: true, viewport: { width: 375, height: 812 }, ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__anims = [];
    const orig = Element.prototype.animate;
    Element.prototype.animate = function (frames, o) {
      if (this.id === 'main') window.__anims.push(frames[0].transform);
      return orig.call(this, frames, o);
    };
  });
  await fakeRtl(page);
  await instrument(page);
  await page.goto('/');
  await settle(page);
  return { ctx, page, errors };
};
const login = async (page, f) => {
  await page.locator('#au-email').fill(f.email);
  await page.locator('#au-pass').fill(f.password);
  await page.locator('[data-action="login"]').click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  await settle(page);
};
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
// styles en ligne physiques encore présents dans le DOM rendu
const physicalInline = page => page.evaluate(() => [...document.querySelectorAll('[style]')]
  .map(e => e.getAttribute('style')).filter(s => /(margin|padding|border)-(left|right)|text-align:\s*(left|right)|float:/.test(s)));

test('ar-test: <html dir=rtl>, titre et textes de la langue, repli fr pour le reste, flèche « Retour » inversée', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser);
  expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir, document.title])).toEqual(['ar-test', 'rtl', 'ديلي كيدز']);
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();       // repli fr
  await page.locator('[data-action="show-reset-password"]').click();
  await settle(page);
  const back = page.locator('[data-action="show-reset-password"]', { hasText: 'رجوع' });
  expect(await back.locator('.rtl-flip').evaluate(e => getComputedStyle(e).transform)).toMatch(/^matrix\(-1/);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('ar-test: mise en page inversée (topbar, navigation, tableaux), aucun style physique, aucun débordement à 320/375 px', async ({ browser, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [{ id: 't1', icon: '⭐', name: 'Lit', xp: 10, gold: 5, frequency: 'daily', done: true, completedAt: Date.now() }];
  });
  // profil en ar-test: la connexion de référence (fr) n'y enregistre pas sa langue (un profil gagne sur l'appareil)
  expect((await api(request, 'setLanguage', { language: 'ar-test' }, f.token)).status).toBe(200);
  const L = await (async () => {   // référence ltr (fr) pour comparer les positions
    const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'fr-FR', viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();
    await instrument(page);
    await page.goto('/');
    await login(page, f);
    return { ctx, page };
  })();
  const { ctx, page, errors } = await open(browser);
  await login(page, f);
  const pos = async p => p.evaluate(() => {
    const x = s => document.querySelector(s).getBoundingClientRect().left;
    const navs = [...document.querySelectorAll('#nav button')].map(b => b.getBoundingClientRect().left);
    return { title: x('.topbar > span'), logout: x('#logout-btn'), firstNav: navs[0], lastNav: navs[navs.length - 1] };
  });
  const ltr = await pos(L.page), rtl = await pos(page);
  expect(ltr.title).toBeLessThan(ltr.logout);
  expect(rtl.title).toBeGreaterThan(rtl.logout);
  expect(ltr.firstNav).toBeLessThan(ltr.lastNav);
  expect(rtl.firstNav).toBeGreaterThan(rtl.lastNav);
  await expect(page.locator('nav button[data-tab="taches"]')).toContainText('المهام');

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const name of ['À valider', 'المهام', 'Boutique', 'Statistiques', 'Réglages', 'Apparence', 'Notifications', 'Compte', 'Famille', 'Enfants', 'Barème']) {
      if (['À valider', 'المهام', 'Boutique', 'Statistiques'].includes(name)) await tab(page, name);
      else await settings(page, name === 'Réglages' ? undefined : name);
      if (name === 'Statistiques') await page.locator('[data-xs-tab="rewards"]').click();
      expect(await noOverflow(page), `débordement ${name} à ${width}px`).toBe(true);
      expect(await physicalInline(page), `styles physiques sur ${name}`).toEqual([]);
    }
    const back = page.locator('[data-action="settings-back"] .rtl-flip');   // flèche « retour » inversée
    expect(await back.evaluate(e => getComputedStyle(e).transform)).toMatch(/^matrix\(-1/);
  }
  // Statistiques: en-têtes de tableau alignés au début de ligne (à droite en rtl)
  await tab(page, 'Statistiques');
  const th = await page.locator('#chart-progression th').first().evaluate(e => getComputedStyle(e).textAlign);
  expect(th).toBe('start');

  // ordinateur: barre latérale à droite, bordure côté contenu (gauche)
  await page.setViewportSize({ width: 1200, height: 800 });
  const side = await page.evaluate(() => {
    const n = document.getElementById('nav'), m = document.getElementById('main');
    return { nav: n.getBoundingClientRect().left, main: m.getBoundingClientRect().left, bl: getComputedStyle(n).borderLeftWidth, br: getComputedStyle(n).borderRightWidth };
  });
  expect(side.nav).toBeGreaterThan(side.main);
  expect(side).toMatchObject({ bl: '1px', br: '0px' });
  expect(errors).toEqual([]);
  await ctx.close(); await L.ctx.close();
});

test('ar-test: swipe dans le sens de lecture (geste vers la gauche = enfant précédent) et animation inversée', async ({ browser, request }) => {
  const f = await newFamily(request);
  const { ctx, page, errors } = await open(browser);
  await login(page, f);
  await tab(page, 'المهام');
  const kid = page.locator('#main input[name=child]:checked');
  await expect(kid).toHaveValue('0');
  await swipe(page, '#main h2', -150);              // vers la gauche: précédent, déjà au premier
  await expect(kid).toHaveValue('0');
  await swipe(page, '#main h2', 150);               // vers la droite: suivant
  await expect(kid).toHaveValue('1');
  await swipe(page, '#main h2', -150);              // vers la gauche: précédent
  await expect(kid).toHaveValue('0');
  expect(await page.evaluate(() => window.__anims)).toEqual(['translateX(-40px)', 'translateX(40px)']);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('feuille de style et gabarits: propriétés logiques (aucune marge/bordure/alignement physique hors centrage des toasts)', () => {
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const bad = /(margin|padding|border)-(left|right)\b|text-align:\s*(left|right)|float:\s*(left|right)/g;
  expect(css.match(bad) || []).toEqual([]);
  expect(html.match(bad) || []).toEqual([]);
});
