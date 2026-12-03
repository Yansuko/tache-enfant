import { test, expect, newFamily, me, emma, api, parentLogin, tab, questTab, addQuestForm, settle, syncCycle, settings, task, taskCard } from './helpers.js';

test.beforeEach(async ({ page }) => { await page.clock.install(); });

const T0 = Date.UTC(2026, 10, 10, 12);
const lucas = fam => fam.children.find(c => c.name === 'Lucas');
// une demande de chaque type, Emma et Lucas
const full = fam => {
  fam.children[0].tasks = [task('Faire son lit', 10, 5, { done: true })];
  fam.children[1].tasks = [task('Ranger', 20, 4, { done: true })];
  fam.taskRequests = [
    { id: 'tr2', child: 'Lucas', taskIndex: 0, taskName: 'Ranger', xp: 20, gold: 4, status: 'pending', submittedAt: T0 + 5000 },
    { id: 'tr1', child: 'Emma', taskIndex: 0, taskName: 'Faire son lit', xp: 10, gold: 5, status: 'pending', submittedAt: T0 },
  ];
  fam.gradeRequests = [{ id: 'g1', child: 'Emma', subject: 'Maths', grade: '14', gold: 10, status: 'pending', submittedAt: T0 }];
  fam.rewards = [{ id: 'r-pizza', icon: '🍕', name: 'Pizza', cost: 40, lvl: 1 }];
  fam.requests = [{ id: `req_${T0}_a`, child: 'Emma', rewardId: 'r-pizza', icon: '🍕', name: 'Pizza', cost: 40, status: 'pending' }];
  fam.proposals = [
    { icon: '⭐', name: 'Arroser les plantes', child: 'Lucas', status: 'pending', type: 'quest', proposedAt: T0 },
    { child: 'Emma', name: 'Aller à la piscine', cost: 60, type: 'reward', status: 'pending' },
  ];
};
const badge = page => page.locator('nav [data-tab="inbox"] .nav-badge');
const group = (page, type) => page.locator(`.inbox-group[data-type="${type}"]`);

test('liste groupée par type avec compteurs, plus ancien d\'abord, pastille = total', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await expect(badge(page)).toHaveText('6');
  await tab(page, 'À valider');
  await expect(page.locator('.inbox-group')).toHaveCount(5);
  await expect(page.locator('.inbox-group > h3')).toHaveText([/Tâches en attente \(2\)/, /Notes \(1\)/, /Achats \(1\)/, /Quêtes proposées \(1\)/, /Récompenses proposées \(1\)/]);
  await expect(group(page, 'tasks').locator('.card-title')).toHaveText(['Faire son lit', 'Ranger']);   // ancien d'abord
  await expect(group(page, 'tasks').locator('.card').first()).toContainText('Emma');
  await expect(group(page, 'grades')).toContainText('Emma');
});

test('valider/refuser une tâche: XP et or crédités, la pastille baisse', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await tab(page, 'À valider');
  await group(page, 'tasks').locator('.card', { hasText: 'Faire son lit' }).getByRole('button', { name: 'Valider', exact: true }).click();
  await settle(page);
  let fam = await me(request, f);
  expect([emma(fam).xp, emma(fam).gold]).toEqual([10 + 30, 105 + 15]);   // + bonus de mission (seule quête du jour)
  expect(fam.taskRequests.find(r => r.id === 'tr1').status).toBe('approved');
  await expect(badge(page)).toHaveText('5');
  await expect(page.locator('#pending-live')).toHaveText('5 en attente');
  // refus de la tâche de Lucas (pas l'enfant actif): sa quête est décochée
  await group(page, 'tasks').locator('.card', { hasText: 'Ranger' }).getByRole('button', { name: 'Refuser' }).click();
  await settle(page);
  fam = await me(request, f);
  expect(fam.taskRequests.find(r => r.id === 'tr2').status).toBe('rejected');
  expect(lucas(fam).tasks[0].done).toBe(false);
  expect(emma(fam).tasks[0].done).toBe(true);
  await expect(group(page, 'tasks')).toHaveCount(0);
  await expect(badge(page)).toHaveText('4');
});

