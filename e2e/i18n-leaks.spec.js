import fs from 'node:fs';
import { test, expect, settings, newFamily, tab, questTab, settle, instrument, task, DAY } from './helpers.js';
import { contrastAudit, inputsAudit, SIMS } from './audits.js';

// Tâche 6 i18n: garde-fou final. Navigateur `en-GB`, famille créée en anglais, données anglaises: TOUS les écrans parent
// et enfant (traversée de theme-screens.spec.js), formulaires et fenêtres ouverts, alert/confirm/prompt, attributs
// aria-label/title/placeholder/alt, valeurs des champs, options des listes et <title>: aucun texte français (accents, mots courants).
// Hors détection: le nom natif « Français » du sélecteur de langue (voulu). Rejoue aussi, en anglais clair et sombre,
// l'audit de contraste (theme-screens) et celui des champs de saisie (inputs-overflow); captures à 375 px dans
// docs/ux-screenshots/en-<écran>-<light|dark>.png (ignorées par git).
const OUT = 'docs/ux-screenshots';
const FR_CHARS = /[àâçéèêëîïôûùüÿœæ]/i;
const FR_WORDS = /\b(le|la|les|des|du|une|et|est|pour|avec|dans|sur|pas|sans|par|vous|ton|ta|tes|mes|ou|aucun|aucune|enfant|enfants|quête|quêtes|tâche|tâches|boutique|niveau|niv|famille|prénom|connexion|connecter|déconnexion|mot de passe|valider|refuser|annuler|modifier|enregistrer|ajouter|assigner|supprimer|retirer|inviter|nouveau|nouvel|nouvelle|modèle|modèles|rappel|rappels|heure|tous|toutes|moyenne|matière|matières|prix|réservé|acheter|achats|proposé|soumise|refusées|approuvées|requis|lun|mer|jeu|ven|sam|dim|quotidienne|hebdomadaire|mensuelle|statistiques|récompenses|appréciations?|bien|tres|très|assez|nom|défaut|semaine|mois|jour|jours|aujourd|hier|chargement|indisponibles?|apparence|couleur|thème|clair|langue|sécurité|compte|propriétaire|invité|gérer|enregistré|erreur|cahier|tb|ab)\b/i;

const frenchIn = page => page.evaluate(([c, w]) => {
  const chars = new RegExp(c, 'i'), words = new RegExp(w, 'i');
  const texts = [document.title, ...document.body.innerText.split('\n')];
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
    if (!el.getClientRects().length) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (el.getAttribute(a)) texts.push(el.getAttribute(a));
  }
  for (const o of document.querySelectorAll('select option')) texts.push(o.textContent);
  // valeurs des champs (pré-remplis par l'app: barème par défaut…; les contenus saisis du test sont anglais)
  for (const el of document.querySelectorAll('input:not([type=password]):not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea')) if (el.getClientRects().length) texts.push(el.value);
  for (const s of document.querySelectorAll('svg title, svg text')) texts.push(s.textContent);
  const natives = Object.values(I18n.LOCALES).map(l => l.name);
  return texts.map(s => s.trim()).filter(s => s && !natives.includes(s) && (chars.test(s) || words.test(s)));
}, [FR_CHARS.source, FR_WORDS.source]);
const frenchText = s => FR_CHARS.test(s) || FR_WORDS.test(s);

