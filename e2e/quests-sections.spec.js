import { test, expect, settle, newFamily, me, emma, parentLogin, childLogin, tab, syncCycle, task, api } from './helpers.js';

test.beforeEach(async ({ page }) => { await page.clock.install(); });

const FREQ = ['daily', 'weekly', 'monthly', 'unique'];
// 30 quêtes pour Emma: 8 quotidiennes (2 faites), 8 hebdo (1 faite), 7 mensuelles (1 faite), 7 uniques; Lucas: 3 quêtes
const thirty = fam => {
  const list = [];
  for (let i = 0; i < 30; i++) {
    const frequency = i < 8 ? 'daily' : i < 16 ? 'weekly' : i < 23 ? 'monthly' : 'unique';
    const done = [0, 1, 8, 16].includes(i);   // une unique terminée disparaît au renouvellement (Rollover)
    list.push(task(`Quête ${String(i).padStart(2, '0')}`, 10, 5, { frequency, done, completedAt: done ? Date.now() : null }));
  }
  list[3].name = 'Débarrasser la table'; list[3].id = 't-debarrasser';
  delete list[4].frequency;   // fréquence absente = quotidienne
  fam.children[0].tasks = list;
  fam.children[1].tasks = [task('Nourrir le chat', 10, 5), task('Lire', 10, 5, { frequency: 'weekly' }), task('Arroser', 10, 5, { frequency: 'monthly' })];
};
const group = (page, freq) => page.locator(`#main .quest-group[data-freq="${freq}"]`);
const head = (page, freq) => group(page, freq).locator('.quest-group-head');
const rows = (page, freq) => group(page, freq).locator('[data-action="toggle-task"]');
// rechargement: l'espace parent se reverrouille (mot de passe)
const reloadParent = async (page, f) => {
  await page.reload();
  await page.locator('#pu-pass').fill(f.password);
  await page.locator('[data-action="unlockParent"]').click();
  await settle(page);
};
const section = async (page, name) => { await page.getByRole('tab', { name }).click(); await settle(page); };

test('parent: 30 quêtes groupées par fréquence, compteurs, « Terminées » repliée en bas, replis mémorisés après rechargement', async ({ page, request }) => {
  const f = await newFamily(request, thirty);
  await parentLogin(page, f);
  await tab(page, 'Quêtes');
  await expect(page.getByRole('tablist')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Quêtes' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#main .quest-group')).toHaveCount(5);
  expect(await page.locator('#main .quest-group').evaluateAll(g => g.map(x => x.dataset.freq))).toEqual([...FREQ, 'done']);
  await expect(head(page, 'daily')).toContainText('Quotidiennes');
  await expect(head(page, 'daily')).toContainText('2/8 terminées');
  await expect(head(page, 'weekly')).toContainText('Hebdomadaires');
  await expect(head(page, 'monthly')).toContainText('1/7 terminées');
  await expect(head(page, 'unique')).toContainText('0/7 terminées');
  await expect(head(page, 'unique')).toContainText('Uniques');
  await expect(rows(page, 'daily')).toHaveCount(6);
  await expect(rows(page, 'weekly')).toHaveCount(7);
  await expect(head(page, 'done')).toContainText('Terminées (4)');
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'false');
  await expect(rows(page, 'done').first()).toBeHidden();

  // repli à la souris, puis au clavier (Entrée, Espace)
  await head(page, 'weekly').click();
  await expect(head(page, 'weekly')).toHaveAttribute('aria-expanded', 'false');
  await expect(rows(page, 'weekly').first()).toBeHidden();
  await head(page, 'done').focus();
  await page.keyboard.press('Enter');
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'true');
  await expect(rows(page, 'done')).toHaveCount(4);
  await expect(rows(page, 'done').first()).toBeVisible();
  await head(page, 'monthly').focus();
  await page.keyboard.press(' ');
  await expect(head(page, 'monthly')).toHaveAttribute('aria-expanded', 'false');
  await expect(head(page, 'monthly')).toBeFocused();

  // repli propre à chaque enfant
  await page.locator('#main .seg-opt', { hasText: 'Lucas' }).click();
  await settle(page);
  await expect(head(page, 'weekly')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#main .seg-opt', { hasText: 'Emma' }).click();
  await settle(page);

  await reloadParent(page, f);
  await tab(page, 'Quêtes');
  await expect(head(page, 'weekly')).toHaveAttribute('aria-expanded', 'false');
  await expect(head(page, 'monthly')).toHaveAttribute('aria-expanded', 'false');
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'true');
  await expect(head(page, 'daily')).toHaveAttribute('aria-expanded', 'true');
});

