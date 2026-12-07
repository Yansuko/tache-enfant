import { test, expect, settings, settle, newFamily, instrument, task, tab, api } from './helpers.js';

// Tâche 5 i18n: écrans parent Statistiques, Enfants et Famille en anglais (contexte `en-GB`, données anglaises):
// aucun texte français visible (accents, mots courants), y compris aria-label/title/placeholder, options de listes,
// tableaux et graphiques SVG (<title>, aria-label), alert/confirm/prompt. En `fr`, textes inchangés.
const FR_CHARS = /[àâçéèêëîïôûùüÿœæ]/i;
const FR_WORDS = /\b(le|la|les|des|du|une|et|pour|avec|aucun|aucune|enfant|enfants|famille|familles|quête|quêtes|tâche|tâches|niveau|niv|jour|semaine|mois|année|graphiques|cumul|meilleur|gagnés|tendance|moyenne|moyennes|matière|motif|récompenses|sanctions|achats|perdu|coût|fréquence|toutes|tous|chargement|ajouter|enregistrer|supprimer|retirer|inviter|gérer|propriétaire|invité|créer|nouvelle|nouveau|mot|passe|mettre|sécurité|appréciations|appréciation|libellés|valeur|défaut|connecté|recevoir|réinitialiser|voir|statistiques|apparence|langue|prénom|défini|sem|lun|mer|jeu|ven|sam|dim|janv|févr|avr|mai|juin|juil|août|déc)\b/i;

const frenchIn = page => page.evaluate(([c, w]) => {
  const chars = new RegExp(c, 'i'), words = new RegExp(w, 'i');
  const texts = [document.title, ...document.body.innerText.split('\n')];
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    if (!el.getClientRects().length) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (el.getAttribute(a)) texts.push(el.getAttribute(a));
  }
  for (const o of document.querySelectorAll('select option')) texts.push(o.textContent);
  for (const s of document.querySelectorAll('svg title, svg text')) texts.push(s.textContent);
  const natives = Object.values(I18n.LOCALES).map(l => l.name);   // sélecteur de langue: noms natifs (« Français »), voulus
  return texts.map(s => s.trim()).filter(s => s && !natives.includes(s) && (chars.test(s) || words.test(s)));
}, [FR_CHARS.source, FR_WORDS.source]);

const noFrench = async (page, screen) => {
  await settle(page);
  expect(await frenchIn(page), `texte français sur l'écran ${screen}`).toEqual([]);
};

const T = Date.now();
const englishFamily = request => newFamily(request, fam => {
  const [emma, lucas] = fam.children;
  emma.tasks = [task('Make the bed', 10, 5, { done: true, completedAt: T }), task('Read a book', 20, 10, { done: true, completedAt: T - 86400000 })];
  emma.sanctions = [{ motif: 'Rude words', gold: 5, date: new Date(T).toISOString(), at: T }];
  lucas.pin = null;
  fam.rewards = [{ id: 'r-film', icon: '🎬', name: 'Movie night', cost: 50, lvl: 1 }];
  fam.requests = [{ id: 'q1', child: 'Emma', icon: '🎬', name: 'Movie night', cost: 50, status: 'approved', approvedAt: T }];
  fam.sanctionsList = [{ name: 'Rude words', gold: 5 }];
  fam.questList = [];
  fam.gradeRequests = [
    { id: 'g1', child: 'Emma', subject: 'Maths', grade: '16/20', gold: 10, status: 'approved', submittedAt: T - 86400000, approvedAt: T - 86400000 },
    { id: 'g2', child: 'Emma', subject: 'History', grade: '12', gold: 5, status: 'approved', submittedAt: T, approvedAt: T },
  ];
});

const englishParent = async (browser, f) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'en-GB', viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();
  const errors = [], dialogs = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  await instrument(page);
  await page.goto('/');
  await page.locator('#au-email').fill(f.email);
  await page.locator('#au-pass').fill(f.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  await settle(page);
  return { ctx, page, errors, dialogs };
};
const dialogsInEnglish = dialogs => {
  for (const m of dialogs) { expect(m, 'dialogue en français').not.toMatch(FR_CHARS); expect(m, 'dialogue en français').not.toMatch(FR_WORDS); }
};