const T0 = Date.now();
const fixture = fam => {
  const [emma, lucas] = fam.children;
  emma.xp = 130; emma.gold = 100;
  emma.tasks = [
    task('Tidy your room', 10, 5),
    task('Read for 20 minutes', 15, 5, { done: true }),
    task('Lay the table', 5, 2, { done: true, completedAt: T0 - 60 * 1000 }),
    task('Swimming', 20, 10, { frequency: 'weekly' }),
    task('Pack your school bag', 5, 2, { frequency: 'weekly' }),
    task('Bake a cake', 10, 5, { frequency: 'monthly' }),
    task('Clean the garage', 30, 15, { frequency: 'unique' }),
    task('Water the plants', 5, 1),
  ];
  emma.sanctions = [{ motif: 'Rude words', gold: 5, date: T0 - DAY }];
  lucas.tasks = [task('Brush your teeth', 5, 1, { done: true, completedAt: T0 - 2 * DAY })];
  fam.taskRequests = [{ child: 'Emma', taskIndex: 1, taskName: 'Read for 20 minutes', xp: 15, gold: 5, status: 'pending', submittedAt: T0 }];
  fam.questList = [{ id: 'q1', icon: '⭐', name: 'Take out the bins', xp: 5, gold: 1, frequency: 'daily' }];
  fam.reminders = [{ id: 'rem1', childId: emma.id, questName: 'Tidy your room', days: [0, 2, 4], time: '17:30', enabled: true }];
  const day = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  fam.events = [{ id: 'ev1', name: 'Holidays', start: day, end: day, xpMult: 2, goldMult: 1.5, childIds: [] }];
  fam.rewards = [
    { id: 'r1', icon: '🍕', name: 'Pizza', cost: 10, lvl: 1 },
    { id: 'r2', icon: '🚲', name: 'Bike', cost: 500, lvl: 1 },
    { id: 'r3', icon: '🎮', name: 'Console', cost: 50, lvl: 9 },
    { id: 'r4', icon: '🎬', name: 'Cinema', cost: 30, lvl: 1, childIds: [emma.id], prices: { [emma.id]: 25 } },
  ];
  fam.requests = [
    { child: 'Emma', name: 'Cinema', cost: 25, icon: '🎬', status: 'pending', submittedAt: T0 },
    { child: 'Emma', name: 'Pizza', cost: 10, icon: '🍕', status: 'approved', purchaseDate: T0 - DAY },
    { child: 'Emma', name: 'Bike', cost: 500, icon: '🚲', status: 'refused', submittedAt: T0 - 2 * DAY },
  ];
  fam.sanctionsList = [{ name: 'Rude words', gold: 5 }];
  fam.proposals = [
    { id: 'pq', child: 'Emma', name: 'Wash the car', type: 'quest', status: 'pending' },
    { id: 'pr', child: 'Emma', name: 'Swimming pool', cost: 60, type: 'reward', status: 'pending' },
    { id: 'px', child: 'Emma', name: 'Trampoline', cost: 900, type: 'reward', status: 'refused' },
  ];
  fam.gradeRequests = [
    { id: 'e1', child: 'Emma', subject: 'Maths', grade: '15.5', gold: 10, status: 'approved', submittedAt: T0 - 3 * DAY, approvedAt: T0 - 3 * DAY },
    { id: 'e2', child: 'Emma', subject: 'Maths', grade: '17', gold: 10, status: 'approved', submittedAt: T0 - DAY, approvedAt: T0 - DAY },
    { id: 'e3', child: 'Emma', subject: 'English', grade: 'B', gold: 5, status: 'approved', submittedAt: T0 - 2 * DAY, approvedAt: T0 - 2 * DAY },
    { id: 'p1', child: 'Emma', subject: 'History', grade: '12', gold: 20, status: 'pending', submittedAt: T0 },
    { id: 'x1', child: 'Emma', subject: 'Science', grade: '8', gold: 50, status: 'refused', submittedAt: T0 - DAY },
  ];
};

