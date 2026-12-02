import { test, expect, settle, newFamily, instrument, task, tab, questTab, addQuestForm } from './helpers.js';

// Tâche 4 i18n: écrans parent Quêtes, Notes et Boutique en anglais (contexte `en-GB`, données anglaises): aucun texte
// français visible (accents, mots courants), y compris aria-label/title/placeholder, formulaires ouverts et
// alert/confirm/prompt; pluriels corrects. En `fr`, textes inchangés.
const FR_CHARS = /[àâçéèêëîïôûùüÿœæ]/i;
const FR_WORDS = /\b(le|la|les|des|du|une|et|pour|avec|aucun|aucune|enfant|enfants|quête|quêtes|tâche|tâches|boutique|niveau|niv|valider|approuver|refuser|annuler|modifier|enregistrer|ajouter|assigner|supprimer|nouveau|nouvel|nouvelle|modèle|modèles|rappel|rappels|heure|tous|toutes|moyenne|matière|motif|prix|article|articles|réservé|veut|acheter|propose|proposé|soumise|refusées|approuvées|retiré|requis|lun|mer|jeu|ven|sam|dim|quotidienne|hebdomadaire|mensuelle|unique)\b/i;

const frenchIn = page => page.evaluate(([c, w]) => {
  const chars = new RegExp(c, 'i'), words = new RegExp(w, 'i');
  const texts = [document.title, ...document.body.innerText.split('\n')];
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    if (!el.getClientRects().length) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (el.getAttribute(a)) texts.push(el.getAttribute(a));
  }
  // options des listes déroulantes (innerText ne montre que l'option choisie)
  for (const o of document.querySelectorAll('select option')) texts.push(o.textContent);
  return texts.map(s => s.trim()).filter(s => s && (chars.test(s) || words.test(s)));
}, [FR_CHARS.source, FR_WORDS.source]);

const noFrench = async (page, screen) => {
  await settle(page);
  expect(await frenchIn(page), `texte français sur l'écran ${screen}`).toEqual([]);
};

const T = Date.now();
const englishFamily = (request, more = () => {}) => newFamily(request, fam => {
  const [emma, lucas] = fam.children;
  emma.tasks = [task('Make the bed', 10, 5), task('Read a book', 20, 10, { frequency: 'weekly', done: true })];
  emma.sanctions = [{ motif: 'Rude words', gold: 5, date: new Date().toISOString() }];
  fam.taskRequests = [{ id: 'tr1', child: 'Emma', taskIndex: 1, taskName: 'Read a book', xp: 20, gold: 10, status: 'pending', submittedAt: T }];
  fam.questList = [{ id: 'quest-bin', icon: '⭐', name: 'Take out the bins', xp: 15, gold: 7, frequency: 'weekly' }];
  fam.reminders = [{ id: 'rem-1', childId: emma.id, days: [0, 2, 4], time: '17:00', enabled: true }];
  fam.events = [{ id: 'ev-1', name: 'Holidays', start: '2026-12-20', end: '2027-01-03', xpMult: 2, goldMult: 1.5, childIds: [emma.id] },
    { id: 'ev-2', name: 'Quiet week', start: '2026-12-01', end: '2026-12-07', xpMult: 1, goldMult: 1 }];
  fam.rewards = [{ id: 'r-film', icon: '🎬', name: 'Movie night', cost: 50, lvl: 1, prices: { [lucas.id]: 40 }, childIds: [emma.id, lucas.id] }];
  fam.requests = [{ id: 'q1', child: 'Emma', icon: '🎬', name: 'Movie night', cost: 50, status: 'pending' }];
  fam.proposals = [{ child: 'Emma', name: 'Swimming', cost: 30, type: 'reward', status: 'pending' },
    { child: 'Lucas', icon: '⭐', name: 'Walk the dog', type: 'quest', status: 'pending' }];
  fam.sanctionsList = [{ name: 'Rude words', gold: 5 }];
  fam.gradeRequests = [
    { id: 'g1', child: 'Emma', subject: 'Maths', grade: '16/20', submittedGrade: '15/20', gold: 10, status: 'approved', submittedAt: T, approvedAt: T },
    { id: 'g2', child: 'Emma', subject: 'History', grade: '14', gold: 5, status: 'pending', submittedAt: T },
    { id: 'g3', child: 'Emma', subject: 'Science', grade: '8', gold: 1, status: 'refused', submittedAt: T },
    { id: 'g5', child: 'Emma', subject: 'English', grade: '18', gold: 4, status: 'approved', submittedAt: T, approvedAt: T },
    { id: 'g4', child: 'Lucas', subject: 'Maths', grade: '12', gold: 3, status: 'approved', submittedAt: T, approvedAt: T },
  ];
  more(fam);
});

