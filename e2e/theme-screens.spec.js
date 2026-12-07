import fs from 'node:fs';
import { test, expect, settings, newFamily, parentLogin, childLogin, tab, questTab, unfoldQuests, settle, instrument, task, api, DAY } from './helpers.js';
import { contrastAudit as audit } from './audits.js';

// Tâche 4 V2: tous les écrans, en clair et en sombre à 375 px. Pour chaque texte visible: contraste WCAG ≥ 4,5:1
// (3:1 si ≥ 24 px, ou ≥ 18,66 px en gras; 3:1 aussi pour un symbole sans lettre ni chiffre: ✕ ✎ ✓ ←)
// contre son fond effectif. Une capture par écran et thème dans docs/ux-screenshots/fr-<ecran>-<clair|sombre>.png (ignorées par git).
//
// Fond effectif (calcul prudent = pire cas):
// - fond de page: chaque arrêt opaque du dégradé de body::before, seul et sous chaque tache translucide;
// - puis, de la racine vers l'élément, chaque fond d'ancêtre (couleur de fond, et chaque couleur d'un dégradé
//   d'arrière-plan) composé par-dessus, alpha multiplié par l'opacité cumulée de l'ancêtre;
// - la couleur du texte (fill pour le SVG) est composée sur chaque fond candidat avec l'opacité cumulée de l'élément;
// - on garde le plus faible des contrastes.
// Approximations (documentées dans le rapport de la tâche 4): le flou/saturation du verre et un élément positionné
// au-dessus d'un contenu qui n'est pas son ancêtre (barre haute collante, bulle fixe) ne sont pas modélisés.
// Exclusions: emoji en couleur (leur `color` ne change rien au rendu), info-bulles SVG <title>, <option> d'une liste
// fermée (le texte affiché est celui de la <select>, vérifié comme champ), fenêtres natives confirm()/prompt() (non stylables).
const OUT = 'docs/ux-screenshots';
const MODES = { clair: 'light', sombre: 'dark' };

const T0 = Date.now();
const fixture = fam => {
  const [emma, lucas] = fam.children;
  emma.xp = 130; emma.gold = 100;
  emma.tasks = [
    task('Ranger sa chambre', 10, 5),
    task('Lire 20 minutes', 15, 5, { done: true }),
    task('Mettre la table', 5, 2, { done: true, completedAt: T0 - 60 * 1000 }),
    task('Piscine', 20, 10, { frequency: 'weekly' }),
    task('Ranger le cartable', 5, 2, { frequency: 'weekly' }),
    task('Faire un gâteau', 10, 5, { frequency: 'monthly' }),
    task('Ranger le garage', 30, 15, { frequency: 'unique' }),
    task('Arroser les plantes', 5, 1),
  ];
  emma.sanctions = [{ motif: 'Gros mot', gold: 5, date: T0 - DAY }];
  lucas.tasks = [task('Brosser les dents', 5, 1, { done: true, completedAt: T0 - 2 * DAY })];
  fam.taskRequests = [{ child: 'Emma', taskIndex: 1, taskName: 'Lire 20 minutes', xp: 15, gold: 5, status: 'pending', submittedAt: T0 }];
  fam.questList = [{ id: 'q1', icon: '⭐', name: 'Sortir la poubelle', xp: 5, gold: 1, frequency: 'daily' }];
  fam.reminders = [{ id: 'rem1', childId: emma.id, questName: 'Ranger sa chambre', days: [0, 2, 4], time: '17:30', enabled: true }];
  const day = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
  fam.events = [{ id: 'ev1', name: 'Vacances', start: day, end: day, xpMult: 2, goldMult: 1.5, childIds: [] }];
  fam.rewards = [
    { id: 'r1', icon: '🍕', name: 'Pizza', cost: 10, lvl: 1 },
    { id: 'r2', icon: '🚲', name: 'Vélo', cost: 500, lvl: 1 },
    { id: 'r3', icon: '🎮', name: 'Console', cost: 50, lvl: 9 },
    { id: 'r4', icon: '🎬', name: 'Cinéma', cost: 30, lvl: 1, childIds: [emma.id], prices: { [emma.id]: 25 } },
  ];
  fam.requests = [
    { child: 'Emma', name: 'Cinéma', cost: 25, icon: '🎬', status: 'pending', submittedAt: T0 },
    { child: 'Emma', name: 'Pizza', cost: 10, icon: '🍕', status: 'approved', purchaseDate: T0 - DAY },
    { child: 'Emma', name: 'Vélo', cost: 500, icon: '🚲', status: 'refused', submittedAt: T0 - 2 * DAY },
  ];
  fam.sanctionsList = [{ name: 'Gros mot', gold: 5 }];
  fam.proposals = [
    { id: 'pq', child: 'Emma', name: 'Laver la voiture', type: 'quest', status: 'pending' },
    { id: 'pr', child: 'Emma', name: 'Piscine', cost: 60, type: 'reward', status: 'pending' },
    { id: 'px', child: 'Emma', name: 'Trampoline', cost: 900, type: 'reward', status: 'refused' },
  ];
  fam.gradeRequests = [
    { id: 'e1', child: 'Emma', subject: 'Mathématiques', grade: '15,5', gold: 10, status: 'approved', submittedAt: T0 - 3 * DAY, approvedAt: T0 - 3 * DAY },
    { id: 'e2', child: 'Emma', subject: 'Mathématiques', grade: '17', gold: 10, status: 'approved', submittedAt: T0 - DAY, approvedAt: T0 - DAY },
    { id: 'e3', child: 'Emma', subject: 'Français', grade: 'TB', gold: 5, status: 'approved', submittedAt: T0 - 2 * DAY, approvedAt: T0 - 2 * DAY },
    { id: 'p1', child: 'Emma', subject: 'Histoire', grade: '12', gold: 20, status: 'pending', submittedAt: T0 },
    { id: 'x1', child: 'Emma', subject: 'Anglais', grade: '8', gold: 50, status: 'refused', submittedAt: T0 - DAY },
  ];
};

