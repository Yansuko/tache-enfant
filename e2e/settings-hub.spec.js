import { readFileSync } from 'node:fs';
import { test, expect, newFamily, me, api, parentLogin, settle, syncCycle, settings, tab, task } from './helpers.js';

// UX v2, tâche 1: barre parent à 5 onglets et page Réglages en rubriques (blocs de l'ancien Famille/Enfants repris tels quels).
test.beforeEach(async ({ page }) => { await page.clock.install(); });

const RUBRIQUES = ['Apparence et langue', 'Notifications', 'Compte', 'Famille', 'Enfants', 'Barème des appréciations', 'Niveaux'];
const navIds = page => page.locator('nav button').evaluateAll(bs => bs.map(b => b.dataset.tab));
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('barre parent: 5 onglets dans l\'ordre, pastille « À valider », plus d\'onglets Notes/Enfants/Famille', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [task('Lit', 10, 5, { done: true })];
    fam.taskRequests = [{ id: 'tr1', child: 'Emma', taskIndex: 0, taskName: 'Lit', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    fam.gradeRequests = [{ id: 'g1', child: 'Emma', subject: 'Maths', grade: '15', gold: 5, status: 'pending', submittedAt: Date.now() }];
  });
  await parentLogin(page, f);
  expect(await navIds(page)).toEqual(['inbox', 'taches', 'sanctions', 'stats', 'reglages']);
  await expect(page.locator('nav')).toHaveText(/À valider.*Quêtes.*Boutique.*Statistiques.*Réglages/);
  await expect(page.locator('nav button[data-tab="taches"]')).toHaveClass(/active/);           // accueil parent inchangé
  await expect(page.locator('nav button[data-tab="inbox"] .nav-badge')).toHaveText('2');
  await tab(page, 'À valider');
  await expect(page.locator('#main')).toContainText('Maths');                                 // la note à valider
  await expect(page.locator('#main')).toContainText('Lit');                                   // et la tâche cochée
});

test('Réglages: liste des rubriques, chaque rubrique s\'ouvre, bouton retour accessible', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page);
  await expect(page.locator('[data-action="settings-open"]')).toHaveCount(RUBRIQUES.length);
  for (const name of RUBRIQUES) {
    await page.locator('[data-action="settings-open"]', { hasText: name }).click();
    await settle(page);
    await expect(page.locator('#main h2')).toContainText(name);
    const back = page.locator('[data-action="settings-back"]');
    await expect(back).toHaveAttribute('aria-label', 'Retour aux réglages');
    await back.click();
    await settle(page);
    await expect(page.locator('[data-action="settings-open"]')).toHaveCount(RUBRIQUES.length);
  }
});

test('Réglages: apparence, langue et notifications', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page, 'Notifications');
  await page.locator('#email-notif-enabled').check();
  await settle(page);
  expect((await me(request, f)).emailNotifications).toBe(true);

  await settings(page, 'Apparence et langue');
  await page.locator('#ap-self').getByRole('button', { name: 'Sombre' }).click();
  await settle(page);
  expect((await api(request, 'me', {}, f.token)).body.me.appearance.mode).toBe('dark');
  await page.locator('#ap-self select[data-ap-lang]').selectOption('en');
  await settle(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('nav')).toContainText('Settings');
  await expect(page.locator('#main h2')).toContainText('Appearance');                         // rubrique conservée après le re-rendu
  expect((await api(request, 'me', {}, f.token)).body.me.language).toBe('en');
});

