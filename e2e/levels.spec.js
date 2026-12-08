import fs from 'node:fs';
import { test, expect, settings, newFamily, me, emma, api, parentLogin, childLogin, tab, settle, syncCycle, instrument, task } from './helpers.js';
import { contrastAudit, inputsAudit } from './audits.js';

// Niveaux réglables par enfant (tâche 2): rubrique Réglages « Niveaux », niveau effectif partout via Levels.
test.beforeEach(async ({ page }) => { await page.clock.install(); });

const BASE = 'http://localhost:3100';
const OUT = 'docs/ux-screenshots';
const rows = page => page.locator('.lv-row');
const cost = (page, i) => rows(page).nth(i).locator('input.lv-cost');
const saveBtn = page => page.getByRole('button', { name: 'Enregistrer les niveaux' });
const pickChild = (page, name) => page.locator('label.seg-opt', { hasText: name }).click();
const levelsOf = async (request, f, name) => (await me(request, f)).children.find(c => c.name === name).levelCosts;
const newPage = async (browser, opts = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, ...opts });
  const page = await ctx.newPage();
  await page.clock.install();
  return { ctx, page };
};
const homeBar = page => page.locator('#main').first();

test('génération départ + augmentation, édition libre, enregistrement: niveau et barre de l\'enfant; l\'autre enfant garde le défaut', async ({ page, browser, request }) => {
  const f = await newFamily(request, fam => { fam.children[0].xp = 250; fam.children[1].xp = 250; });
  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await expect(page.locator('#main h2')).toContainText('Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await expect(page.locator('#lv-status')).toContainText('100 XP par niveau');
  await expect(rows(page)).toHaveCount(1);                                   // défaut: 100 XP par niveau
  await expect(rows(page).first()).toContainText('Niveau 1 → 2');
  await expect(cost(page, 0)).toHaveValue('100');
  await expect(page.locator('#main')).toContainText('recalculé');            // aide sur l'effet

  await page.locator('#lv-start').fill('50');
  await page.locator('#lv-step').fill('25');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await settle(page);
  await expect(rows(page)).toHaveCount(20);
  await expect(cost(page, 0)).toHaveValue('50');
  await expect(cost(page, 2)).toHaveValue('100');
  await expect(rows(page).nth(2)).toContainText('Niveau 3 → 4');
  await expect(rows(page).nth(2).locator('.lv-cum')).toContainText('225');    // 50 + 75 + 100
  expect(await levelsOf(request, f, 'Emma')).toBeUndefined();               // « Appliquer » n'enregistre rien

  await cost(page, 2).fill('120');                                          // édition libre d'une ligne
  await expect(rows(page).nth(2).locator('.lv-cum')).toContainText('245');   // aperçu mis à jour à la saisie
  await page.getByRole('button', { name: '+ Ajouter un niveau' }).click();
  await expect(rows(page)).toHaveCount(21);
  await rows(page).nth(20).getByRole('button', { name: /Supprimer/ }).click();
  await expect(rows(page)).toHaveCount(20);
  await expect(cost(page, 2)).toHaveValue('120');                           // saisie conservée au re-rendu
  await saveBtn(page).click();
  await settle(page);
  await expect(page.locator('#lv-msg')).toContainText('Niveaux enregistrés');
  const saved = await levelsOf(request, f, 'Emma');
  expect(saved.slice(0, 4)).toEqual([50, 75, 120, 125]);
  expect(saved).toHaveLength(20);
  expect(await levelsOf(request, f, 'Lucas')).toBeUndefined();
  await expect(page.locator('#lv-status')).toContainText('propre à Emma');

  // carte enfant du parent: Emma 250 XP → seuils 50, 125, 245, 370 → niveau 4; Lucas: niveau 3
  await settings(page, 'Enfants');
  await expect(page.locator('#main .card', { hasText: 'Emma' }).first()).toContainText('Niv. 4 · 250 XP');
  await expect(page.locator('#main .card', { hasText: 'Lucas' }).first()).toContainText('Niv. 3 · 250 XP');

  const E = await newPage(browser);
  await childLogin(E.page, f);
  await expect(homeBar(E.page)).toContainText('Niveau 4');
  await expect(homeBar(E.page)).toContainText('5/125 XP');
  await E.ctx.close();
  const L = await newPage(browser);
  await childLogin(L.page, f, 'Lucas', '4321');
  await expect(homeBar(L.page)).toContainText('Niveau 3');
  await expect(homeBar(L.page)).toContainText('50/100 XP');
  await L.ctx.close();
});

test('déverrouillage d\'un article par le tableau, puis « Rétablir par défaut » le reverrouille', async ({ page, browser, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].xp = 150;
    fam.rewards = [{ id: 'r-velo', icon: '🚴', name: 'Vélo', cost: 10, lvl: 3 }];
  });
  const E = await newPage(browser);
  await childLogin(E.page, f);
  await tab(E.page, 'Boutique');
  await expect(E.page.locator('.shop-item', { hasText: 'Vélo' }).getByRole('button')).toHaveText('🔒 Niv. 3');   // niveau 2 par défaut

  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await cost(page, 0).fill('50');
  await saveBtn(page).click();
  await settle(page);
  expect(await levelsOf(request, f, 'Emma')).toEqual([50]);

  await syncCycle(E.page);                                                  // tableau reçu à la synchro
  await tab(E.page, 'Boutique');
  await expect(E.page.locator('.shop-item', { hasText: 'Vélo' }).getByRole('button')).toHaveText('Acheter');   // niveau 4

  await page.getByRole('button', { name: 'Rétablir par défaut' }).click();
  await settle(page);
  expect(await levelsOf(request, f, 'Emma')).toBeUndefined();
  await expect(rows(page)).toHaveCount(1);
  await expect(cost(page, 0)).toHaveValue('100');
  await expect(page.locator('#lv-status')).toContainText('100 XP par niveau');

  await syncCycle(E.page);
  await tab(E.page, 'Boutique');
  await expect(E.page.locator('.shop-item', { hasText: 'Vélo' }).getByRole('button')).toHaveText('🔒 Niv. 3');
  await E.ctx.close();
});