for (const [label, scheme] of Object.entries(MODES)) {
  test(`tous les écrans lisibles en ${label} (375 px)`, async ({ page, browser, request }) => {
    test.setTimeout(240000);
    fs.mkdirSync(OUT, { recursive: true });
    const opts = { baseURL: 'http://localhost:3100', viewport: { width: 375, height: 812 }, colorScheme: scheme };
    await page.setViewportSize(opts.viewport);
    await page.emulateMedia({ colorScheme: scheme });
    // pas de transition ni d'animation: couleurs finales, captures stables
    const still = p => p.addInitScript(() => addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
      document.head.append(s);
    }));
    await still(page);
    const f = await newFamily(request, fixture);
    const bad = [];
    const check = async (p, screen, { at, only } = {}) => {
      await settle(p);
      expect(await p.evaluate(() => document.documentElement.dataset.mode)).toBe(scheme);
      bad.push(...await audit(p, screen, only));
      if (at) await p.locator(at).first().evaluate(el => { el.scrollIntoView({ block: 'start' }); scrollBy(0, -90); });
      else await p.evaluate(() => scrollTo(0, 0));
      await p.screenshot({ path: `${OUT}/fr-${screen}-${label}.png` });
    };

    // connexion / inscription / mot de passe oublié / connexion enfant
    await instrument(page);
    await page.goto('/');
    await check(page, 'connexion');
    await page.locator('#au-email').fill(f.email);
    await page.locator('#au-pass').fill('mauvais');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await settle(page);
    await check(page, 'connexion-erreur');
    await page.locator('[data-action="auth-toggle"]').click();
    await check(page, 'inscription');
    await page.locator('[data-action="auth-toggle"]').click();
    await page.locator('[data-action="show-reset-password"]').click();
    await check(page, 'mot-de-passe-oublie');
    await page.goto('/');
    await page.getByRole('button', { name: /Enfant/ }).first().click();
    await check(page, 'connexion-enfant');

    // parent: tous les onglets, formulaires et éditeurs ouverts
    await parentLogin(page, f);
    await tab(page, 'Quêtes');
    await check(page, 'parent-quetes-replie', { at: '#quest-groups' });          // « Terminées » repliée (défaut parent)
    await unfoldQuests(page);                                   // sections repliées (« Terminées ») dépliées
    await check(page, 'parent-quetes');
    await page.locator('#quest-search').fill('ranger');         // recherche active (dès 8 quêtes)
    await check(page, 'parent-quetes-recherche', { at: '.quest-search' });
    await page.locator('#quest-search').fill('zzz');
    await check(page, 'parent-quetes-recherche-vide', { at: '.quest-search' });
    await page.locator('[data-action="quest-search-clear"]').click();
    await page.locator('[data-action="quest-add-toggle"]').click();
    await check(page, 'parent-quetes-ajout', { at: '#quest-add-form' });
    await questTab(page, 'Rappels');
    await check(page, 'parent-quetes-rappel', { at: '#rem-time' });
    await questTab(page, 'Événements');
    await page.locator('[data-action="edit-event"]').first().click();
    await check(page, 'parent-quetes-evenement', { at: '#ev-name' });
    await questTab(page, 'Modèles');
    await check(page, 'parent-quetes-modeles', { at: '#qd-name' });
    await page.locator('.quest-tab:not([aria-selected="true"])').first().hover();
    bad.push(...(await audit(page, 'survol onglet de section', '.quest-tab:hover')));
    await questTab(page, 'Quêtes');
    // « À valider »: toutes les demandes (correction de note en erreur, propositions)
    await tab(page, 'À valider');
    await page.locator('#grade-note-p1').fill('abc');
    await page.locator('[data-action="approve-grade"]').click();
    await settle(page);
    await check(page, 'parent-a-valider');
    await check(page, 'parent-a-valider-propositions', { at: '.quest-xp-0' });
    await page.locator('.inbox-chip', { hasText: 'Lucas' }).click();      // filtre enfant: rien pour Lucas (état vide)
    await check(page, 'parent-a-valider-filtre');
    await page.locator('.inbox-chip', { hasText: 'Emma' }).click();
    await check(page, 'parent-a-valider-emma');
    await page.locator('.inbox-chip').first().click();
    // historique des notes: Statistiques > Notes
    await tab(page, 'Statistiques');
    await page.locator('.grade-approved [data-action="edit-grade"]').first().click();
    await page.locator('details.grade-refused').evaluate(d => { d.open = true; });
    await check(page, 'parent-notes', { at: '#grade-history' });
    await check(page, 'parent-notes-editeur', { at: '.grade-approved .input' });
    await tab(page, 'Boutique');
    await check(page, 'parent-boutique');
    await page.locator('.reward-row details').evaluateAll(ds => ds.forEach(d => { d.open = true; }));
    await check(page, 'parent-boutique-articles', { at: '#new-reward-name' });
    await check(page, 'parent-boutique-historique', { at: '.purchase-history' });
    await tab(page, 'Statistiques');
    await expect(page.locator('#chart-tasks-per-day svg')).toBeVisible();
    await check(page, 'parent-statistiques');
    await check(page, 'parent-statistiques-graphiques', { at: '#chart-top-tasks' });
    for (const [id, name] of [['grades', 'notes'], ['rewards', 'recompenses'], ['sanctions', 'sanctions']]) {
      await page.locator(`[data-xs-tab="${id}"]`).click();
      await settle(page);
      await expect(page.locator('#xs-stats .xs-boxes')).toBeVisible();
      await check(page, `parent-statistiques-${name}`, { at: '#xs-stats' });
    }
    await settings(page, 'Enfants');
    await page.locator('[data-action="ap-child"]').first().click();
    await check(page, 'parent-enfants');
    await settings(page);
    await check(page, 'parent-reglages');
    for (const [r, at] of [['Apparence', '#ap-self'], ['Notifications'], ['Compte', '#change-password-new'], ['Famille', '#invite-email'], ['Barème', '[data-action="reset-scale"]']]) {
      await settings(page, r);
      await check(page, `parent-reglages-${r}`, at ? { at } : undefined);
    }

    // états survolés (boutons, pastilles, onglets) et fenêtres (message bref, échec de synchro, montée de niveau)
    for (const sel of ['.btn-primary', '.btn-secondary', '.btn-ghost', '.ap-swatch', '.ap-seg .seg-opt', '#role-seg .seg-opt', 'nav button']) {
      if (sel === '.ap-swatch') await settings(page, 'Apparence');   // pastilles et modes: rubrique Apparence
      await settle(page);
      await page.locator(`${sel}:visible`).first().hover();   // défile jusqu'à l'élément; relocalisé si un rendu le remplace
      bad.push(...(await audit(page, `survol ${sel}`, `${sel}:hover`)));
    }
    await page.mouse.move(0, 0);

    // vue enfant sur l'appareil du parent: verrou, saisie du PIN, puis déverrouillage parent
    await page.locator('#role-seg label', { hasText: 'Enfant' }).click();
    await check(page, 'verrou-enfant');
    await page.getByRole('button', { name: /mon code/ }).click();
    await expect(page.locator('#pin-input-1')).toBeVisible();
    await check(page, 'pin');
    await page.reload();
    await expect(page.locator('#pu-pass')).toBeVisible();
    await check(page, 'deverrouillage');

    // création du PIN (enfant sans code)
    const g = await newFamily(request, fam => { fam.children[0].pin = null; });
    const pctx = await browser.newContext(opts);
    const p2 = await pctx.newPage();
    await still(p2);
    await parentLogin(p2, g);
    await tab(p2, 'À valider');                                  // rien à valider: état vide
    await check(p2, 'parent-a-valider-vide');
    await p2.locator('#role-seg label', { hasText: 'Enfant' }).click();
    await p2.getByRole('button', { name: /Créer mon code/ }).click();
    await expect(p2.locator('#pin-input-2')).toBeVisible();
    await check(p2, 'creation-pin');
    await pctx.close();

    // enfant
    const ctx = await browser.newContext(opts);
    const kid = await ctx.newPage();
    await still(kid);
    await childLogin(kid, f);
    await kid.locator('[data-action="ap-toggle"]').click();
    await unfoldQuests(kid);
    await check(kid, 'enfant-quetes');
    await check(kid, 'enfant-quetes-sections', { at: '.quest-group' });
    await check(kid, 'enfant-apparence', { at: '#ap-self' });
    await kid.locator('[data-action="toggle-task"]').first().click();      // quête cochée: confirmation et « Terminées »
    await check(kid, 'enfant-quete-cochee', { at: '.quest-group[data-freq="done"]' });
    await tab(kid, 'Notes');
    await kid.locator('#grade-subject').fill('Sciences');
    await kid.locator('#grade-value').fill('abc');
    await kid.locator('[data-action="submit-grade"]').click();
    await expect(kid.locator('#grade-error')).toBeVisible();
    await check(kid, 'enfant-notes');
    await check(kid, 'enfant-notes-formulaire', { at: '#grade-error' });
    await tab(kid, 'Boutique');
    await check(kid, 'enfant-boutique');
    await check(kid, 'enfant-boutique-achats', { at: '#proposal-name' });
    await tab(kid, 'Quêtes');
    await kid.evaluate(() => { flash('✅ Quête envoyée aux parents'); toast(true, 'réseau'); celebrate('⚔️ Niveau 3 !'); });
    await check(kid, 'fenetres', { only: '#flash, #toast, .lvlup-badge' });
    await ctx.close();

    expect(bad, `textes illisibles en ${label}`).toEqual([]);
    for (const file of fs.readdirSync(OUT).filter(n => n.endsWith(`-${label}.png`)))
      expect(fs.statSync(`${OUT}/${file}`).size, `${file} ≤ 200 Ko`).toBeLessThanOrEqual(200 * 1024);
  });
}

