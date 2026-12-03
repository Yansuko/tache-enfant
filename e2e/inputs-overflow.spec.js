import { test, expect, settings, newFamily, parentLogin, childLogin, tab, questTab, addQuestForm, unfoldQuests, settle, instrument, task } from './helpers.js';
import { inputsAudit as audit, SIMS } from './audits.js';

const T0 = Date.now();
const fixture = fam => {
  // 8 quêtes (recherche affichée), toutes fréquences, une terminée
  fam.children[0].tasks = [task('Ranger sa chambre', 10, 5), task('Lire', 5, 2, { done: true, completedAt: T0 }), task('Arroser', 5, 1),
    task('Piscine', 20, 10, { frequency: 'weekly' }), task('Cartable', 5, 2, { frequency: 'weekly' }), task('Gâteau', 10, 5, { frequency: 'monthly' }),
    task('Ranger le garage avec papa et maman tout le samedi après-midi', 30, 15, { frequency: 'unique' }), task('Dents', 5, 1)];
  fam.questList = [{ id: 'q1', icon: '⭐', name: 'Sortir la poubelle', xp: 5, gold: 1, frequency: 'daily' }];
  fam.rewards = [{ id: 'r1', icon: '🍕', name: 'Pizza', cost: 10, lvl: 1 }];
  fam.proposals = [
    { id: 'pq', child: 'Emma', name: 'Laver la voiture', type: 'quest', status: 'pending' },
    { id: 'pr', child: 'Emma', name: 'Piscine', cost: 60, type: 'reward', status: 'pending' },
  ];
  fam.gradeRequests = [
    { id: 'e1', child: 'Emma', subject: 'Mathématiques', grade: '15,5', gold: 10, status: 'approved', submittedAt: T0, approvedAt: T0 },
    { id: 'p1', child: 'Emma', subject: 'Français', grade: '12', gold: 120, status: 'pending', submittedAt: T0 },
  ];
};

test.use({ hasTouch: true });

for (const [width, height] of [[375, 812], [320, 568]]) for (const sim of Object.keys(SIMS)) {
  test(`champs de saisie contenus à ${width} px (${sim}): parent, enfant, connexion`, async ({ page, browser, request }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height });
    const f = await newFamily(request, fixture);
    const bad = [];
    const check = async (p, screen) => { await settle(p); bad.push(...await audit(p, screen, sim)); };

    // connexion / inscription / réinitialisation / connexion enfant
    await instrument(page);
    await page.goto('/');
    await check(page, 'connexion parent');
    await page.locator('[data-action="auth-toggle"]').click();
    await check(page, 'inscription');
    await page.locator('[data-action="auth-toggle"]').click();
    await page.locator('[data-action="show-reset-password"]').click();
    await check(page, 'réinitialisation (email)');
    await page.locator('#reset-email').fill(f.email);
    await page.locator('[data-action="reset-password-step1"]').click();
    await expect(page.locator('#reset-code')).toBeVisible();
    await check(page, 'réinitialisation (code)');
    await page.goto('/');
    await page.getByRole('button', { name: /Enfant/ }).first().click();
    await check(page, 'connexion enfant');

    // parent: tous les onglets, formulaires ouverts
    await parentLogin(page, f);
    await addQuestForm(page);
    await expect(page.locator('#new-task-name')).toBeVisible();
    await check(page, 'parent Quêtes');
    await unfoldQuests(page);
    await check(page, 'parent Quêtes (sections dépliées)');
    await page.locator('#quest-search').fill('ranger');
    await check(page, 'parent Quêtes (recherche)');
    if (sim === 'typique') await page.locator('#quest-groups').screenshot({ path: `docs/ux-screenshots/fr-parent-quetes-recherche-${width}.png` });
    await page.locator('#quest-search').fill('aucune quête ne porte un nom aussi long que celui-ci');
    await check(page, 'parent Quêtes (recherche sans résultat)');
    await page.locator('[data-action="quest-search-clear"]').click();
    for (const name of ['Modèles', 'Rappels', 'Événements']) {
      await questTab(page, name);
      await check(page, `parent Quêtes > ${name}`);
    }
    await expect(page.locator('#ev-start')).toBeVisible();
    await tab(page, 'À valider');
    await check(page, 'parent À valider');
    await page.locator('.inbox-chip', { hasText: 'Lucas' }).click();
    await check(page, 'parent À valider (filtre, vide)');
    await page.locator('.inbox-chip', { hasText: 'Emma' }).click();
    await check(page, 'parent À valider (filtre Emma)');
    await tab(page, 'Boutique');
    await check(page, 'parent Boutique');
    await tab(page, 'Statistiques');
    await check(page, 'parent Statistiques');
    await page.locator('.grade-approved [data-action="edit-grade"]').click();     // historique des notes: Statistiques > Notes
    await expect(page.locator('#grade-edit-e1')).toBeVisible();
    await check(page, 'parent Notes');
    await settings(page);
    await check(page, 'parent Réglages');
    for (const r of ['Apparence', 'Notifications', 'Compte', 'Famille', 'Enfants', 'Barème']) {
      await settings(page, r);
      await check(page, `parent Réglages > ${r}`);
    }
    await settings(page, 'Apparence');
    await page.screenshot({ path: `test-results/inputs-famille-${width}-${sim.replace(' ', '-')}.png`, fullPage: true });
    await questTab(page, 'Rappels');
    await page.locator('.card', { has: page.locator('#rem-time') }).screenshot({ path: `test-results/inputs-rappel-${width}-${sim.replace(' ', '-')}.png` });

    // saisie du PIN (enfant sur l'appareil parent), puis déverrouillage parent
    await page.locator('#role-seg label', { hasText: 'Enfant' }).click();
    await page.getByRole('button', { name: /mon code/ }).click();
    await expect(page.locator('#pin-input-1')).toBeVisible();
    await check(page, 'saisie du PIN');
    await page.reload();
    await expect(page.locator('#pu-pass')).toBeVisible();
    await check(page, 'déverrouillage parent');

    // création du PIN (enfant sans code)
    const opts = { baseURL: 'http://localhost:3100', viewport: { width, height }, hasTouch: true };
    const g = await newFamily(request, fam => { fam.children[0].pin = null; });
    const pctx = await browser.newContext(opts);
    const p2 = await pctx.newPage();
    await parentLogin(p2, g);
    await p2.locator('#role-seg label', { hasText: 'Enfant' }).click();
    await p2.getByRole('button', { name: /Créer mon code/ }).click();
    await expect(p2.locator('#pin-input-2')).toBeVisible();
    await check(p2, 'création du PIN');
    await pctx.close();

    // enfant
    const ctx = await browser.newContext(opts);
    const kid = await ctx.newPage();
    await childLogin(kid, f);
    await check(kid, 'enfant Quêtes');
    await kid.locator('[data-action="toggle-task"]').first().click();
    await check(kid, 'enfant Quêtes (quête cochée, Terminées)');
    await tab(kid, 'Notes');
    await check(kid, 'enfant Notes');
    await tab(kid, 'Boutique');
    await check(kid, 'enfant Boutique');
    await ctx.close();

    expect(bad, `champs qui débordent à ${width} px (${sim})`).toEqual([]);
  });
}