test('en-GB: Statistiques (périodes, graphiques, tableaux, notes/récompenses/sanctions, famille) sans français', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await tab(page, 'Stats');
  await expect(page.locator('#chart-tasks-per-day svg')).toBeVisible();
  await expect(page.locator('#main')).toContainText('Make the bed');
  await expect(page.locator('#xs-stats')).toContainText('Maths');
  await noFrench(page, 'Statistiques');
  for (const p of ['day', 'month', 'year', 'week']) {
    await page.locator(`[data-period="${p}"]`).click();
    await settle(page);
    await noFrench(page, `Statistiques (${p})`);
  }
  for (const id of ['rewards', 'sanctions', 'grades']) {
    await page.locator(`[data-xs-tab="${id}"]`).click();
    await noFrench(page, `Statistiques (${id})`);
  }
  await page.locator('#xs-family').check();
  await settle(page);
  await expect(page.locator('#xs-stats h2')).toContainText(/family/i);
  await noFrench(page, 'Statistiques (famille)');
  await page.locator('#stats-child-select').selectOption('1');
  await settle(page);
  await noFrench(page, 'Statistiques (Lucas)');
  dialogsInEnglish(dialogs);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('en-GB: Enfants (cartes, stats rapides, PIN, apparence et langue, ajout) sans français, dialogues anglais', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await settings(page, 'Children');
  await expect(page.locator('#qs-0')).toContainText('Movie night');
  await noFrench(page, 'Enfants');
  await page.getByRole('button', { name: /Lucas/ }).first().click();   // apparence et langue de Lucas
  await expect(page.locator(`[data-ap="${f.family.children[1].id}"] select[data-ap-lang]`)).toBeVisible();
  await noFrench(page, 'Enfants (apparence ouverte)');

  await page.locator('[data-action="add-child"]').click();             // prénom requis
  await page.locator('#new-child-name').fill('emma');
  await page.locator('[data-action="add-child"]').click();             // prénom en double
  await page.locator('[data-action="reset-child-pin"]').first().click();
  await page.locator('[data-action="del-child"]').first().click();
  await settle(page);
  expect(dialogs).toHaveLength(4);
  dialogsInEnglish(dialogs);
  await page.locator('#new-child-name').fill('Zoe');
  await page.locator('[data-action="add-child"]').click();
  await noFrench(page, 'Enfants (après ajout)');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('en-GB: Famille (compte, apparence et langue, familles, adultes, appréciations, sécurité) sans français, dialogues anglais', async ({ browser, request }) => {
  const f = await englishFamily(request);
  expect((await api(request, 'createFamily', { name: 'Holiday home' }, f.token)).status).toBe(200);
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await settings(page);
  await noFrench(page, 'Réglages');
  for (const r of ['Appearance', 'Notifications', 'Account']) { await settings(page, r); await noFrench(page, `Réglages > ${r}`); }
  await settings(page, 'Appearance');
  await expect(page.locator('#ap-self select[data-ap-lang]')).toHaveValue('auto');   // profil auto: anglais du système (tâche 3 langues)
  await settings(page, 'Grading scale');

  // tableau d'appréciations: ligne vide puis erreur de validation
  await page.locator('[data-action="add-scale-row"]').click();
  await settle(page);
  await page.locator('[data-action="save-scale"]').click();
  await expect(page.locator('#scale-error')).toBeVisible();
  await noFrench(page, 'Famille (erreur d\'appréciation)');
  await page.locator('.scale-row').last().locator('.scale-labels').fill('Great');
  await page.locator('.scale-row').last().locator('.scale-value').fill('25');
  await page.locator('[data-action="save-scale"]').click();
  await expect(page.locator('#scale-error')).toBeVisible();
  await noFrench(page, 'Famille (valeur hors barème)');
  await page.locator('[data-action="reset-scale"]').click();
  await settle(page);

  // inviter puis retirer un adulte, supprimer une famille (confirmations refusées)
  await settings(page, 'Family');
  await expect(page.locator('#main')).toContainText('Holiday home');
  await noFrench(page, 'Famille');
  await page.locator('#invite-email').fill('partner@example.com');
  await page.locator('[data-action="invite-adult"]').click();
  await settle(page);
  await expect(page.locator('#main')).toContainText('partner@example.com');
  await noFrench(page, 'Famille (adulte invité)');
  await page.locator('[data-action="remove-adult"]').click();
  await page.locator('[data-action="delete-family"]').click();
  await settle(page);
  expect(dialogs).toHaveLength(3);   // invitation (alert), retrait (confirm), suppression (confirm)
  dialogsInEnglish(dialogs);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('fr: Statistiques, Enfants et Famille inchangés (menu renommé « Apparence et langue »)', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'fr-FR' });
  const page = await ctx.newPage();
  await instrument(page);
  await page.goto('/');
  await page.getByPlaceholder('parent@email.fr').fill(f.email);
  await page.getByPlaceholder('••••••').fill(f.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  await tab(page, 'Statistiques');
  for (const s of ['Tâches complétées', 'Graphiques', 'Tâches par jour', 'Top 5 tâches', 'Cumul XP et Or', 'Historique des tâches', 'Statistiques de Emma'])
    await expect(page.locator('#main')).toContainText(s);
  await settings(page, 'Enfants');
  for (const s of ['Quick Stats · 30 jours', 'PIN défini', '+ Ajouter un enfant', 'Enregistrer les enfants'])
    await expect(page.locator('#main')).toContainText(s);
  for (const [r, list] of [['Apparence et langue', ['🎨 Apparence et langue']], ['Famille', ['Familles que je gère']], ['Barème', ['Appréciations']],
    ['Compte', ['Sécurité', 'Changer mon mot de passe']], ['Notifications', ['Recevoir les notifications par email']]]) {
    await settings(page, r);
    for (const s of list) await expect(page.locator('#main')).toContainText(s);
  }
  await settings(page, 'Apparence et langue');
  await expect(page.locator('#ap-self label', { hasText: 'Langue' })).toBeVisible();
  await ctx.close();
});
