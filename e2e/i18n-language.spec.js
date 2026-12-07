import { test, expect, settings, settle, newFamily, api, instrument, parentLogin, childLogin, tab, syncCycle, addQuestForm } from './helpers.js';

// Tâche 5 i18n: menu « Apparence et langue ». Langue du profil (compte parent, enfant) enregistrée par setLanguage,
// appliquée sans rechargement (<html lang/dir>, titre, textes), recopiée sur l'appareil (dk-lang), relue à la connexion
// et à la synchro (le profil gagne; profil sans langue → langue de l'appareil, jamais celle du profil précédent).
// Tâche 3 (langues): les nouveaux profils sont en « auto » (langue du système, option « Automatique » en tête de liste);
// la langue de l'appareil n'est plus enregistrée comme choix explicite (le serveur note detectedLanguage).
const BASE = 'http://localhost:3100';
const mk = async (browser, opts = {}) => {
  const ctx = await browser.newContext({ baseURL: BASE, locale: 'fr-FR', ...opts });
  const page = await ctx.newPage();
  await page.clock.install();
  return { ctx, page };
};
const html = page => page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir, title: document.title }));
const stored = page => page.evaluate(() => localStorage.getItem('dk-lang'));
const account = async (request, f) => (await api(request, 'me', {}, f.token)).body.me.language;
const kid = async (request, f, name) => (await api(request, 'me', {}, f.token)).body.families[0].children.find(c => c.name === name).language;
const langSelect = scope => scope.locator('select[data-ap-lang]');

test.beforeEach(async ({ page }) => { await page.clock.install(); });

test('parent: bascule fr ↔ en sans rechargement, enregistrée sur le compte et synchronisée sur un autre appareil', async ({ page, browser, request }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const f = await newFamily(request);
  await parentLogin(page, f);
  const B = await mk(browser);
  await parentLogin(B.page, f);

  await settings(page, 'Apparence et langue');
  await expect(page.locator('#main')).toContainText('🎨 Apparence et langue');
  const sel = langSelect(page.locator('#ap-self'));
  await expect(sel.locator('option')).toHaveText(['Automatique (langue du système)', 'Français', 'English', 'Español', 'العربية', 'Deutsch', 'Italiano', 'Português']);   // noms natifs du registre
  await expect(sel).toHaveValue('auto');   // profil auto: français du système
  await page.evaluate(() => { window.__noReload = 1; });

  await sel.selectOption('en');
  await settle(page);
  expect(await page.evaluate(() => window.__noReload)).toBe(1);             // pas de rechargement
  expect(await html(page)).toEqual({ lang: 'en', dir: 'ltr', title: 'DailyKids Quest IV' });
  await expect(page.locator('nav')).toContainText('Settings');
  await expect(page.locator('#main')).toContainText('🎨 Appearance & language');
  await expect(langSelect(page.locator('#ap-self'))).toHaveValue('en');
  expect(await stored(page)).toBe('en');
  expect(await account(request, f)).toBe('en');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // autre appareil: pris en compte à la synchronisation
  expect((await html(B.page)).lang).toBe('fr');
  await syncCycle(B.page);
  await expect.poll(async () => (await html(B.page)).lang).toBe('en');
  await expect(B.page.locator('nav')).toContainText('Quests');
  expect(await stored(B.page)).toBe('en');

  // retour au français, toujours sans rechargement
  await langSelect(page.locator('#ap-self')).selectOption('fr');
  await settle(page);
  expect(await page.evaluate(() => window.__noReload)).toBe(1);
  expect(await html(page)).toEqual({ lang: 'fr', dir: 'ltr', title: 'DailyKids Quest IV' });
  await expect(page.locator('nav')).toContainText('Réglages');
  expect(await account(request, f)).toBe('fr');

  // rechargement sans copie locale: le profil du serveur est relu
  await langSelect(page.locator('#ap-self')).selectOption('en');
  await settle(page);
  await page.evaluate(() => localStorage.removeItem('dk-lang'));
  await page.reload();
  await page.locator('#pu-pass').fill(f.password);
  await page.locator('[data-action="unlockParent"]').click();
  await settle(page);
  await expect.poll(async () => (await html(page)).lang).toBe('en');
  await B.ctx.close();
});