test('défaut de la famille (levelConfig admin) pris en compte; un tableau propre l\'emporte', async ({ page, browser, request }) => {
  const f = await newFamily(request, fam => { fam.children[0].xp = 250; fam.children[1].xp = 250; });
  const cfg = await api(request, 'updateLevelConfig', { adminKey: 'e2e-admin', familyId: f.family.id,
    levelConfig: { levels: [{ level: 1, xpRequired: 200 }, { level: 2, xpRequired: 400 }] } });
  expect(cfg.status).toBe(200);
  expect((await me(request, f)).levelDefault).toEqual([200, 200]);

  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Lucas');
  await settle(page);
  await expect(page.locator('#lv-status')).toContainText('défaut de la famille');
  await expect(rows(page)).toHaveCount(2);
  await expect(cost(page, 1)).toHaveValue('200');
  await cost(page, 0).fill('100');
  await cost(page, 1).fill('100');
  await saveBtn(page).click();
  await settle(page);

  const E = await newPage(browser);
  await childLogin(E.page, f);
  await expect(homeBar(E.page)).toContainText('Niveau 2');                  // 250 XP, 200 par niveau
  await expect(homeBar(E.page)).toContainText('50/200 XP');
  await E.ctx.close();
  const L = await newPage(browser);
  await childLogin(L.page, f, 'Lucas', '4321');
  await expect(homeBar(L.page)).toContainText('Niveau 3');                  // tableau propre: 100 par niveau
  await L.ctx.close();
});