const englishParent = async (browser, f) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'en-GB' });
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

test('en-GB: écran parent Quêtes (en attente, modèles, rappels, événements) sans français', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await tab(page, 'Quests');
  await expect(page.locator('#main')).toContainText("Emma's quests");
  await noFrench(page, 'Quêtes parent');

  // « Notifier »: aucun appareil abonné → message traduit
  await page.locator('.card', { hasText: 'Make the bed' }).locator('[data-action="remind-task"]').click();
  await expect(page.locator('#flash')).toContainText('Emma');
  expect(await page.locator('#flash').innerText()).not.toMatch(FR_WORDS);
  expect(await page.locator('#flash').innerText()).not.toMatch(FR_CHARS);

  // formulaires: validations client (chaque bloc dans sa section)
  await addQuestForm(page, 'Quests');
  await noFrench(page, 'Quêtes parent (formulaire d\'ajout)');
  await page.locator('[data-action="add-task"]').click();
  await questTab(page, 'Templates');
  await expect(page.locator('#main')).toContainText('Take out the bins');
  await noFrench(page, 'Quêtes parent > Modèles');
  await page.locator('[data-action="add-quest-def"]').click();
  await questTab(page, 'Reminders');
  await noFrench(page, 'Quêtes parent > Rappels');
  await page.locator('[data-action="add-reminder"]').click();
  await questTab(page, 'Events');
  await noFrench(page, 'Quêtes parent > Événements');
  await page.locator('#ev-name').fill('');
  await page.locator('[data-action="save-event"]').click();
  await page.locator('#ev-name').fill('Backwards');
  await page.locator('#ev-start').fill('2026-12-10');
  await page.locator('#ev-end').fill('2026-12-01');
  await page.locator('[data-action="save-event"]').click();
  await settle(page);
  expect(dialogs.length).toBe(5);

  // modification d'un événement (formulaire ouvert)
  await page.locator('[data-action="edit-event"]').first().click();
  await expect(page.locator('[data-action="cancel-event"]')).toBeVisible();
  await noFrench(page, 'Quêtes parent (événement en cours de modification)');

  // approbation de la tâche en attente (onglet « To review »)
  await tab(page, 'To review');
  await noFrench(page, 'À valider parent');
  await page.locator('[data-action="approve-task"]').click();
  await noFrench(page, 'À valider parent (après validation)');
  dialogsInEnglish(dialogs);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('en-GB: 21e événement refusé avec un message anglais', async ({ browser, request }) => {
  const f = await englishFamily(request, fam => {
    fam.events = Array.from({ length: 20 }, (_, i) => ({ id: `ev-${i}`, name: `Event ${i}`, start: '2026-12-01', end: '2026-12-02', xpMult: 2, goldMult: 1 }));
  });
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await questTab(page, 'Events');
  await page.locator('#ev-name').fill('One too many');
  await page.locator('[data-action="save-event"]').click();
  await settle(page);
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]).toMatch(/20/);
  dialogsInEnglish(dialogs);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('en-GB: écran parent Notes (filtres, à valider, correction, approuvées, refusées) sans français, pluriels', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await tab(page, 'Stats');                                   // historique des notes: Statistiques > Notes
  const emmaSec = page.locator('.grade-section', { hasText: 'Emma' });
  const lucasSec = page.locator('.grade-section', { hasText: 'Lucas' });
  await expect(emmaSec.locator('.grade-head')).toContainText('2 grades');
  await expect(emmaSec.locator('.grade-head')).toContainText('1 to approve');
  await expect(lucasSec.locator('.grade-head')).toContainText('1 grade');
  await expect(lucasSec.locator('.grade-head')).not.toContainText('1 grades');
  await page.locator('details.grade-refused summary').click();
  await noFrench(page, 'Notes parent');

  // éditeur d'une note validée
  await page.locator('[data-action="edit-grade"][data-id="g1"]').click();
  await page.locator('#grade-edit-g1').fill('banana');
  await page.locator('[data-action="save-grade-edit"]').click();
  await expect(page.locator('.grade-error')).toBeVisible();
  await noFrench(page, 'Notes parent (correction)');
  await page.locator('[data-action="cancel-grade-edit"]').click();
  await settle(page);

  // correction refusée sur la carte « à valider » (onglet « To review »)
  await tab(page, 'To review');
  await page.locator('#grade-note-g2').fill('banana');
  await page.locator('[data-action="approve-grade"]').click();
  await expect(page.locator('.grade-error')).toBeVisible();
  await noFrench(page, 'Notes parent (note invalide)');
  await page.locator('.inbox-chip', { hasText: 'Lucas' }).click();
  await noFrench(page, 'À valider parent (filtre)');

  // filtre par enfant
  await tab(page, 'Stats');
  await page.locator('[data-action="grade-filter"][data-child="Lucas"]').click();
  await noFrench(page, 'Notes parent (filtre)');
  dialogsInEnglish(dialogs);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('en-GB: Boutique parent (demandes, propositions, articles, par enfant, sanctions) sans français', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const { ctx, page, errors, dialogs } = await englishParent(browser, f);
  await tab(page, 'To review');                              // demandes et propositions: onglet « To review »
  await expect(page.locator('#main')).toContainText('Walk the dog');
  await noFrench(page, 'À valider parent (demandes, propositions)');
  await tab(page, 'Shop');
  await page.locator('.reward-row details summary').click();
  await noFrench(page, 'Boutique parent');

  const click = async sel => { await page.locator(sel).click(); await settle(page); };
  await page.locator('[data-price-child]').first().fill('0');
  await click('[data-action="save-reward-kids"]');
  await click('[data-action="add-reward"]');
  await click('[data-action="add-sanction-def"]');
  await tab(page, 'To review');
  await page.locator('.quest-xp-1').fill('0');
  await click('[data-action="approve-quest-proposal"]');
  await page.locator('.reward-cost-0').fill('0');
  await click('[data-action="approve-proposal"]');
  expect(dialogs, 'une alerte par validation refusée').toHaveLength(5);
  dialogsInEnglish(dialogs);

  await page.locator('[data-action="approve"]').click();
  await settle(page);
  await tab(page, 'Shop');
  await page.locator('[data-action="apply-sanction"]').click();
  await noFrench(page, 'Boutique parent (après actions)');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('fr: Quêtes, Notes et Boutique parent inchangés', async ({ browser, request }) => {
  const f = await englishFamily(request);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'fr-FR' });
  const page = await ctx.newPage();
  await instrument(page);
  await page.goto('/');
  await page.getByPlaceholder('parent@email.fr').fill(f.email);
  await page.getByPlaceholder('••••••').fill(f.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.locator('.topbar')).toContainText('Fam');
  const sections = { Quêtes: ['Quêtes de Emma', '+ Ajouter une quête à Emma'], Rappels: ['🔔 Rappels', 'Lun, Mer, Ven à 17:00'],
    Événements: ['🎉 Événements', 'XP ×2 · Or ×1,5', 'aucun bonus', 'Tous les enfants'], Modèles: ['Modèles réutilisables', 'Assigner à Emma', 'À tous', '+ Nouveau modèle'] };
  for (const [name, texts] of Object.entries(sections)) {
    await questTab(page, name);
    for (const s of texts) await expect(page.locator('#main')).toContainText(s);
  }
  await questTab(page, 'Quêtes');
  await expect(page.locator('#new-task-freq option')).toHaveText(['Tâche unique 🎯', 'Quotidienne 📅', 'Hebdomadaire 📆', 'Mensuelle 🗓️']);
  await tab(page, 'À valider');   // demandes en attente: tâches, notes, achats, propositions
  for (const s of ['⏳ Tâches en attente (1)', '📘 Notes (1)', 'Or à attribuer:', 'Emma veut acheter : Movie night (50 🪙)', 'Lucas propose une quête : 💡 Walk the dog',
    'Emma propose : 💡 Swimming', 'proposé : 30 🪙'])
    await expect(page.locator('#main')).toContainText(s);
  await tab(page, 'Statistiques');   // historique des notes
  await expect(page.locator('.grade-section', { hasText: 'Emma' }).locator('.grade-head')).toContainText('Moyenne 17/20 · 2 notes · 1 à valider');
  await expect(page.locator('.grade-section', { hasText: 'Lucas' }).locator('.grade-head')).toContainText('Moyenne 12/20 · 1 note');
  for (const s of ['Tous', 'Toutes les matières', 'Approuvées ✅ (2)', '(soumise: 15/20)', '✏️ Modifier', 'Refusées (1)'])
    await expect(page.locator('#main')).toContainText(s);
  await tab(page, 'Boutique');
  for (const s of ['Boutique & sanctions', 'Articles de la boutique', 'Niv. 1', 'Par enfant · réservé à Emma, Lucas · prix propres',
    'Appliquer à Emma', '+ Ajouter à la liste', 'Rude words · Emma'])
    await expect(page.locator('#main')).toContainText(s);
  await ctx.close();
});
