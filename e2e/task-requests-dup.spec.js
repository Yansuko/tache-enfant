import { test, expect, settle, newFamily, me, emma, parentLogin, childLogin, tab, syncCycle, task, taskCard } from './helpers.js';

// Bug signalé: l'enfant coche plusieurs quêtes à la suite, le parent reçoit des doublons dans « Tâches en attente ».
const NAMES = ['Faire son lit', 'Ranger sa chambre', 'Mettre la table', 'Brosser les dents'];
const setup = request => newFamily(request, fam => { fam.children[0].tasks = NAMES.map((n, i) => task(n, 10 + i, 5)); });
const check = (page, name) => taskCard(page, name).locator('[data-action="toggle-task"]');
const pendingByTask = fam => {
  const out = {};
  for (const r of fam.taskRequests || []) if (r.status === 'pending') out[r.taskName] = (out[r.taskName] || 0) + 1;
  return out;
};

// Réseau lent: la réponse du premier enregistrement arrive après les autres coches (déterministe).
test('plusieurs quêtes cochées pendant un enregistrement lent: une seule demande par quête, toutes restent cochées', async ({ browser, request }) => {
  const f = await setup(request);
  const childCtx = await browser.newContext({ baseURL: 'http://localhost:3100' });
  const parentCtx = await browser.newContext({ baseURL: 'http://localhost:3100' });
  const child = await childCtx.newPage(), parent = await parentCtx.newPage();
  await child.clock.install(); await parent.clock.install();
  const errors = []; for (const p of [parent, child]) p.on('pageerror', e => errors.push(e.message));
  await childLogin(child, f);

  let release, held = false;
  const gate = new Promise(r => { release = r; });
  await child.route('**/api', async route => {
    const b = route.request().postDataJSON();
    if (held || b?.action !== 'saveFamily' || !(b.family.taskRequests || []).length) return route.continue();
    held = true;
    const res = await route.fetch();
    await gate;
    return route.fulfill({ response: res });
  });

  await check(child, NAMES[0]).click();
  await expect.poll(() => held).toBe(true);
  for (const n of NAMES.slice(1)) await check(child, n).click();
  release();
  await settle(child);
  await syncCycle(child);

  // l'enfant voit toutes ses coches (sinon il recoche et crée une seconde demande)
  for (const n of NAMES) await expect.soft(check(child, n)).toHaveClass(/done/);
  // ...et s'il recoche ce qui paraît non coché (comportement réel), aucune demande en double
  for (const n of NAMES) if (!(await check(child, n).getAttribute('class')).includes('done')) await check(child, n).click();
  await settle(child); await syncCycle(child);

  const server = await me(request, f);
  expect(pendingByTask(server)).toEqual(Object.fromEntries(NAMES.map(n => [n, 1])));

  await parentLogin(parent, f);
  await tab(parent, 'À valider'); await syncCycle(parent);
  await expect(parent.locator('[data-action="approve-task"]')).toHaveCount(NAMES.length);
  expect(errors).toEqual([]);
  await childCtx.close(); await parentCtx.close();
});


// Doublons déjà en base (données d'avant le correctif): le parent n'en voit qu'un, et valider ne crédite qu'une fois.
test('demandes en double déjà en base: une seule carte, XP et or crédités une fois', async ({ page, request }) => {
  const r = { child: 'Emma', taskIndex: 0, taskName: 'Faire son lit', xp: 10, gold: 5, status: 'pending' };
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [task('Faire son lit', 10, 5, { done: true }), task('Ranger sa chambre', 20, 5)];
    fam.taskRequests = [{ ...r, id: 'task_1_a', submittedAt: 1 }, { ...r, id: 'task_1_b', submittedAt: 2 }];
  });
  await parentLogin(page, f);
  await tab(page, 'À valider');
  for (let i = 0; i < 3 && await page.locator('[data-action="approve-task"]').count(); i++) {
    await page.locator('[data-action="approve-task"]').first().click();
    await settle(page);
  }
  await syncCycle(page);
  await expect(page.locator('[data-action="approve-task"]')).toHaveCount(0);
  const e = emma(await me(request, f));
  expect([e.xp, e.gold]).toEqual([10, 105]);
  expect((await me(request, f)).taskRequests.filter(x => x.status === 'approved').map(x => x.id)).toEqual(['task_1_a']);
});