test('validation: ligne vide ou hors bornes refusée avec message par ligne; erreur serveur affichée; 99 niveaux au plus', async ({ page, browser, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await page.getByRole('button', { name: '+ Ajouter un niveau' }).click();
  await page.getByRole('button', { name: '+ Ajouter un niveau' }).click();
  await cost(page, 1).fill('');
  await cost(page, 2).fill('100001');
  await saveBtn(page).click();
  await settle(page);
  await expect(page.locator('#lv-error')).toContainText('Niveau 2 → 3');
  await expect(page.locator('#lv-error')).toContainText('Niveau 3 → 4');
  await expect(page.locator('#lv-error')).not.toContainText('Niveau 1 → 2');
  await expect(cost(page, 1)).toHaveAttribute('aria-invalid', 'true');
  await expect(cost(page, 0)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(cost(page, 2)).toHaveValue('100001');                        // saisie conservée pour correction
  expect(await levelsOf(request, f, 'Emma')).toBeUndefined();

  await page.locator('#lv-start').fill('0');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await settle(page);
  await expect(page.locator('#lv-error')).toContainText('Départ');
  await expect(rows(page)).toHaveCount(3);                                  // tableau inchangé

  await cost(page, 1).fill('80');
  await cost(page, 2).fill('90');
  await page.route('**/api', async route => {
    if (route.request().postDataJSON()?.action === 'setLevelCosts') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Panne simulée' }) });
    return route.fallback();
  });
  await saveBtn(page).click();
  await settle(page);
  await expect(page.locator('#lv-error')).toContainText('Panne simulée');
  await expect(cost(page, 2)).toHaveValue('90');
  await page.unroute('**/api');

  // 99 niveaux: plus d'ajout possible
  expect((await api(request, 'setLevelCosts', { childId: emma(f.family).id, costs: Array(99).fill(10) }, f.token)).status).toBe(200);
  const P = await newPage(browser);
  await parentLogin(P.page, f);
  await settings(P.page, 'Niveaux');
  await pickChild(P.page, 'Emma');
  await settle(P.page);
  await expect(rows(P.page)).toHaveCount(99);
  await expect(P.page.getByRole('button', { name: '+ Ajouter un niveau' })).toBeDisabled();
  await P.ctx.close();
});

test('synchro entre deux appareils: tableau reçu par l\'autre parent et par l\'enfant (célébration du niveau), saisie en cours préservée', async ({ page, browser, request }) => {
  const f = await newFamily(request, fam => { fam.children[0].xp = 150; });
  const E = await newPage(browser);
  await childLogin(E.page, f);
  await expect(homeBar(E.page)).toContainText('Niveau 2');

  const B = await newPage(browser);                                          // second appareil parent, saisie en cours
  await parentLogin(B.page, f);
  await settings(B.page, 'Niveaux');
  await pickChild(B.page, 'Lucas');
  await settle(B.page);
  await cost(B.page, 0).fill('77');

  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await cost(page, 0).fill('30');
  await saveBtn(page).click();
  await settle(page);

  await syncCycle(B.page);
  await expect(cost(B.page, 0)).toHaveValue('77');                           // saisie préservée
  await pickChild(B.page, 'Emma');
  await settle(B.page);
  await expect(cost(B.page, 0)).toHaveValue('30');                           // tableau de l'autre appareil
  await pickChild(B.page, 'Lucas');
  await settle(B.page);
  await expect(cost(B.page, 0)).toHaveValue('77');                           // brouillon gardé par enfant

  // enfant: 150 XP avec 30 par niveau → niveau 6, célébré à la synchro
  await E.page.clock.runFor(11000); await settle(E.page);
  await expect(E.page.locator('.lvlup-badge')).toContainText('Niveau 6');
  await expect(homeBar(E.page)).toContainText('Niveau 6');
  await expect(homeBar(E.page)).toContainText('0/30 XP');
  await B.ctx.close(); await E.ctx.close();
});

for (const [lang, scheme] of [['fr', 'light'], ['fr', 'dark'], ['en', 'light'], ['en', 'dark']]) {
  test(`rubrique Niveaux à 320 et 375 px (${lang}, ${scheme}): champs ≥ 16 px, sans débordement, contraste`, async ({ browser, request }) => {
    const f = await newFamily(request, fam => { fam.children[0].xp = 120; fam.children[0].levelCosts = undefined; });
    expect((await api(request, 'setLevelCosts', { childId: emma(f.family).id, costs: [50, 75, 100, 125, 150] }, f.token)).status).toBe(200);
    const { ctx, page } = await newPage(browser, { locale: lang === 'en' ? 'en-GB' : 'fr-FR', colorScheme: scheme, viewport: { width: 375, height: 812 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await instrument(page);
    await page.goto('/');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill(f.password);
    await page.getByRole('button', { name: lang === 'en' ? 'Log in' : 'Se connecter' }).click();
    await expect(page.locator('.topbar')).toContainText('Fam');
    await settle(page);
    await settings(page, lang === 'en' ? 'Levels' : 'Niveaux');
    await pickChild(page, 'Emma');
    await settle(page);
    await expect(rows(page).first()).toContainText(lang === 'en' ? 'Level 1 → 2' : 'Niveau 1 → 2');
    await expect(page.locator('#main')).toContainText(lang === 'en' ? 'Save levels' : 'Enregistrer les niveaux');
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await settle(page);
      expect(await inputsAudit(page, `niveaux ${width}`, 'typique')).toEqual([]);
      expect(await contrastAudit(page, `niveaux ${width}`)).toEqual([]);
      fs.mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: `${OUT}/${lang}-niveaux-${scheme}-${width}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('RTL: flèche des lignes retournée, ligne en miroir, sans débordement', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await expect(rows(page).first().locator('.rtl-flip')).toHaveText('→');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  expect(await rows(page).first().locator('.rtl-flip').evaluate(el => getComputedStyle(el).transform)).toMatch(/^matrix\(-1,/);
  // ligne en miroir: le champ commence à droite, la suppression est à sa gauche
  const [field, del] = await Promise.all([cost(page, 0).boundingBox(), rows(page).first().locator('[data-action="lv-del"]').boundingBox()]);
  expect(del.x).toBeLessThan(field.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('revue (a)/(b): « Enregistrer » sans modification n\'enregistre pas le défaut comme tableau propre; aide sur le bonus de 50 🪙', async ({ page, request }) => {
  const f = await newFamily(request);
  const calls = [];
  page.on('request', r => { if (r.url().endsWith('/api') && r.postDataJSON()?.action === 'setLevelCosts') calls.push(r.postDataJSON()); });
  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await expect(page.locator('#main')).toContainText('Chaque niveau gagné rapporte 50 🪙.');
  await saveBtn(page).click();                                              // rien de modifié
  await settle(page);
  expect(calls).toEqual([]);
  expect(await levelsOf(request, f, 'Emma')).toBeUndefined();
  await expect(page.locator('#lv-status')).toContainText('100 XP par niveau');
  await cost(page, 0).fill('100');                                          // saisie identique à la valeur effective
  await saveBtn(page).click();
  await settle(page);
  expect(calls).toEqual([]);
  expect(await levelsOf(request, f, 'Emma')).toBeUndefined();
  await cost(page, 0).fill('80');                                           // vrai changement: enregistré
  await saveBtn(page).click();
  await settle(page);
  expect(await levelsOf(request, f, 'Emma')).toEqual([80]);
});

// ── Or au passage de niveau (levelGold): réglable par enfant, plafonné à 5 niveaux par gain d'XP ──
const goldField = page => page.locator('#lv-gold');
const pendingReq = (id, child, taskName, xp, gold) => ({ id, child, taskIndex: 0, taskName, xp, gold, status: 'pending', submittedAt: Date.now() });
const approveFor = async (page, name) => {
  await tab(page, 'À valider');
  await page.locator('.inbox-chip', { hasText: name }).click(); await settle(page);
  await page.getByRole('button', { name: 'Valider', exact: true }).first().click(); await settle(page);
};
const kidOf = async (request, f, name) => (await me(request, f)).children.find(c => c.name === name);

test('or par niveau: 200 🪙 et 10 XP par niveau → une quête de 100 XP rapporte 5 × 200 (plafond), pas 10 niveaux; enfant sans réglage garde 50; synchro', async ({ page, browser, request }) => {
  const f = await newFamily(request, fam => {
    for (const c of fam.children) c.tasks = [task('Ranger', 100, 5, { done: true }), task('Autre', 1, 1)];   // 2e quête: pas de bonus du jour
    fam.taskRequests = [pendingReq('tr-e', 'Emma', 'Ranger', 100, 5), pendingReq('tr-l', 'Lucas', 'Ranger', 100, 5)];
  });
  const calls = [];
  page.on('request', r => { if (r.url().endsWith('/api') && r.postDataJSON()?.action === 'setLevelCosts') calls.push(r.postDataJSON()); });
  const B = await newPage(browser);                                          // second appareil parent
  await parentLogin(B.page, f);
  await settings(B.page, 'Niveaux');
  await pickChild(B.page, 'Emma');
  await settle(B.page);
  await expect(goldField(B.page)).toHaveValue('50');

  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await expect(page.getByLabel('Or gagné à chaque niveau')).toHaveValue('50');
  await expect(page.locator('#main')).toContainText('0 = aucun bonus; au plus 5 niveaux récompensés à la fois.');
  await expect(page.locator('#main')).toContainText('Bonus maximal pour une quête: 250 🪙.');
  await goldField(page).fill('200');
  await saveBtn(page).click();                                               // or seul: le tableau n'est pas envoyé
  await settle(page);
  expect(calls.at(-1)).toMatchObject({ levelGold: 200 });
  expect('costs' in calls.at(-1)).toBe(false);
  await expect(page.locator('#lv-msg')).toContainText('Niveaux enregistrés');
  await expect(page.locator('#main')).toContainText('Chaque niveau gagné rapporte 200 🪙. Bonus maximal pour une quête: 1000 🪙.');
  await cost(page, 0).fill('10');
  await saveBtn(page).click();
  await settle(page);
  expect('levelGold' in calls.at(-1)).toBe(false);                           // tableau seul
  expect(await kidOf(request, f, 'Emma')).toMatchObject({ levelCosts: [10], levelGold: 200 });
  expect((await kidOf(request, f, 'Lucas')).levelGold).toBeUndefined();

  // le bouton radio de l'enfant garde le focus après le choix (saisie en cours: la synchro ne redessine pas); on le quitte
  await B.page.evaluate(() => document.activeElement?.blur());
  await syncCycle(B.page);
  await expect(goldField(B.page)).toHaveValue('200');
  await expect(B.page.locator('#main')).toContainText('rapporte 200 🪙');

  await approveFor(page, 'Emma');
  let e = await kidOf(request, f, 'Emma');
  expect([e.xp, e.gold]).toEqual([100, 100 + 5 + 5 * 200]);                  // niveau 1 → 11: 10 niveaux, 5 récompensés
  await approveFor(page, 'Lucas');
  const l = await kidOf(request, f, 'Lucas');
  expect([l.xp, l.gold]).toEqual([100, 0 + 5 + 50]);                         // défaut: 100 XP et 50 🪙 par niveau
  await syncCycle(page);
  e = await kidOf(request, f, 'Emma');
  expect(e.gold).toBe(1105);                                                 // stable après synchro
  await B.ctx.close();
});

test('or par niveau: 0 = aucun bonus, validation 0–1000, « Rétablir par défaut » remet 50 et le bonus revient', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [task('Ranger', 100, 5, { done: true }), task('Lire', 100, 5, { done: true }), task('Autre', 1, 1)];
    fam.taskRequests = [pendingReq('tr-1', 'Emma', 'Ranger', 100, 5)];
  });
  const calls = [];
  page.on('request', r => { if (r.url().endsWith('/api') && r.postDataJSON()?.action === 'setLevelCosts') calls.push(r.postDataJSON()); });
  await parentLogin(page, f);
  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  for (const v of ['1001', '-1', '', '2.5']) {
    await goldField(page).fill(v);
    await saveBtn(page).click();
    await settle(page);
    await expect(page.locator('#lv-error')).toContainText('Or gagné à chaque niveau: un nombre entier de 0 à 1 000.');
    await expect(goldField(page)).toHaveAttribute('aria-invalid', 'true');
  }
  expect(calls).toEqual([]);
  await goldField(page).fill('50');                                          // identique à la valeur effective: sans effet
  await saveBtn(page).click();
  await settle(page);
  expect(calls).toEqual([]);
  await goldField(page).fill('0');
  await saveBtn(page).click();
  await settle(page);
  expect((await kidOf(request, f, 'Emma')).levelGold).toBe(0);
  await expect(page.locator('#main')).toContainText('Aucun bonus d\'or au passage de niveau.');
  await approveFor(page, 'Emma');
  expect((await kidOf(request, f, 'Emma')).gold).toBe(105);                 // niveau 2 atteint, sans bonus

  await settings(page, 'Niveaux');
  await pickChild(page, 'Emma');
  await settle(page);
  await expect(goldField(page)).toHaveValue('0');
  await page.getByRole('button', { name: 'Rétablir par défaut' }).click();
  await settle(page);
  expect(calls.at(-1)).toMatchObject({ costs: null, levelGold: null });
  expect('levelGold' in await kidOf(request, f, 'Emma')).toBe(false);
  await expect(goldField(page)).toHaveValue('50');
  await expect(page.locator('#lv-msg')).toContainText('Réglages par défaut rétablis');
  await expect(page.locator('#main')).toContainText('Chaque niveau gagné rapporte 50 🪙.');

  // défaut 50 inchangé: second passage de niveau
  const fam = await me(request, f);
  fam.taskRequests = [...(fam.taskRequests || []), pendingReq('tr-2', 'Emma', 'Lire', 100, 5)];
  expect((await api(request, 'saveFamily', { family: fam }, f.token)).status).toBe(200);
  await syncCycle(page);
  await approveFor(page, 'Emma');
  expect((await kidOf(request, f, 'Emma')).gold).toBe(105 + 5 + 50);
});

for (const [lang, locale, label, help, bonus] of [
  ['en', 'en-GB', 'Gold earned per level', '0 = no bonus; at most 5 levels rewarded at once.', 'Each level gained earns 300 🪙. Maximum bonus for one quest: 1500 🪙.'],
  ['ar', 'ar', 'الذهب المكتسب عن كل مستوى', '0 = بلا مكافأة؛ تُكافأ 5 مستويات على الأكثر في المرة الواحدة.', 'كل مستوى جديد يمنح 300 🪙. أقصى مكافأة لمهمة واحدة: 1500 🪙.'],
]) {
  test(`or par niveau (${lang}): libellé, aide, valeur réglée; 320 px sans débordement, champs ≥ 16 px`, async ({ browser, request }) => {
    const f = await newFamily(request);
    expect((await api(request, 'setLevelCosts', { childId: emma(f.family).id, levelGold: 300 }, f.token)).status).toBe(200);
    const { ctx, page } = await newPage(browser, { locale, viewport: { width: 375, height: 812 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await instrument(page);
    await page.goto('/');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill(f.password);
    await page.getByRole('button', { name: lang === 'en' ? 'Log in' : 'تسجيل الدخول' }).click();
    await expect(page.locator('.topbar')).toContainText('Fam');
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(lang === 'ar' ? 'rtl' : 'ltr');
    await settings(page, lang === 'en' ? 'Levels' : 'المستويات');
    await pickChild(page, 'Emma');
    await settle(page);
    await expect(page.getByLabel(label)).toHaveValue('300');
    await expect(page.locator('#main')).toContainText(help);
    await expect(page.locator('#main')).toContainText(bonus);
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await settle(page);
      expect(await inputsAudit(page, `niveaux or ${lang} ${width}`, 'typique')).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
