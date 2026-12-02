import { test, expect, settle, newFamily, instrument, task } from './helpers.js';

// Tâche 3 i18n: connexion, inscription, mot de passe oublié, déverrouillage parent, PIN et écrans enfant en anglais
// (contexte `en-GB`): aucun texte français visible (accents français, mots courants), y compris aria-label/title/placeholder,
// `<html lang="en">`; en `fr`, textes inchangés. Contenus saisis exclus: ils sont en anglais dans ce test.
const FR_CHARS = /[àâçéèêëîïôûùüÿœæ]/i;
const FR_WORDS = /\b(le|la|les|des|du|une|et|pour|avec|ton|ta|tes|mes|mon|aucun|aucune|enfant|quête|quêtes|boutique|salut|niveau|connexion|déconnexion|connecter|mot de passe|créer|crée|entre|envoyer|soumettre|valider|annuler|matière|famille|prénom|retour|oublié|souvenir|acheter|achats|idée|demande|commandé|manque|apparence|couleur|thème|coucher|soleil|clair|sombre|notifications? bloquées|reçois|activer|installer|déverrouiller|réinitialiser)\b/i;

const frenchIn = page => page.evaluate(([c, w]) => {
  const chars = new RegExp(c, 'i'), words = new RegExp(w, 'i');
  const texts = [document.title, ...document.body.innerText.split('\n')];
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    if (!el.getClientRects().length) continue;   // masqué
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (el.getAttribute(a)) texts.push(el.getAttribute(a));
  }
  const natives = Object.values(I18n.LOCALES).map(l => l.name);   // sélecteur de langue (tâche 5): noms natifs voulus
  return texts.map(s => s.trim()).filter(s => s && !natives.includes(s) && (chars.test(s) || words.test(s)));
}, [FR_CHARS.source, FR_WORDS.source]);

const noFrench = async (page, screen) => {
  await settle(page);
  expect(await frenchIn(page), `texte français sur l'écran ${screen}`).toEqual([]);
};

const english = async (browser, init) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'en-GB' });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { errors.push(`dialog: ${d.message()}`); d.dismiss(); });
  await instrument(page);
  return { ctx, page, errors };
};

const englishFamily = request => newFamily(request, fam => {
  fam.children[0].tasks = [task('Make the bed', 10, 5), task('Read a book', 20, 10, { frequency: 'weekly' })];
  fam.children[1].pin = null;
  fam.rewards = [
    { id: 'r-film', icon: '🎬', name: 'Movie night', cost: 50, lvl: 1 },
    { id: 'r-bike', icon: '🚲', name: 'New bike', cost: 500, lvl: 1 },
    { id: 'r-trip', icon: '🎡', name: 'Theme park', cost: 20, lvl: 4 },
  ];
  fam.requests = [{ id: 'q1', child: 'Emma', icon: '🎬', name: 'Movie night', cost: 50, status: 'approved' },
    { id: 'q2', child: 'Emma', icon: '🎬', name: 'Movie night', cost: 50, status: 'refused' }];
  fam.proposals = [{ child: 'Emma', name: 'Swimming', cost: 30, type: 'reward', status: 'pending' }];
  fam.gradeRequests = [
    { id: 'g1', child: 'Emma', subject: 'Maths', grade: '16/20', gold: 10, status: 'approved', submittedAt: Date.now() },
    { id: 'g2', child: 'Emma', subject: 'History', grade: '14', gold: 5, status: 'pending', submittedAt: Date.now() },
  ];
});