test('Réglages: compte (mot de passe), famille (création, changement, invitation) et barème', async ({ page, request }) => {
  const f = await newFamily(request);
  page.on('dialog', d => d.accept());
  await parentLogin(page, f);
  await settings(page, 'Compte');
  await page.locator('#change-password-new').fill('nouveau456');
  await page.locator('#change-password-confirm').fill('nouveau456');
  await page.locator('[data-action="change-password"]').click();
  await settle(page);
  expect((await api(request, 'login', { email: f.email, password: 'nouveau456' })).status).toBe(200);
  await expect(page.locator('#main [data-action="logout"]')).toBeVisible();

  await settings(page, 'Famille');
  const guest = `invite-${Date.now()}@test.fr`;
  await page.locator('#invite-email').fill(guest);
  await page.locator('[data-action="invite-adult"]').click();
  await settle(page);
  expect((await me(request, f)).members).toContain(guest);
  await page.locator('#new-fam-name').fill('Seconde maison');
  await page.locator('[data-action="add-family"]').click();
  await settle(page);
  await expect(page.locator('.topbar')).toContainText('Seconde maison');
  await settings(page, 'Famille');
  await page.locator(`[data-action="switch-family"][data-id="${f.family.id}"]`).click();
  await settle(page);
  await expect(page.locator('.topbar')).toContainText(f.familyName);

  await settings(page, 'Barème des appréciations');
  await page.locator('.scale-row').first().locator('input.scale-value').fill('19');
  await page.locator('[data-action="save-scale"]').click();
  await settle(page);
  expect((await me(request, f)).gradeScale[0].value).toBe(19);
});

test('Réglages > Enfants: ajout, PIN réinitialisé, suppression', async ({ page, request }) => {
  const f = await newFamily(request);
  page.on('dialog', d => d.accept());
  await parentLogin(page, f);
  await settings(page, 'Enfants');
  await page.locator('#new-child-name').fill('Zoé');
  await page.locator('[data-action="add-child"]').click();
  await settle(page);
  expect((await me(request, f)).children.map(c => c.name)).toEqual(['Emma', 'Lucas', 'Zoé']);
  await page.locator('[data-action="reset-child-pin"]').first().click();
  await settle(page);
  expect((await me(request, f)).children[0].pin ?? null).toBeNull();
  await page.locator('[data-action="del-child"]').nth(1).click();
  await settle(page);
  expect((await me(request, f)).children.map(c => c.name)).toEqual(['Emma', 'Zoé']);
});

test('rubrique ouverte conservée: synchro 10 s, changement d\'onglet; un appui sur Réglages revient à la liste', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page, 'Enfants');
  await page.locator('#new-child-name').fill('En cours');
  await page.locator('#new-child-name').blur();
  await syncCycle(page);
  await expect(page.locator('#main h2')).toContainText('Enfants');
  await expect(page.locator('#new-child-name')).toHaveValue('En cours');                     // saisie non perdue
  await page.locator('#new-child-name').fill('');
  await syncCycle(page);
  await expect(page.locator('#main h2')).toContainText('Enfants');
  await tab(page, 'Quêtes');
  await page.locator('nav button[data-tab="reglages"]').click();
  await settle(page);
  await expect(page.locator('#main h2')).toContainText('Enfants');
  await page.locator('nav button[data-tab="reglages"]').click();
  await settle(page);
  await expect(page.locator('[data-action="settings-open"]')).toHaveCount(RUBRIQUES.length);
});