test('note corrigée puis approuvée: or crédité; refus d\'achat', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await tab(page, 'À valider');
  await page.locator('#grade-note-g1').fill('abc');
  await group(page, 'grades').getByRole('button', { name: 'Approuver' }).click();
  await settle(page);
  await expect(group(page, 'grades').locator('.grade-error')).toBeVisible();
  await page.locator('#grade-note-g1').fill('16');
  await page.locator('#grade-gold-g1').fill('12');
  await group(page, 'grades').getByRole('button', { name: 'Approuver' }).click();
  await settle(page);
  const fam = await me(request, f);
  expect(fam.gradeRequests[0]).toMatchObject({ status: 'approved', grade: '16', submittedGrade: '14', gold: 12 });
  expect(emma(fam).gold).toBe(112);
  await expect(group(page, 'grades')).toHaveCount(0);

  await group(page, 'purchases').getByRole('button', { name: 'Refuser' }).click();
  await settle(page);
  expect((await me(request, f)).requests[0].status).toBe('refused');
  expect(emma(await me(request, f)).gold).toBe(112);
});

test('achat approuvé: or débité', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await tab(page, 'À valider');
  await expect(group(page, 'purchases')).toContainText('Emma veut acheter : Pizza (40 🪙)');
  await group(page, 'purchases').getByRole('button', { name: 'Approuver' }).click();
  await settle(page);
  const fam = await me(request, f);
  expect(fam.requests[0].status).toBe('approved');
  expect(emma(fam).gold).toBe(60);
  await expect(badge(page)).toHaveText('5');
});

test('proposition de quête acceptée → modèle; proposition de récompense avec prix modifié (saisie gardée après synchro)', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await tab(page, 'À valider');
  const q = group(page, 'questProposals');
  await q.locator('input[class*="quest-xp-"]').fill('25');
  await q.locator('input[class*="quest-gold-"]').fill('8');
  await q.getByRole('button', { name: 'Accepter' }).click();
  await settle(page);
  let fam = await me(request, f);
  expect(fam.questList).toEqual([expect.objectContaining({ name: 'Arroser les plantes', xp: 25, gold: 8, child: 'Lucas' })]);
  expect(fam.proposals[0].status).toBe('approved');

  const r = group(page, 'rewardProposals');
  await r.locator('input[class*="reward-cost-"]').fill('45');
  await syncCycle(page);
  await expect(r.locator('input[class*="reward-cost-"]')).toHaveValue('45');
  await r.locator('input[class*="reward-lvl-"]').fill('2');
  await r.getByRole('button', { name: 'Accepter' }).click();
  await settle(page);
  fam = await me(request, f);
  expect(fam.rewards.find(x => x.name === 'Aller à la piscine')).toMatchObject({ cost: 45, lvl: 2 });
  expect(fam.proposals[1].status).toBe('approved');
});

test('saisie en cours conservée quand une autre carte est validée (re-rendu)', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await tab(page, 'À valider');
  await page.locator('#grade-note-g1').fill('17');
  await group(page, 'rewardProposals').locator('input[class*="reward-cost-"]').fill('33');
  await group(page, 'tasks').locator('.card', { hasText: 'Faire son lit' }).getByRole('button', { name: 'Valider', exact: true }).click();
  await settle(page);
  await expect(page.locator('#grade-note-g1')).toHaveValue('17');
  await expect(group(page, 'rewardProposals').locator('input[class*="reward-cost-"]')).toHaveValue('33');
});

test('filtre par enfant (pastilles), conservé après synchro', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  await tab(page, 'À valider');
  const chips = page.locator('.inbox-chips label');
  await expect(chips).toHaveText(['Tous6', 'Emma4', 'Lucas2']);
  await chips.filter({ hasText: 'Lucas' }).click();
  await settle(page);
  await expect(page.locator('.inbox-group')).toHaveCount(2);
  await expect(page.locator('#main')).not.toContainText('Faire son lit');
  await syncCycle(page);
  await expect(page.locator('.inbox-group')).toHaveCount(2);
  await expect(page.locator('input[name="inbox-child"]:checked')).toHaveValue('Lucas');
  await expect(badge(page)).toHaveText('6');      // la pastille compte tout
  await chips.filter({ hasText: 'Tous' }).click();
  await settle(page);
  await expect(page.locator('.inbox-group')).toHaveCount(5);
});