test('en-GB: connexion, inscription, mot de passe oublié et connexion enfant sans français', async ({ browser }) => {
  const { ctx, page, errors } = await english(browser);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await noFrench(page, 'connexion parent');

  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await noFrench(page, 'mot de passe oublié');
  await expect(page.getByRole('button', { name: /Back/ })).toBeVisible();
  await page.goto('/');

  await page.getByRole('button', { name: 'Create a new account' }).click();
  await noFrench(page, 'inscription');
  await page.locator('#au-name').fill('Dad');
  await page.locator('#au-email').fill(`i18n-${Date.now()}@test.com`);
  await page.locator('#au-pass').fill('test123');
  await page.locator('#au-fam').fill(`Smiths${Date.now() % 100000}`);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page.locator('.topbar')).toContainText('Smiths');
  await expect(page.locator('#logout-btn')).toHaveAttribute('title', 'Log out');

  // déconnexion → connexion enfant: erreur du serveur dans la langue de la requête (X-Lang)
  await page.locator('#logout-btn').click();
  await page.getByRole('button', { name: /Child/ }).first().click();
  await noFrench(page, 'connexion enfant');
  await page.locator('#ec-famname').fill('Nobody');
  await page.locator('#ec-name').fill('Nobody');
  await page.locator('#ec-pin').fill('1111');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('#main')).toContainText('PIN');
  await noFrench(page, 'connexion enfant (erreur)');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('en-GB: écrans enfant (Quêtes, Notes, Boutique, apparence) sans français', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors } = await english(browser);
  await page.goto('/');
  await page.getByRole('button', { name: /Child/ }).first().click();
  await page.locator('#ec-famname').fill(f.familyName);
  await page.locator('#ec-name').fill('Emma');
  await page.locator('#ec-pin').fill('1234');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('#main')).toContainText('Make the bed');
  await noFrench(page, 'Quêtes enfant');

  await page.getByRole('button', { name: /Appearance/ }).click();
  await noFrench(page, 'apparence enfant');
  await page.getByRole('button', { name: /Appearance/ }).click();

  await page.locator('nav button', { hasText: 'Grades' }).click();
  await noFrench(page, 'Notes enfant');
  await page.locator('#grade-subject').fill('Science');
  await page.locator('#grade-value').fill('wow');
  await page.locator('#grade-gold').fill('5');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('#grade-error')).toBeVisible();
  await noFrench(page, 'Notes enfant (erreur)');

  await page.locator('nav button', { hasText: 'Shop' }).click();
  await noFrench(page, 'Boutique enfant');
  await page.locator('.card', { hasText: 'Movie night' }).getByRole('button', { name: 'Buy' }).click();
  await expect(page.locator('.card', { hasText: 'Movie night' }).getByRole('button', { name: 'Ordered' })).toBeVisible();
  await noFrench(page, 'Boutique enfant (commande)');

  await page.locator('nav button', { hasText: 'Quests' }).click();
  await page.locator('#propose-quest-name').fill('Walk the dog');
  await page.getByRole('button', { name: 'Suggest to parents' }).click();
  await settle(page);
  await page.getByRole('button', { name: 'Suggest to parents' }).click();   // nom vide: alert traduite
  await settle(page);
  expect(errors).toEqual(['dialog: Name required.']);
  await ctx.close();
});

test('en-GB: verrou enfant, création et saisie du PIN, déverrouillage parent sans français', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors } = await english(browser);
  await page.goto('/');
  await page.locator('#au-email').fill(f.email);
  await page.locator('#au-pass').fill(f.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  await settle(page);

  await page.locator('#role-seg label', { hasText: 'Child' }).click();
  await expect(page.getByRole('button', { name: 'Enter my PIN' })).toBeVisible();
  await noFrench(page, 'verrou enfant (PIN existant)');
  await page.getByRole('button', { name: 'Enter my PIN' }).click();
  await noFrench(page, 'saisie du PIN');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.locator('#child-select').selectOption({ label: 'Lucas' });
  await expect(page.getByRole('button', { name: 'Create my PIN' })).toBeVisible();
  await noFrench(page, 'verrou enfant (sans PIN)');
  await page.getByRole('button', { name: 'Create my PIN' }).click();
  await noFrench(page, 'création du PIN');
  await page.locator('#pin-input-1').fill('2468');
  await page.locator('#pin-input-2').fill('2468');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('#main')).toContainText('Lucas');
  await noFrench(page, 'Quêtes enfant (Lucas)');

  await page.locator('#role-seg label', { hasText: 'Parent' }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  await noFrench(page, 'déverrouillage parent');
  await page.locator('#pu-pass').fill('wrong-password');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#main')).toContainText('Incorrect password.');
  await noFrench(page, 'déverrouillage parent (erreur)');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('dk-lang enregistré l\'emporte sur la langue du navigateur', async ({ browser }) => {
  const { ctx, page } = await english(browser, () => localStorage.setItem('dk-lang', 'fr'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await ctx.close();
});

test('fr: textes inchangés (connexion, enfant)', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'fr-FR' });
  const page = await ctx.newPage();
  await instrument(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page).toHaveTitle('DailyKids Quest IV');
  for (const s of ['Espace parent', 'Connecte-toi pour gérer ta famille', 'Se souvenir de moi', 'Mot de passe oublié?', 'Créer un nouveau compte', 'Démo : parent@demo.fr / demo'])
    await expect(page.locator('#main')).toContainText(s);
  await expect(page.getByPlaceholder('parent@email.fr')).toBeVisible();
  await page.getByRole('button', { name: /Enfant/ }).first().click();
  for (const s of ['Espace enfant', 'Entre ton nom et le code PIN', 'Ton code PIN (4 chiffres)', 'Demande le code PIN a tes parents'])
    await expect(page.locator('#main')).toContainText(s);
  await page.locator('#ec-famname').fill(f.familyName);
  await page.locator('#ec-name').fill('Emma');
  await page.locator('#ec-pin').fill('1234');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.locator('#main')).toContainText('Salut 👋');
  await settle(page);
  for (const s of ['Mission du jour · 0/1', 'Quêtes du jour', 'Proposer aux parents'])
    await expect(page.locator('#main')).toContainText(s);
  await expect(page.locator('nav')).toHaveText(/Quêtes.*Notes.*Boutique/);
  await expect(page.locator('#logout-btn')).toHaveAttribute('title', 'Se déconnecter');
  await ctx.close();
});