test('anciennes adresses et raccourcis du manifest: chaque ?tab= ouvre le bon onglet (parent et enfant), sans erreur console', async ({ page, browser, request }) => {
  const f = await newFamily(request);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const manifest = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  const shortcuts = manifest.shortcuts.map(s => [new URL(s.url, 'http://x').searchParams.get('tab'), s.url]);
  expect(shortcuts.length).toBeGreaterThan(0);
  await parentLogin(page, f);
  const PARENT = [['famille', 'reglages'], ['enfants', 'reglages'], ['grades', 'inbox'], ['quetes', 'taches'], ['boutique', 'sanctions'],
    ['sanctions', 'sanctions'], ['stats', 'stats'], ['inbox', 'inbox'], ['taches', 'taches'], ['reglages', 'reglages'], ['inconnu', 'taches'],
    ...shortcuts.map(([id]) => [id, id])];          // un raccourci du manifest ouvre son propre onglet
  for (const [old, id] of PARENT) {
    await page.goto(`/?tab=${old}`);
    await page.locator('#pu-pass').fill(f.password);
    await page.locator('#pu-pass').press('Enter');
    await settle(page);
    await expect(page.locator(`nav button[data-tab="${id}"]`), old).toHaveClass(/active/);
    await expect(page.locator('#main'), old).not.toBeEmpty();
    expect(new URL(page.url()).search, old).toBe('');           // l'adresse est nettoyée
  }
  // enfant (session enfant sur l'appareil): anciens ids ramenés aux 3 onglets enfant
  const kid = await (await browser.newContext({ baseURL: 'http://localhost:3100', locale: 'fr-FR' })).newPage();
  kid.on('pageerror', e => errors.push(e.message));
  kid.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await kid.goto('/');
  await kid.getByRole('button', { name: /Enfant/ }).first().click();
  await kid.locator('#ec-famname').fill(f.familyName);
  await kid.locator('#ec-name').fill('Emma');
  await kid.locator('#ec-pin').fill('1234');
  await kid.locator('#ec-remember').check();                  // session enfant mémorisée: les liens rouvrent l'app enfant
  await kid.getByRole('button', { name: 'Se connecter' }).click();
  await expect(kid.locator('#main')).toContainText('Emma');
  for (const [old, id] of [['quetes', 'accueil'], ['grades', 'notes'], ['boutique', 'recompenses'], ['inbox', 'accueil'], ['reglages', 'accueil'], ...shortcuts.map(([o]) => [o, 'accueil'])]) {
    await kid.goto(`/?tab=${old}`);
    await settle(kid);
    await expect(kid.locator(`nav button[data-tab="${id}"]`), `enfant ${old}`).toHaveClass(/active/);
  }
  await kid.context().close();
  expect(errors).toEqual([]);
});

test('focus: ouvrir une rubrique place le focus sur « retour », revenir le remet sur la ligne d\'origine (clavier, focus visible)', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page);
  const row = page.locator('[data-action="settings-open"][data-section]').nth(3);
  const id = await row.getAttribute('data-section');
  await row.focus();
  await page.keyboard.press('Enter');
  await settle(page);
  const back = page.locator('[data-action="settings-back"]');
  await expect(back).toBeFocused();
  expect(await back.evaluate(e => e.matches(':focus-visible'))).toBe(true);
  await page.keyboard.press('Enter');
  await settle(page);
  const again = page.locator(`[data-action="settings-open"][data-section="${id}"]`);
  await expect(again).toBeFocused();
  expect(await page.evaluate(() => [document.activeElement.dataset.section, document.activeElement.matches(':focus-visible')])).toEqual([id, true]);
});

test('sans enfant: Réglages > Enfants s\'ouvre d\'office', async ({ page, request }) => {
  const f = await newFamily(request, fam => { fam.children = []; });
  await parentLogin(page, f);
  await expect(page.locator('nav button[data-tab="reglages"]')).toHaveClass(/active/);
  await expect(page.locator('#new-child-name')).toBeVisible();
});

for (const width of [320, 375]) {
  test(`${width} px: 5 onglets lisibles, aucune rubrique ne déborde, champs ≥ 16 px, retour inversé en rtl`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 740 });
    const f = await newFamily(request);
    await parentLogin(page, f);
    const labels = await page.locator('nav button > span:last-child').evaluateAll(s => s.map(e => {
      const r = e.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect();
      return { t: e.textContent, over: r.left < b.left - 0.5 || r.right > b.right + 0.5 || e.scrollWidth > e.clientWidth + 1 };
    }));
    expect(labels.filter(l => l.over), 'libellés tronqués').toEqual([]);
    for (const b of await page.locator('nav button').all()) {
      const box = await b.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await settings(page);
    expect(await noOverflow(page)).toBe(true);
    for (const name of RUBRIQUES) {
      await settings(page, name);
      expect(await noOverflow(page), name).toBe(true);
      const small = await page.evaluate(() => [...document.querySelectorAll('#main input:not([type=checkbox]), #main select')]
        .filter(e => e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.className));
      expect(small, name).toEqual([]);
    }
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    const arrow = page.locator('[data-action="settings-back"] .rtl-flip');
    expect(await arrow.evaluate(e => getComputedStyle(e).transform)).toMatch(/^matrix\(-1/);
  });
}