test('un seul enfant: pas de filtre; rien en attente: état vide et pas de pastille', async ({ page, request }) => {
  const f = await newFamily(request, fam => { fam.children = fam.children.slice(0, 1); });
  await parentLogin(page, f);
  await expect(badge(page)).toHaveCount(0);
  await tab(page, 'À valider');
  await expect(page.locator('.inbox-chips')).toHaveCount(0);
  await expect(page.locator('.inbox-empty')).toContainText('Rien à valider');
});

test('pastille mise à jour par la synchro (demande créée sur un autre appareil)', async ({ page, request }) => {
  const f = await newFamily(request, fam => { fam.children[0].tasks = [task('Faire son lit', 10, 5)]; });
  await parentLogin(page, f);
  await addQuestForm(page);
  await expect(badge(page)).toHaveCount(0);
  const fam = await me(request, f);
  fam.taskRequests = [{ id: 'trx', child: 'Emma', taskIndex: 0, taskName: 'Faire son lit', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
  fam.children[0].tasks[0].done = true;
  expect((await api(request, 'saveFamily', { family: fam }, f.token)).status).toBe(200);
  await syncCycle(page);
  await expect(badge(page)).toHaveText('1');
  await expect(page.locator('#pending-live')).toHaveText('1 en attente');
  // saisie en cours: le rendu est différé mais la pastille suit
  await page.locator('#new-task-name').fill('brouillon');
  fam.gradeRequests = [{ id: 'gx', child: 'Emma', subject: 'Maths', grade: '12', gold: 5, status: 'pending', submittedAt: Date.now() }];
  const cur = await me(request, f);
  cur.gradeRequests = fam.gradeRequests;
  expect((await api(request, 'saveFamily', { family: cur }, f.token)).status).toBe(200);
  await syncCycle(page);
  await expect(page.locator('#new-task-name')).toHaveValue('brouillon');
  await expect(badge(page)).toHaveText('2');
  // la zone annoncée est persistante (hors de la barre redessinée)
  expect(await page.evaluate(() => document.getElementById('nav').contains(document.getElementById('pending-live')))).toBe(false);
  await expect(page.locator('#pending-live')).toHaveAttribute('aria-live', 'polite');
});

test('plus rien d\'actionnable dans Quêtes, Boutique ni Statistiques', async ({ page, request }) => {
  const f = await newFamily(request, full);
  await parentLogin(page, f);
  const actions = '[data-action="approve-task"], [data-action="reject-task"], [data-action="approve"], [data-action="refuse"], [data-action="approve-grade"], [data-action="refuse-grade"], [data-action="approve-quest-proposal"], [data-action="approve-proposal"], [data-action="refuse-proposal"], [id^="grade-note-"]';
  for (const name of ['Quêtes', 'Boutique', 'Statistiques']) {
    await tab(page, name);
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.locator(actions)).toHaveCount(0);
  }
  for (const name of ['Modèles', 'Rappels', 'Événements']) {
    await questTab(page, name);
    await expect(page.locator(actions)).toHaveCount(0);
  }
  await tab(page, 'À valider');
  await expect(page.locator(actions)).not.toHaveCount(0);
});

test('Boutique: historique des achats', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    full(fam);
    fam.requests.push({ id: `req_${T0 - 1000}_b`, child: 'Lucas', rewardId: 'r-pizza', icon: '🍕', name: 'Pizza', cost: 40, status: 'approved' });
  });
  await parentLogin(page, f);
  await tab(page, 'Boutique');
  const h = page.locator('.purchase-history');
  await expect(h).toContainText('Historique des achats');
  await expect(h).toContainText('Lucas');
  await expect(h).not.toContainText('Emma');     // la demande en attente n'est pas un achat
});