test('recherche dès 8 quêtes (casse/accents), effacement; la synchro 10 s ne perd ni la saisie, ni le focus, ni les replis', async ({ page, request }) => {
  const f = await newFamily(request, thirty);
  await parentLogin(page, f);
  await tab(page, 'Quêtes');
  const search = page.locator('#quest-search');
  await expect(search).toBeVisible();
  await expect(page.getByLabel('Rechercher une quête')).toBeVisible();
  await head(page, 'weekly').click();

  await search.pressSequentially('DEBARR');
  await expect(search).toBeFocused();
  await expect(page.locator('#main [data-action="toggle-task"]')).toHaveCount(1);
  await expect(group(page, 'daily')).toContainText('Débarrasser la table');
  await expect(page.locator('#main .quest-group')).toHaveCount(1);

  // un autre appareil ajoute une quête: la synchro ne redessine pas pendant la saisie
  const fam = await me(request, f);
  emma(fam).tasks.push(task('Débarrasser le lave-vaisselle', 10, 5));
  expect((await api(request, 'saveFamily', { family: fam }, f.token)).status).toBe(200);
  await syncCycle(page);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('DEBARR');
  await search.press('End');
  await search.pressSequentially(' ');
  await expect(search).toHaveValue('DEBARR ');

  // focus ailleurs: la synchro redessine, la recherche et les replis restent
  await search.fill('débarrasser');
  await page.locator('#main h2').click();
  await syncCycle(page);
  await expect(search).toHaveValue('débarrasser');
  await expect(page.locator('#main [data-action="toggle-task"]')).toHaveCount(2);
  await search.fill('zzz');
  await expect(page.locator('#main')).toContainText('Aucune quête ne correspond à « zzz ».');
  await page.getByRole('button', { name: 'Effacer la recherche' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(head(page, 'weekly')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#main .quest-group')).toHaveCount(5);

  // moins de 8 quêtes: pas de recherche
  await page.locator('#main .seg-opt', { hasText: 'Lucas' }).click();
  await settle(page);
  await expect(search).toHaveCount(0);
});

test('ajout via « + Ajouter une quête »: formulaire replié, enregistré puis vidé et refermé', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await tab(page, 'Quêtes');
  const toggle = page.locator('[data-action="quest-add-toggle"]');
  await expect(toggle).toHaveText('+ Ajouter une quête à Emma');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#new-task-name')).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#new-task-name')).toBeFocused();
  await page.locator('#new-task-name').fill('Sortir le chien');
  await page.locator('#new-task-xp').fill('15');
  await page.locator('#new-task-freq').selectOption('weekly');
  await page.locator('[data-action="add-task"]').click();
  await settle(page);
  await expect(group(page, 'weekly')).toContainText('Sortir le chien');
  await expect(page.locator('#new-task-name')).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(emma(await me(request, f)).tasks.map(t => [t.name, t.frequency])).toEqual([['Sortir le chien', 'weekly']]);
  await toggle.click();
  await expect(page.locator('#new-task-name')).toHaveValue('');
  await expect(page.locator('#new-task-freq')).toHaveValue('daily');
});

test('ajout pendant une recherche et avec la section repliée: recherche vidée, section dépliée, confirmation, pas de doublon', async ({ page, request }) => {
  const f = await newFamily(request, thirty);
  await parentLogin(page, f);
  await tab(page, 'Quêtes');
  await head(page, 'weekly').click();                                  // section hebdomadaire repliée
  await expect(head(page, 'weekly')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#quest-search').fill('lit');
  await page.locator('[data-action="quest-add-toggle"]').click();
  await page.locator('#new-task-name').fill('Vaisselle');
  await page.locator('#new-task-xp').fill('10');
  await page.locator('#new-task-freq').selectOption('weekly');
  await page.locator('[data-action="add-task"]').click();
  await settle(page);
  await expect(page.locator('#quest-search')).toHaveValue('');
  await expect(head(page, 'weekly')).toHaveAttribute('aria-expanded', 'true');
  await expect(group(page, 'weekly').getByText('Vaisselle')).toBeVisible();
  await expect(page.locator('#flash')).toHaveAttribute('role', 'status');
  await expect(page.locator('#flash')).toBeVisible();
  await expect(page.locator('#flash')).toContainText('Vaisselle');
  await expect(page.locator('#flash')).toContainText('Hebdomadaires');
  await expect(page.locator('#new-task-name')).toBeHidden();             // formulaire replié
  await syncCycle(page);
  await expect(group(page, 'weekly').getByText('Vaisselle')).toBeVisible();
  expect(emma(await me(request, f)).tasks.filter(t => t.name === 'Vaisselle')).toHaveLength(1);
});

test('sections Modèles, Rappels, Événements: actions existantes, section mémorisée après rechargement, flèches du clavier', async ({ page, request }) => {
  const f = await newFamily(request, fam => { fam.children[0].tasks = [task('Ranger la chambre', 10, 5)]; });
  await parentLogin(page, f);
  await tab(page, 'Quêtes');
  await expect(page.locator('#qd-name')).toHaveCount(0);
  await expect(page.locator('[data-action="add-reminder"]')).toHaveCount(0);
  await expect(page.locator('#ev-name')).toHaveCount(0);

  await section(page, 'Modèles');
  await expect(page.getByRole('tab', { name: 'Modèles' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#new-task-name')).toHaveCount(0);
  await page.locator('#qd-name').fill('Mettre la table');
  await page.locator('#qd-xp').fill('12');
  await page.locator('[data-action="add-quest-def"]').click();
  await settle(page);
  await page.locator('#main .seg-opt', { hasText: 'Lucas' }).click();
  await settle(page);
  await page.locator('[data-action="assign-quest"]').click();
  await settle(page);
  const fam = await me(request, f);
  expect(fam.questList.map(q => q.name)).toEqual(['Mettre la table']);
  expect(fam.children.find(c => c.name === 'Lucas').tasks.map(t => t.name)).toEqual(['Mettre la table']);

  await section(page, 'Rappels');
  await page.locator('#rem-child').selectOption({ label: 'Emma' });
  await page.locator('input[name="rem-day"][value="0"]').check();
  await page.locator('[data-action="add-reminder"]').click();
  await settle(page);
  await expect(page.locator('.reminder-row')).toHaveCount(1);

  await section(page, 'Événements');
  await page.locator('#ev-name').fill('Vacances');
  await page.locator('#ev-xp').selectOption('2');
  await page.locator('[data-action="save-event"]').click();
  await settle(page);
  await expect(page.locator('.event-row')).toContainText('Vacances');
  expect((await me(request, f)).reminders).toHaveLength(1);

  await reloadParent(page, f);
  await tab(page, 'Quêtes');
  await expect(page.getByRole('tab', { name: 'Événements' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.event-row')).toContainText('Vacances');

  await page.getByRole('tab', { name: 'Événements' }).focus();
  await page.keyboard.press('ArrowRight');          // dernier → premier
  await settle(page);
  await expect(page.getByRole('tab', { name: 'Quêtes' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Quêtes' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await settle(page);
  await expect(page.getByRole('tab', { name: 'Événements' })).toBeFocused();
});

test('enfant: quêtes groupées, « Terminées (n) » dépliée jusqu\'à 3 puis repliée, choix mémorisé, validation inchangée', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [task('Ranger la chambre', 10, 5), task('Lire', 10, 5, { frequency: 'weekly' }), task('Arroser', 10, 5),
      task('Nourrir le chat', 10, 5), task('Brosser les dents', 10, 5, { done: true, completedAt: Date.now() })];
  });
  await childLogin(page, f);
  await expect(page.locator('#main .quest-group')).toHaveCount(3);
  expect(await page.locator('#main .quest-group').evaluateAll(g => g.map(x => x.dataset.freq))).toEqual(['daily', 'weekly', 'done']);
  await expect(head(page, 'done')).toContainText('Terminée (1)');
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'true');     // ≤ 3: dépliée, la quête reste visible
  await expect(page.locator('#main')).toContainText('Mission du jour');

  await rows(page, 'daily').first().click();          // cochée: demande de validation, rangée dans Terminées
  await settle(page);
  await expect(head(page, 'done')).toContainText('Terminées (2)');
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'true');
  await expect(rows(page, 'done')).toHaveCount(2);
  await expect(page.locator('#flash')).toHaveAttribute('role', 'status');      // confirmation annoncée (aria-live)
  await expect(page.locator('#flash')).toBeVisible();
  await expect(page.locator('#flash')).toContainText('Ranger la chambre');
  await expect(page.locator('#flash')).toContainText('Terminées');
  await expect(group(page, 'done')).toHaveClass(/quest-just-done/);           // repère visuel discret
  expect(await group(page, 'done').evaluate(e => getComputedStyle(e).animationName)).not.toBe('none');
  const fam = await me(request, f);
  expect(fam.taskRequests.filter(r => r.status === 'pending').map(r => r.taskName)).toEqual(['Ranger la chambre']);

  for (let n = 0; n < 2; n++) { await rows(page, 'daily').first().click(); await settle(page); }
  await expect(head(page, 'done')).toContainText('Terminées (4)');
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'false');   // au-delà de 3: repliée
  await expect(page.locator('#flash')).toContainText('Terminées');             // la confirmation dit où elle est

  await head(page, 'done').click();                   // choix de l'enfant mémorisé
  await expect(rows(page, 'done')).toHaveCount(4);
  await childLogin(page, f);                          // nouvelle session sur le même appareil
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'true');
  await head(page, 'done').click();
  await childLogin(page, f);
  await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'false');
});

test('enfant: confirmation sans animation si prefers-reduced-motion, en anglais via t()', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const f = await newFamily(request, fam => { fam.children[0].tasks = [task('Tidy up', 10, 5), task('Read', 10, 5)]; }, { lang: 'en' });
  // tâche 3 (langues): un nouvel enfant suit la langue du système (auto); on lui donne l'anglais explicitement
  expect((await api(request, 'setLanguage', { language: 'en', childId: f.family.children[0].id }, f.token)).status).toBe(200);
  await childLogin(page, f);
  await rows(page, 'daily').first().click();
  await settle(page);
  await expect(page.locator('#flash')).toContainText('Tidy up');
  await expect(page.locator('#flash')).toContainText('Done');
  await expect(group(page, 'done')).toHaveClass(/quest-just-done/);
  expect(await group(page, 'done').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  async function swipe(page, from, dx) {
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
  }

  test('swipe entre enfants depuis une section repliable et depuis Modèles', async ({ page, request }) => {
    const f = await newFamily(request, thirty);
    await parentLogin(page, f);
    await tab(page, 'Quêtes');
    const kid = page.locator('#main input[name=child]:checked');
    await swipe(page, '#main .quest-group-head', -150);
    await expect(kid).toHaveValue('1');
    await expect(page.locator('#main')).toContainText('Quêtes de Lucas');
    await swipe(page, '#main .quest-group-body', 150);
    await expect(kid).toHaveValue('0');
    await section(page, 'Modèles');
    await swipe(page, '#main h2', -150);
    await expect(kid).toHaveValue('1');
  });

  for (const width of [320, 375]) {
    test(`${width} px: sections et listes sans débordement, champs ≥ 16 px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 800 });
      const f = await newFamily(request, thirty);
      await parentLogin(page, f);
      await tab(page, 'Quêtes');
      await page.locator('[data-action="quest-add-toggle"]').click();
      await head(page, 'done').click();
      for (const name of ['Quêtes', 'Modèles', 'Rappels', 'Événements']) {
        await section(page, name);
        const r = await page.evaluate(W => ({
          scroll: document.documentElement.scrollWidth,
          right: Math.max(...[...document.querySelectorAll('#main *')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().right)),
          small: [...document.querySelectorAll('#main input:not([type=checkbox]):not([type=radio]), #main select')].filter(e => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id),
        }), width);
        expect(r.scroll, name).toBeLessThanOrEqual(width);
        expect(r.right, name).toBeLessThanOrEqual(width + 0.5);
        expect(r.small, name).toEqual([]);
      }
    });
  }
});

for (const raw of ['true', '5', '"x"', '[1]']) {
  test(`dk-quest-folds corrompu (${raw}): replis par défaut, un clic replie et mémorise, aucune erreur`, async ({ page, request }) => {
    const f = await newFamily(request, thirty);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', 1); localStorage.setItem('dk-quest-folds', v); } }, raw);
    await parentLogin(page, f);
    await tab(page, 'Quêtes');
    await expect(head(page, 'daily')).toHaveAttribute('aria-expanded', 'true');
    await expect(head(page, 'done')).toHaveAttribute('aria-expanded', 'false');
    await head(page, 'daily').click();
    await expect(head(page, 'daily')).toHaveAttribute('aria-expanded', 'false');
    expect(Object.values(await page.evaluate(() => JSON.parse(localStorage.getItem('dk-quest-folds'))))).toEqual([false]);
    expect(errors).toEqual([]);
  });
}