test('détection initiale: navigateur en-GB → interface anglaise avant connexion', async ({ browser }) => {
  const C = await mk(browser, { locale: 'en-GB' });
  await instrument(C.page);
  await C.page.goto('/');
  await expect(C.page.getByRole('button', { name: 'Log in' })).toBeVisible();
  expect(await html(C.page)).toMatchObject({ lang: 'en', dir: 'ltr' });
  await C.ctx.close();
});

test('connexion: le profil gagne sur l\'appareil; profil sans langue → langue de l\'appareil, pas celle du profil précédent', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect((await api(request, 'setLanguage', { language: 'fr' }, f.token)).status).toBe(200);
  const C = await mk(browser, { locale: 'en-GB' });
  await instrument(C.page);
  await C.page.goto('/');
  await expect(C.page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await C.page.locator('#au-email').fill(f.email);
  await C.page.locator('#au-pass').fill(f.password);
  await C.page.getByRole('button', { name: 'Log in' }).click();
  await settle(C.page);
  await expect.poll(async () => (await html(C.page)).lang).toBe('fr');       // profil du parent: fr
  await expect(C.page.locator('nav')).toContainText('Réglages');
  expect(await stored(C.page)).toBe('fr');

  await C.page.locator('[data-action="logout"]').first().click();
  await settle(C.page);
  await C.page.getByRole('button', { name: /Enfant/ }).first().click();
  await C.page.locator('#ec-famname').fill(f.familyName);
  await C.page.locator('#ec-name').fill('Lucas');
  await C.page.locator('#ec-pin').fill('4321');
  await C.page.locator('[data-action="unlock-child-direct"]').click();
  await settle(C.page);
  await expect.poll(async () => (await html(C.page)).lang).toBe('en');       // Lucas n'a pas de langue: celle de l'appareil
  await expect(C.page.locator('#main')).toContainText('Lucas');
  await expect(C.page.locator('nav')).toContainText('Quests');
  await C.ctx.close();
});

test('enfant: règle sa langue sans toucher à celle du parent', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const f = await newFamily(request);
  await childLogin(page, f);
  await page.getByRole('button', { name: /Apparence et langue/ }).click();
  await langSelect(page.locator('#ap-self')).selectOption('en');
  await settle(page);
  expect((await html(page)).lang).toBe('en');
  await expect(page.locator('nav')).toContainText('Quests');
  expect(await kid(request, f, 'Emma')).toBe('en');
  expect(await kid(request, f, 'Lucas')).toBe('auto');
  expect(await account(request, f)).toBe('auto');
  // une synchro de l'enfant (saveFamily) ne l'efface pas
  await syncCycle(page);
  expect(await kid(request, f, 'Emma')).toBe('en');
  expect((await html(page)).lang).toBe('en');
});

test('parent: règle la langue d\'un enfant sans changer la sienne; l\'enfant la retrouve à la connexion', async ({ page, browser, request }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page, 'Enfants');
  await page.getByRole('button', { name: 'Apparence de Lucas' }).click();
  const box = page.locator(`[data-ap="${f.family.children[1].id}"]`);
  await langSelect(box).selectOption('en');
  await settle(page);
  await expect(langSelect(box)).toHaveValue('en');
  expect((await html(page)).lang).toBe('fr');                              // le parent garde la sienne
  expect(await kid(request, f, 'Lucas')).toBe('en');
  expect(await account(request, f)).toBe('auto');                          // la sienne: auto (langue de l'appareil détectée)
  expect((await api(request, 'me', {}, f.token)).body.me.detectedLanguage).toBe('fr');
  await page.getByRole('button', { name: 'Enregistrer les enfants' }).click();
  await settle(page);
  expect(await kid(request, f, 'Lucas')).toBe('en');

  const C = await mk(browser);
  await childLogin(C.page, f, 'Lucas', '4321');
  await expect.poll(async () => (await html(C.page)).lang).toBe('en');
  expect(await stored(C.page)).toBe('en');
  await C.ctx.close();
});

