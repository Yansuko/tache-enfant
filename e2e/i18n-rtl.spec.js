import { readFileSync } from 'node:fs';
import { test, expect, settings, settle, newFamily, instrument, tab, api, childLogin } from './helpers.js';

// Tâche 5 i18n: support droite-à-gauche. Une fausse langue `ar-test` (dir rtl) est ajoutée au registre AVANT le
// chargement de l'app (comme le ferait une vraie langue: entrée LOCALES + I18n.register), le reste retombe en fr.
// Tâche 3 (langues): le repli d'une langue partielle est désormais l'anglais; la fausse langue reprend donc le
// dictionnaire fr pour ses clés absentes (textes de référence des tests inchangés).
const fakeRtl = page => page.addInitScript(() => {
  let I;
  const AR = { 'ui.app.title': 'ديلي كيدز', 'ui.nav.quests': 'المهام', 'ui.common.back': '← رجوع' };
  Object.defineProperty(window, 'I18n', { configurable: true, get: () => I, set: v => {
    v.LOCALES['ar-test'] = { name: 'عربي تجريبي', dir: 'rtl', intl: 'ar' };
    v.register('ar-test', AR);
    const register = v.register;
    v.register = (code, d) => { register(code, d); if (code === 'fr') register('ar-test', { ...d, ...AR }); };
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

test('ar-test: nouveaux écrans (sections de Quêtes, groupes repliables, recherche, À valider filtré, enfant) sans débordement ni style physique, chevrons inversés', async ({ browser, request }) => {
  const T0 = Date.now();
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = ['Lit', 'Dents', 'Table', 'Chat', 'Plantes', 'Cartable', 'Gâteau', 'Garage'].map((name, i) => ({ id: `t${i}`, icon: '⭐', name, xp: 10, gold: 5,
      frequency: ['daily', 'weekly', 'monthly', 'unique'][i % 4], done: i === 0, completedAt: i === 0 ? T0 : null }));
    fam.taskRequests = [{ id: 'tr', child: 'Emma', taskIndex: 0, taskName: 'Lit', xp: 10, gold: 5, status: 'pending', submittedAt: T0 }];
    fam.proposals = [{ id: 'pq', child: 'Emma', name: 'Voiture', type: 'quest', status: 'pending' }, { id: 'pr', child: 'Emma', name: 'Piscine', cost: 60, type: 'reward', status: 'pending' }];
    fam.gradeRequests = [{ id: 'g1', child: 'Emma', subject: 'Maths', grade: '12', gold: 5, status: 'pending', submittedAt: T0 }];
    fam.requests = [{ child: 'Emma', name: 'Pizza', cost: 10, icon: '🍕', status: 'pending', submittedAt: T0 }];
  });
  expect((await api(request, 'setLanguage', { language: 'ar-test' }, f.token)).status).toBe(200);
  const { ctx, page, errors } = await open(browser);
  await login(page, f);
  const chev = sel => page.locator(sel).first().evaluate(e => getComputedStyle(e).transform);
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    await tab(page, 'المهام');
    for (const id of ['quests', 'templates', 'reminders', 'events']) {
      await page.locator(`[data-action="quest-section"][data-section="${id}"]`).click();
      await settle(page);
      expect(await noOverflow(page), `section ${id} à ${width}px`).toBe(true);
      expect(await physicalInline(page), `styles physiques ${id}`).toEqual([]);
    }
    await page.locator('[data-action="quest-section"][data-section="quests"]').click();
    await settle(page);
    // groupe replié (« Terminées », parent): chevron ▸ inversé (pointe vers la fin de ligne en rtl); déplié: tourné vers le bas
    const folded = '#main .quest-group-head[aria-expanded="false"] .chev';
    expect(await chev(folded)).toMatch(/^matrix\(-1/);
    await page.locator('#main .quest-group-head[aria-expanded="false"]').first().click();
    expect(await page.locator('#main .quest-group-head[aria-expanded="false"]').count()).toBe(0);
    expect(await chev('#main .quest-group-head[aria-expanded="true"] .chev')).toMatch(/^matrix\(0, 1, -1, 0/);   // rotate(90deg)
    await page.locator('[data-action="quest-add-toggle"]').click();
    await page.locator('#quest-search').fill('a');
    await settle(page);
    expect(await noOverflow(page), `recherche à ${width}px`).toBe(true);
    await page.screenshot({ path: `docs/ux-screenshots/rtl-parent-quetes-${width}.png` });
    expect(await physicalInline(page)).toEqual([]);
    await page.locator('[data-action="quest-search-clear"]').click();
    await page.locator('[data-action="quest-add-toggle"]').click();
    await page.locator('#main .quest-group-head[data-freq="done"]').click();   // replié à nouveau (état parent par défaut)
    await tab(page, 'À valider');
    for (const who of ['Emma', 'Lucas']) {
      await page.locator('.inbox-chip', { hasText: who }).click();
      await settle(page);
      expect(await noOverflow(page), `À valider ${who} à ${width}px`).toBe(true);
      await page.screenshot({ path: `docs/ux-screenshots/rtl-parent-a-valider-${who}-${width}.png` });
      expect(await physicalInline(page)).toEqual([]);
    }
    await page.locator('.inbox-chip').first().click();
    await settle(page);
  }
  // enfant: mêmes groupes (« Terminées » dépliée jusqu'à 3), quête cochée, rien ne déborde
  // revue I3: un profil auto suit la langue du système (plus celle de l'appareil): Emma reçoit ar-test explicitement
  expect((await api(request, 'setLanguage', { language: 'ar-test', childId: f.family.children[0].id }, f.token)).status).toBe(200);
  const K = await open(browser);
  await childLogin(K.page, f);
  expect(await K.page.evaluate(() => document.documentElement.dir)).toBe('rtl');
  for (const width of [375, 320]) {
    await K.page.setViewportSize({ width, height: 812 });
    await K.page.locator('#main [data-action="toggle-task"]').first().click();
    await settle(K.page);
    await expect(K.page.locator('#main .quest-group[data-freq="done"] .quest-group-head')).toHaveAttribute('aria-expanded', 'true');
    expect(await noOverflow(K.page), `enfant à ${width}px`).toBe(true);
    await K.page.locator('#main .quest-group').first().evaluate(e => e.scrollIntoView());
    await K.page.screenshot({ path: `docs/ux-screenshots/rtl-enfant-quetes-${width}.png` });
    expect(await physicalInline(K.page)).toEqual([]);
  }
  expect(K.errors).toEqual([]);
  await K.ctx.close();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('ar-test: chevron des rubriques de Réglages miroité une seule fois (Unicode), flèche retour inversée par CSS', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect((await api(request, 'setLanguage', { language: 'ar-test' }, f.token)).status).toBe(200);
  const { ctx, page, errors } = await open(browser);
  await login(page, f);
  await settings(page);
  // « › » est un caractère miroité par l'algorithme bidi: un scaleX(-1) en plus le remettrait dans le sens ltr
  const chev = page.locator('.settings-item > span[aria-hidden="true"]').first();
  await expect(chev).toHaveText('›');
  expect(await chev.evaluate(e => getComputedStyle(e).transform)).toBe('none');
  expect(await chev.evaluate(e => getComputedStyle(e).direction)).toBe('rtl');
  await settings(page, 'Compte');
  expect(await page.locator('[data-action="settings-back"] .rtl-flip').evaluate(e => getComputedStyle(e).transform)).toMatch(/^matrix\(-1/);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('ar-test: swipe dans le sens de lecture (geste vers la gauche = enfant précédent) et animation inversée', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect((await api(request, 'setLanguage', { language: 'ar-test' }, f.token)).status).toBe(200);   // revue I3: profil auto = système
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