test('Statistiques > Notes: historique par enfant, sans notes à valider, « ✏️ Modifier »', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    fam.gradeRequests = [
      { id: 'e1', child: 'Emma', subject: 'Maths', grade: '15', gold: 10, status: 'approved', submittedAt: T0, approvedAt: T0 },
      { id: 'e2', child: 'Emma', subject: 'Histoire', grade: '12', gold: 5, status: 'pending', submittedAt: T0 },
    ];
  });
  await parentLogin(page, f);
  await tab(page, 'Statistiques');
  await expect(page.locator('[data-xs-tab="grades"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.grade-section')).toHaveCount(2);
  await expect(page.locator('.grade-section', { hasText: 'Emma' }).locator('.grade-approved .card-title')).toHaveText(['Maths']);
  await expect(page.locator('#grade-note-e2')).toHaveCount(0);
  await page.locator('[data-action="edit-grade"]').click();
  await settle(page);
  await page.locator('#grade-edit-e1').fill('18');
  await page.locator('[data-action="save-grade-edit"]').click();
  await settle(page);
  expect((await me(request, f)).gradeRequests.find(g => g.id === 'e1')).toMatchObject({ grade: '18', submittedGrade: '15' });
  // autre onglet de stats: l'historique des notes est masqué
  await page.locator('[data-xs-tab="rewards"]').click();
  await expect(page.locator('.grade-section').first()).toBeHidden();
});

test('enfant supprimé: sa quête cochée quitte « À valider », la pastille baisse, même après synchro', async ({ page, request }) => {
  const f = await newFamily(request, full);
  page.on('dialog', d => d.accept());
  await parentLogin(page, f);
  await expect(badge(page)).toHaveText('6');
  await settings(page, 'Enfants');
  await page.locator('[data-action="del-child"]').nth(1).click();           // Lucas
  await settle(page);
  await expect(badge(page)).toHaveText('4');                                // sa quête cochée et sa proposition
  await tab(page, 'À valider');
  await expect(page.locator('#main')).not.toContainText('Ranger');
  await expect(page.locator('.inbox-chip')).toHaveCount(0);                 // un seul enfant: plus de filtre
  await syncCycle(page);
  await expect(badge(page)).toHaveText('4');
  await expect(page.locator('#main')).not.toContainText('Ranger');
  const fam = await me(request, f);
  expect(fam.taskRequests.filter(r => r.child === 'Lucas' && r.status === 'pending')).toEqual([]);
});

test('refuser une demande dont la quête a changé de place ne décoche jamais une autre quête', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    // la demande pointe l'index 0, mais « Arroser » (cochée, en attente aussi) y est maintenant: « Faire son lit » est en 1
    fam.day = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });   // jour en cours: rien n'est remis à faire
    fam.children[0].tasks = [task('Arroser', 5, 1, { done: true }), task('Faire son lit', 10, 5, { done: true })];
    fam.taskRequests = [
      { id: 'tr1', child: 'Emma', taskIndex: 0, taskName: 'Faire son lit', xp: 10, gold: 5, status: 'pending', submittedAt: T0 },
      { id: 'tr0', child: 'Emma', taskIndex: 0, taskName: 'Arroser', xp: 5, gold: 1, status: 'pending', submittedAt: T0 + 1000 },
    ];
  });
  await parentLogin(page, f);
  await tab(page, 'À valider');
  expect(await page.evaluate(() => state.children[0].tasks.map(t => t.done))).toEqual([true, true]);
  await page.locator('.card', { hasText: 'Faire son lit' }).locator('[data-action="reject-task"]').click();   // la plus ancienne
  await settle(page);
  const fam = await me(request, f);
  expect(emma(fam).tasks.map(t => `${t.name}${t.done ? '✓' : '·'}`)).toEqual(['Arroser✓', 'Faire son lit·']);
  expect(fam.taskRequests.map(r => `${r.taskName}:${r.status}`)).toEqual(['Faire son lit:rejected', 'Arroser:pending']);
});