for (const [label, scheme] of [['light', 'light'], ['dark', 'dark']]) {
  test(`en-GB ${label}: aucun texte français, contraste et champs contenus sur tous les écrans (375 px)`, async ({ browser, request }) => {
    test.setTimeout(300000);
    fs.mkdirSync(OUT, { recursive: true });
    const opts = { baseURL: 'http://localhost:3100', viewport: { width: 375, height: 812 }, colorScheme: scheme, locale: 'en-GB', hasTouch: true };
    const leaks = [], contrast = [], overflow = [], dialogs = [], errors = [];
    const open = async () => {
      const ctx = await browser.newContext(opts);
      const p = await ctx.newPage();
      p.setDefaultTimeout(15000);
      p.on('pageerror', e => errors.push(e.message));
      p.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
      await p.addInitScript(() => addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
        document.head.append(s);
      }));
      await instrument(p);
      return { ctx, p };
    };
    const check = async (p, screen, { at, only } = {}) => {
      await settle(p);
      expect(await p.evaluate(() => [document.documentElement.lang, document.documentElement.dataset.mode])).toEqual(['en', scheme]);
      leaks.push(...(await frenchIn(p)).map(s => `${screen}: ${s}`));
      contrast.push(...await contrastAudit(p, screen, only));
      if (at) await p.locator(at).first().evaluate(el => { el.scrollIntoView({ block: 'start' }); scrollBy(0, -90); });
      else await p.evaluate(() => scrollTo(0, 0));
      await p.screenshot({ path: `${OUT}/en-${screen}-${label}.png` });
      if (only) return;
      for (const sim of Object.keys(SIMS)) overflow.push(...await inputsAudit(p, screen, sim));
      await p.evaluate(() => document.getElementById('ios-sim')?.remove());
    };
    const f = await newFamily(request, fixture, { lang: 'en' });

    // connexion / inscription / mot de passe oublié / connexion enfant
    const { ctx: pctx, p: page } = await open();
    await page.goto('/');
    await check(page, 'login');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill('wrong');
    await page.getByRole('button', { name: 'Log in' }).click();
    await check(page, 'login-error');
    await page.locator('[data-action="auth-toggle"]').click();
    await check(page, 'signup');
    await page.locator('[data-action="auth-toggle"]').click();
    await page.locator('[data-action="show-reset-password"]').click();
    await check(page, 'forgot-password');
    await page.locator('#reset-email').fill(f.email);
    await page.locator('[data-action="reset-password-step1"]').click();
    await expect(page.locator('#reset-code')).toBeVisible();
    await check(page, 'forgot-password-code');
    await page.goto('/');
    await page.getByRole('button', { name: /Child/ }).first().click();
    await check(page, 'child-login');

    // parent: tous les onglets, formulaires et éditeurs ouverts
    await page.goto('/');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill(f.password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.locator('.topbar')).toContainText('Fam');
    await tab(page, 'Quests');
    await check(page, 'parent-quests-folded', { at: '#quest-groups' });      // « Done » folded (parent default)
    await page.locator('#quest-search').fill('clean');                       // active search (8+ quests)
    await check(page, 'parent-quests-search', { at: '.quest-search' });
    await page.locator('#quest-search').fill('zzz');
    await check(page, 'parent-quests-search-empty', { at: '.quest-search' });
    await page.locator('[data-action="quest-search-clear"]').click();
    for (const h of await page.locator('#main .quest-group-head[aria-expanded="false"]').all()) await h.click();   // sections dépliées
    await page.locator('[data-action="quest-add-toggle"]').click();
    await check(page, 'parent-quests');
    await page.locator('#quest-add-form [data-action="add-task"]').click();
    await questTab(page, 'Reminders');
    await check(page, 'parent-quests-reminder', { at: '#rem-time' });
    await page.locator('[data-action="add-reminder"]').click();
    await questTab(page, 'Events');
    await page.locator('[data-action="edit-event"]').first().click();
    await check(page, 'parent-quests-event', { at: '#ev-name' });
    await questTab(page, 'Templates');
    await check(page, 'parent-quests-templates', { at: '#qd-name' });
    await questTab(page, 'Quests');
    await page.locator('[data-action="remind-task"]').first().click();
    await expect(page.locator('#flash')).toBeVisible();
    await check(page, 'parent-quests-flash', { only: '#flash' });
    await tab(page, 'To review');
    await page.locator('#grade-note-p1').fill('abc');
    await page.locator('[data-action="approve-grade"]').click();
    await settle(page);
    await check(page, 'parent-inbox');
    await check(page, 'parent-inbox-proposals', { at: '.quest-xp-0' });
    await page.locator('.inbox-chip', { hasText: 'Lucas' }).click();   // filtre sur un enfant: état vide
    await check(page, 'parent-inbox-filtered');
    await page.locator('.inbox-chip', { hasText: 'Emma' }).click();
    await check(page, 'parent-inbox-emma');
    await page.locator('.inbox-chip').first().click();
    await tab(page, 'Stats');                                  // historique des notes: Statistiques > Notes
    await page.locator('.grade-approved [data-action="edit-grade"]').first().click();
    await page.locator('details.grade-refused').evaluate(d => { d.open = true; });
    await check(page, 'parent-grades', { at: '#grade-history' });
    await check(page, 'parent-grades-editor', { at: '.grade-approved .input' });
    await tab(page, 'Shop');
    await check(page, 'parent-shop');
    await page.locator('.reward-row details').evaluateAll(ds => ds.forEach(d => { d.open = true; }));
    await check(page, 'parent-shop-items', { at: '#new-reward-name' });
    await check(page, 'parent-shop-history', { at: '.purchase-history' });
    await page.locator('[data-action="add-reward"]').click();
    await page.locator('[data-action="add-sanction-def"]').click();
    await tab(page, 'Stats');
    await expect(page.locator('#chart-tasks-per-day svg')).toBeVisible();
    await check(page, 'parent-stats');
    await check(page, 'parent-stats-charts', { at: '#chart-top-tasks' });
    for (const id of ['grades', 'rewards', 'sanctions']) {
      await page.locator(`[data-xs-tab="${id}"]`).click();
      await settle(page);
      await expect(page.locator('#xs-stats .xs-boxes')).toBeVisible();
      await check(page, `parent-stats-${id}`, { at: '#xs-stats' });
    }
    await settings(page, 'Children');
    await page.locator('[data-action="ap-child"]').first().click();
    await check(page, 'parent-children');
    await page.locator('[data-action="add-child"]').click();
    await page.locator('[data-action="del-child"]').first().click();
    await page.locator('[data-action="reset-child-pin"]').first().click();
    await settings(page);
    await check(page, 'parent-settings');
    await settings(page, 'Appearance');
    await check(page, 'parent-family-appearance', { at: '#ap-self' });
    await settings(page, 'Notifications');
    await check(page, 'parent-settings-notifications');
    await settings(page, 'Grading scale');
    await check(page, 'parent-family-ratings', { at: '[data-action="reset-scale"]' });
    await settings(page, 'Account');
    await check(page, 'parent-family-security', { at: '#change-password-new' });
    await settings(page, 'Family');
    await check(page, 'parent-family');
    await page.locator('[data-action="add-family"]').click();
    await page.locator('#invite-email').fill('grandma@example.com');
    await page.locator('[data-action="invite-adult"]').click();
    await settle(page);
    await page.locator('[data-action="remove-adult"]').first().click();
    await check(page, 'parent-family-adults', { at: '#invite-email' });

    // vue enfant sur l'appareil du parent: verrou, saisie du PIN, puis déverrouillage parent
    await page.locator('#role-seg label', { hasText: 'Child' }).click();
    await check(page, 'child-lock');
    await page.getByRole('button', { name: 'Enter my PIN' }).click();
    await expect(page.locator('#pin-input-1')).toBeVisible();
    await check(page, 'pin');
    await page.reload();
    await expect(page.locator('#pu-pass')).toBeVisible();
    await check(page, 'unlock');
    await pctx.close();

    // création du PIN (enfant sans code)
    const g = await newFamily(request, fam => { fam.children[0].pin = null; }, { lang: 'en' });
    const { ctx: gctx, p: p2 } = await open();
    await p2.goto('/');
    await p2.locator('#au-email').fill(g.email);
    await p2.locator('#au-pass').fill(g.password);
    await p2.getByRole('button', { name: 'Log in' }).click();
    await expect(p2.locator('.topbar')).toContainText('Fam');
    await tab(p2, 'To review');                                  // nothing to review: empty state
    await check(p2, 'parent-inbox-empty');
    await p2.locator('#role-seg label', { hasText: 'Child' }).click();
    await p2.getByRole('button', { name: 'Create my PIN' }).click();
    await expect(p2.locator('#pin-input-2')).toBeVisible();
    await check(p2, 'create-pin');
    await gctx.close();

    // enfant
    const { ctx: kctx, p: kid } = await open();
    await kid.goto('/');
    await kid.getByRole('button', { name: /Child/ }).first().click();
    await kid.locator('#ec-famname').fill(f.familyName);
    await kid.locator('#ec-name').fill('Emma');
    await kid.locator('#ec-pin').fill('1234');
    await kid.getByRole('button', { name: 'Log in' }).click();
    await expect(kid.locator('#main')).toContainText('Emma');
    await kid.locator('[data-action="ap-toggle"]').click();
    await check(kid, 'child-quests');
    await check(kid, 'child-appearance', { at: '#ap-self' });
    await kid.locator('[data-action="toggle-task"]').first().click();      // ticked quest: confirmation + « Done »
    await expect(kid.locator('#flash')).toBeVisible();
    await check(kid, 'child-quest-ticked', { at: '.quest-group[data-freq="done"]' });
    await tab(kid, 'Grades');
    await kid.locator('#grade-subject').fill('Science');
    await kid.locator('#grade-value').fill('abc');
    await kid.locator('[data-action="submit-grade"]').click();
    await expect(kid.locator('#grade-error')).toBeVisible();
    await check(kid, 'child-grades');
    await check(kid, 'child-grades-form', { at: '#grade-error' });
    await tab(kid, 'Shop');
    await check(kid, 'child-shop');
    await check(kid, 'child-shop-purchases', { at: '#proposal-name' });
    await kid.getByRole('button', { name: 'Send to parents' }).click();
    await tab(kid, 'Quests');
    await kid.getByRole('button', { name: 'Suggest to parents' }).click();
    await kid.locator('[data-action="toggle-task"]').first().click();
    await settle(kid);
    await kid.evaluate(() => { flash(t('ui.task.reminderSent', { name: 'Emma' })); toast(true, 'network'); celebrate(esc(t('ui.celebrate.level', { level: 3 }))); });
    await check(kid, 'popups', { only: '#flash, #toast, .lvlup-badge' });
    await kctx.close();

    expect(errors, 'erreurs JavaScript').toEqual([]);
    expect(dialogs.length, 'fenêtres déclenchées').toBeGreaterThanOrEqual(8);
    expect(dialogs.filter(frenchText), 'alert/confirm/prompt en français').toEqual([]);
    expect(leaks, `texte français en anglais ${label}`).toEqual([]);
    expect(contrast, `textes illisibles en anglais ${label}`).toEqual([]);
    expect(overflow, `champs qui débordent en anglais ${label}`).toEqual([]);
  });
}