test('inscription en anglais (en-GB): compte en auto, anglais retenu comme langue détectée', async ({ browser, request }) => {
  const C = await mk(browser, { locale: 'en-GB' });
  await instrument(C.page);
  await C.page.goto('/');
  await C.page.getByRole('button', { name: 'Create a new account' }).click();
  const email = `lang-${Date.now()}@test.com`;
  await C.page.locator('#au-name').fill('Dad');
  await C.page.locator('#au-email').fill(email);
  await C.page.locator('#au-pass').fill('test123');
  await C.page.locator('#au-fam').fill(`Smiths${Date.now() % 100000}`);
  await C.page.getByRole('button', { name: 'Create my account' }).click();
  await expect(C.page.locator('.topbar')).toContainText('Smiths');
  await settle(C.page);
  const token = (await api(request, 'login', { email, password: 'test123' })).body.token;
  expect((await api(request, 'me', {}, token)).body.me).toMatchObject({ language: 'auto', detectedLanguage: 'en' });
  await C.ctx.close();
});

test('compte en auto: la langue de l\'appareil n\'est pas enregistrée comme choix (detectedLanguage seulement); une langue explicite n\'est jamais écrasée', async ({ browser, request }) => {
  const f = await newFamily(request);
  expect(await account(request, f)).toBe('auto');
  const C = await mk(browser, { locale: 'en-GB' });
  const calls = [];
  C.page.on('request', r => { if (r.url().endsWith('/api') && r.postDataJSON()?.action === 'setLanguage') calls.push(r.postDataJSON()); });
  await instrument(C.page);
  await C.page.goto('/');
  await C.page.locator('#au-email').fill(f.email);
  await C.page.locator('#au-pass').fill(f.password);
  await C.page.getByRole('button', { name: 'Log in' }).click();
  await settle(C.page);
  await syncCycle(C.page);
  await expect.poll(async () => (await api(request, 'me', {}, f.token)).body.me.detectedLanguage).toBe('en');
  expect(calls).toEqual([]);
  expect(await account(request, f)).toBe('auto');
  expect((await html(C.page)).lang).toBe('en');
  // langue explicite: jamais écrasée par celle d'un autre appareil
  expect((await api(request, 'setLanguage', { language: 'en' }, f.token)).status).toBe(200);
  const D = await mk(browser, { locale: 'fr-FR' });
  await parentLogin(D.page, f);
  await syncCycle(D.page);
  expect(await account(request, f)).toBe('en');
  expect((await html(D.page)).lang).toBe('en');
  await C.ctx.close(); await D.ctx.close();
});

test('langue changée sur un autre appareil pendant une saisie: saisie conservée, lang/dir appliqués, rendu à la fin de la saisie', async ({ page, browser, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  const B = await mk(browser);
  await parentLogin(B.page, f);
  await addQuestForm(B.page);
  await B.page.locator('#new-task-name').fill('Laver le chien');   // saisie en cours (champ focalisé)
  expect((await api(request, 'setLanguage', { language: 'en' }, f.token)).status).toBe(200);
  await syncCycle(B.page);
  expect((await html(B.page)).lang).toBe('en');
  await expect(B.page.locator('#new-task-name')).toHaveValue('Laver le chien');
  await expect(B.page.locator('#new-task-name')).toBeFocused();
  await expect(B.page.locator('nav')).toContainText('Quêtes');               // rendu différé
  await B.page.locator('#new-task-name').fill('');
  await B.page.locator('#new-task-name').blur();                             // fin de la saisie
  await expect(B.page.locator('nav')).toContainText('Quests');
  await B.ctx.close();
});