// Appareil partagé: l'apparence du profil ACTIF s'applique; un profil sans apparence reprend celle de l'appareil
// (dk-appearance d'avant la connexion), jamais celle du profil affiché juste avant.
test('appareil partagé: apparence du profil actif, sinon celle de l\'appareil', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: 'light' });
  const f = await newFamily(request);
  const [emma] = f.family.children;
  expect((await api(request, 'setAppearance', { appearance: { mode: 'dark', accent: 'rose' } }, f.token)).status).toBe(200);
  expect((await api(request, 'setAppearance', { appearance: { mode: 'light', accent: 'ocean' }, childId: emma.id }, f.token)).status).toBe(200);
  const g = await newFamily(request);
  expect((await api(request, 'setAppearance', { appearance: { mode: 'dark', accent: 'violet' }, childId: g.family.children[0].id }, g.token)).status).toBe(200);

  const look = () => page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.style.getPropertyValue('--color-accent')]);
  const DEVICE = ['clair', '#12844d'];         // Forêt, palier 600 en clair
  await instrument(page);
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('dk-appearance', JSON.stringify({ mode: 'light', accent: 'foret' })));
  await page.reload();
  expect(await look()).toEqual(DEVICE);

  const toChild = async (i) => {
    await page.locator('#role-seg label', { hasText: 'Enfant' }).click();
    await page.locator('#child-select').selectOption(String(i));
    await settle(page);
  };
  const toParent = async (fam) => {
    await page.locator('#role-seg label', { hasText: 'Parent' }).click();
    await page.locator('#pu-pass').fill(fam.password);
    await page.getByRole('button', { name: 'Déverrouiller' }).click();
    await settle(page);
  };

  await parentLogin(page, f);
  expect(await look()).toEqual(['bleu-nuit', '#d07399']);   // compte: sombre, Rose (palier 500 en sombre)
  await toChild(0);
  expect(await look()).toEqual(['clair', '#236dca']);       // Emma: clair, Océan
  await toChild(1);
  expect(await look()).toEqual(DEVICE);                     // Lucas: rien → appareil, pas Emma
  await toParent(f);
  expect(await look()).toEqual(['bleu-nuit', '#d07399']);
  await toChild(1);
  expect(await look()).toEqual(DEVICE);                     // parent → Lucas: appareil, pas le parent

  // compte sans apparence: retour de l'enfant (sombre) au parent → appareil
  await page.locator('#role-seg label', { hasText: 'Parent' }).click();
  await page.locator('#pu-pass').fill(f.password);
  await page.getByRole('button', { name: 'Déverrouiller' }).click();
  await settle(page);
  await page.locator('[data-action="logout"]').first().click();
  await settle(page);
  await parentLogin(page, g);
  expect(await look()).toEqual(DEVICE);
  await toChild(0);
  expect(await look()).toEqual(['bleu-nuit', '#a27de6']);   // Emma de g: sombre, Violet
  await toParent(g);
  expect(await look()).toEqual(DEVICE);
});
