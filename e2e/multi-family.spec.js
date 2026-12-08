import { test, expect, newFamily, me, api, parentLogin, childLogin, tab, settle, syncCycle, settings, task } from './helpers.js';

// Un parent qui gère plusieurs familles: bascule, isolation des données, synchro de la famille ACTIVE.
test.beforeEach(async ({ page }) => { await page.clock.install(); });

const T0 = Date.UTC(2026, 10, 10, 12);
// Seconde (ou troisième) famille du même compte, remplie par `mutate`.
async function addFamily(request, f, name, mutate = () => {}) {
  const r = await api(request, 'createFamily', { name }, f.token);
  expect(r.status).toBe(200);
  const fam = r.body.family;
  Object.assign(fam, { questList: [], rewards: [], proposals: [] });
  mutate(fam);
  const s = await api(request, 'saveFamily', { family: fam }, f.token);
  expect(s.status).toBe(200);
  return s.body.family;
}
const kid = (id, name, over = {}) => ({ id, name, xp: 0, gold: 100, pin: '1234', tasks: [], grades: [], sanctions: [], notes: [], ...over });
// B: un enfant (Nina), une demande de chaque type (tâche, note, achat)
const fillB = fam => {
  fam.children = [kid('c-nina', 'Nina', { tasks: [task('Arroser', 10, 5, { done: true })] })];
  fam.taskRequests = [{ id: 'trB', child: 'Nina', taskIndex: 0, taskName: 'Arroser', xp: 10, gold: 5, status: 'pending', submittedAt: T0 }];
  fam.gradeRequests = [{ id: 'gB', child: 'Nina', subject: 'Histoire', grade: '15', gold: 6, status: 'pending', submittedAt: T0 }];
  fam.rewards = [{ id: 'r-glace', icon: '🍦', name: 'Glace', cost: 20, lvl: 1 }];
  fam.requests = [{ id: 'rqB', child: 'Nina', rewardId: 'r-glace', icon: '🍦', name: 'Glace', cost: 20, status: 'pending' }];
};
const famById = async (request, f, id) => (await api(request, 'me', {}, f.token)).body.families.find(x => x.id === id);
const kids = page => page.locator('#child-select option');
const badge = page => page.locator('nav [data-tab="inbox"] .nav-badge');
const group = (page, type) => page.locator(`.inbox-group[data-type="${type}"]`);
// après un rechargement, l'espace parent est verrouillé: mot de passe
async function reloadUnlock(page, f) {
  await page.reload();
  await page.getByPlaceholder('••••••').fill(f.password);
  await page.getByRole('button', { name: 'Déverrouiller' }).click();
  await settle(page);
}
async function switchTo(page, id) {
  await settings(page, 'Famille');
  await page.locator(`[data-action="switch-family"][data-id="${id}"]`).click();
  await settle(page);
}

test('seconde famille créée dans l\'application: ses enfants restent à elle, la première est intacte', async ({ page, request }) => {
  const f = await newFamily(request);
  await parentLogin(page, f);
  await settings(page, 'Famille');
  await page.locator('#new-fam-name').fill('Maison Bis');
  await page.locator('[data-action="add-family"]').click();
  await settle(page);
  await expect(page.locator('.topbar')).toContainText('Maison Bis');
  await expect(kids(page)).toHaveCount(0);
  await settings(page, 'Enfants');
  await page.locator('#new-child-name').fill('Zoé');
  await page.locator('[data-action="add-child"]').click();
  await settle(page);
  await expect(kids(page)).toHaveText(['Zoé']);
  await syncCycle(page);                                                   // la synchro ne ramène pas la première famille
  await expect(page.locator('.topbar')).toContainText('Maison Bis');
  await expect(kids(page)).toHaveText(['Zoé']);

  await switchTo(page, f.family.id);
  await expect(page.locator('.topbar')).toContainText(f.familyName);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas']);
  const fams = (await api(request, 'me', {}, f.token)).body.families;
  expect(fams.map(x => x.children.map(c => c.name))).toEqual([['Emma', 'Lucas'], ['Zoé']]);
});

test('synchro 10 s: un changement d\'un autre appareil dans la famille active (B) s\'affiche, sans revenir à A', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  await parentLogin(page, f);
  await switchTo(page, B.id);
  await expect(page.locator('.topbar')).toContainText('Chalet');
  const other = await famById(request, f, B.id);                           // autre appareil: ajoute un enfant dans B
  other.children.push(kid('c-paul', 'Paul'));
  expect((await api(request, 'saveFamily', { family: other }, f.token)).status).toBe(200);
  await syncCycle(page);
  await expect(page.locator('.topbar')).toContainText('Chalet');
  await expect(kids(page)).toHaveText(['Nina', 'Paul']);
  // rien de B n'a fui dans A, rien de A dans B
  expect((await famById(request, f, f.family.id)).children.map(c => c.name)).toEqual(['Emma', 'Lucas']);
  expect((await famById(request, f, B.id)).children.map(c => c.name)).toEqual(['Nina', 'Paul']);
});

test('synchro: un changement dans A pendant qu\'on regarde B n\'écrase pas B et n\'est pas écrasé; visible en revenant sur A', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  await parentLogin(page, f);
  await switchTo(page, B.id);
  const a = await famById(request, f, f.family.id);                        // autre appareil: renomme l'enfant de A et ajoute une récompense
  a.children[1].name = 'Lucas2';
  a.rewards = [{ id: 'r-velo', icon: '🚲', name: 'Vélo', cost: 50, lvl: 1 }];
  expect((await api(request, 'saveFamily', { family: a }, f.token)).status).toBe(200);
  await syncCycle(page);
  await expect(page.locator('.topbar')).toContainText('Chalet');
  await expect(kids(page)).toHaveText(['Nina']);
  expect((await famById(request, f, B.id)).children.map(c => c.name)).toEqual(['Nina']);
  await switchTo(page, f.family.id);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas2']);
  await syncCycle(page);                                                   // la copie locale de A (périmée) n'est pas renvoyée
  const A2 = await famById(request, f, f.family.id);
  expect(A2.children.map(c => c.name)).toEqual(['Emma', 'Lucas2']);
  expect(A2.rewards.map(r => r.name)).toEqual(['Vélo']);
});

test('inbox de B: tâche, note et achat validés; pastille par famille; tout persiste après aller-retour vers A', async ({ page, request }) => {
  const f = await newFamily(request, fam => {
    fam.children[0].tasks = [task('Lit', 10, 5, { done: true })];
    fam.taskRequests = [{ id: 'trA', child: 'Emma', taskIndex: 0, taskName: 'Lit', xp: 10, gold: 5, status: 'pending', submittedAt: T0 }];
  });
  const B = await addFamily(request, f, 'Chalet', fillB);
  await parentLogin(page, f);
  await expect(badge(page)).toHaveText('1');                               // A: 1 demande
  await switchTo(page, B.id);
  await expect(badge(page)).toHaveText('3');                               // B: 3 demandes (pas 4)
  await tab(page, 'À valider');
  await group(page, 'tasks').getByRole('button', { name: 'Valider', exact: true }).click();
  await settle(page);
  await group(page, 'grades').getByRole('button', { name: 'Approuver' }).click();
  await settle(page);
  await group(page, 'purchases').getByRole('button', { name: /Valider|Approuver|Accepter/ }).first().click();
  await settle(page);
  await expect(badge(page)).toHaveCount(0);
  await switchTo(page, f.family.id);
  await expect(badge(page)).toHaveText('1');
  await syncCycle(page);
  await switchTo(page, B.id);
  await expect(badge(page)).toHaveCount(0);
  await syncCycle(page);
  const b = await famById(request, f, B.id);
  expect(b.taskRequests[0].status).toBe('approved');
  expect(b.gradeRequests[0].status).toBe('approved');
  expect(b.requests[0].status).not.toBe('pending');
  const a = await famById(request, f, f.family.id);
  expect(a.taskRequests[0].status).toBe('pending');
  expect(a.children.map(c => c.name)).toEqual(['Emma', 'Lucas']);
  expect(a.gradeRequests).toEqual([]);
});

test('langue et apparence du compte conservées en changeant de famille', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  expect((await api(request, 'setLanguage', { language: 'en' }, f.token)).status).toBe(200);
  expect((await api(request, 'setAppearance', { appearance: { mode: 'dark' } }, f.token)).status).toBe(200);
  await parentLogin(page, f).catch(() => {});                              // libellés en anglais après connexion
  await settle(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
  await page.locator('nav button[data-tab="reglages"]').click();
  await settle(page);
  await page.locator('[data-action="settings-open"]').filter({ hasText: /Family/ }).first().click();
  await settle(page);
  await page.locator(`[data-action="switch-family"][data-id="${B.id}"]`).click();
  await settle(page);
  await syncCycle(page);
  await expect(page.locator('.topbar')).toContainText('Chalet');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark');
});

test('rechargement: la famille active est conservée', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  await parentLogin(page, f);
  await switchTo(page, B.id);
  await reloadUnlock(page, f);
  await expect(page.locator('.topbar')).toContainText('Chalet');
  await expect(kids(page)).toHaveText(['Nina']);
  await syncCycle(page);
  await expect(kids(page)).toHaveText(['Nina']);
  expect((await famById(request, f, f.family.id)).children.map(c => c.name)).toEqual(['Emma', 'Lucas']);
});

test('suppression de la seconde famille puis retour propre à la première (et après rechargement)', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  page.on('dialog', d => d.accept());
  await parentLogin(page, f);
  await switchTo(page, B.id);
  await switchTo(page, f.family.id);
  await settings(page, 'Famille');
  await page.locator(`[data-action="delete-family"][data-id="${B.id}"]`).click();
  await settle(page);
  await expect(page.locator('[data-action="switch-family"]')).toHaveCount(0);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas']);
  await syncCycle(page);
  await reloadUnlock(page, f);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas']);
  const fams = (await api(request, 'me', {}, f.token)).body.families;
  expect(fams.map(x => x.id)).toEqual([f.family.id]);
});

test('rechargement après suppression ailleurs de la famille active: retour à une famille valide', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  await parentLogin(page, f);
  await switchTo(page, B.id);
  expect((await api(request, 'deleteFamily', { familyId: B.id }, f.token)).status).toBe(200);
  await reloadUnlock(page, f);
  await expect(page.locator('.topbar')).toContainText(f.familyName);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas']);
});

test('enfant de B connecté par PIN: ne voit que sa famille', async ({ page, request }) => {
  const f = await newFamily(request);
  await addFamily(request, f, `Chalet${f.id}x${Date.now() % 100000}`, fillB);
  const B = (await api(request, 'me', {}, f.token)).body.families[1];
  await childLogin(page, { familyName: B.name }, 'Nina', '1234');
  await expect(kids(page)).toHaveText(['Nina']);
  await expect(page.locator('#main')).not.toContainText('Emma');
  await syncCycle(page);
  await expect(kids(page)).toHaveText(['Nina']);
});

test('parent invité dans B seulement: ne voit que B (et sa propre famille), jamais A', async ({ browser, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  const q = await newFamily(request);
  expect((await api(request, 'invite', { familyId: B.id, email: q.email }, f.token)).status).toBe(200);
  const page = await (await browser.newContext({ baseURL: 'http://localhost:3100' })).newPage();
  await page.clock.install();
  await parentLogin(page, q);
  await settings(page, 'Famille');
  await expect(page.locator(`[data-action="switch-family"][data-id="${B.id}"]`)).toHaveCount(1);
  await expect(page.locator(`[data-id="${f.family.id}"]`)).toHaveCount(0);
  await expect(page.locator('[data-action="delete-family"]')).toHaveCount(0);   // B ne lui appartient pas
  await page.locator(`[data-action="switch-family"][data-id="${B.id}"]`).click();
  await settle(page);
  await expect(kids(page)).toHaveText(['Nina']);
  await syncCycle(page);
  await expect(kids(page)).toHaveText(['Nina']);
  expect((await famById(request, q, q.family.id)).children.map(c => c.name)).toEqual(['Emma', 'Lucas']);
  expect((await famById(request, f, B.id)).children.map(c => c.name)).toEqual(['Nina']);
  await page.context().close();
});

test('ajouter puis retirer un adulte dans B n\'affecte pas A', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  page.on('dialog', d => d.accept());
  await parentLogin(page, f);
  await switchTo(page, B.id);
  await settings(page, 'Famille');
  await page.locator('#invite-email').fill('ami-b@test.fr');
  await page.locator('[data-action="invite-adult"]').click();
  await settle(page);
  expect((await famById(request, f, B.id)).members).toContain('ami-b@test.fr');
  expect((await famById(request, f, f.family.id)).members).toEqual([f.email]);
  await page.locator('[data-action="remove-adult"][data-email="ami-b@test.fr"]').click();
  await settle(page);
  expect((await famById(request, f, B.id)).members).toEqual([f.email]);
  await syncCycle(page);
  expect((await famById(request, f, f.family.id)).members).toEqual([f.email]);
  await expect(page.locator('.topbar')).toContainText('Chalet');
});

test('deux appareils du même parent, l\'un sur A, l\'autre sur B: chacun garde sa famille et ses changements', async ({ browser, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  const ctx2 = await browser.newContext({ baseURL: 'http://localhost:3100' });
  const ctx1 = await browser.newContext({ baseURL: 'http://localhost:3100' });
  const p1 = await ctx1.newPage(), p2 = await ctx2.newPage();
  for (const p of [p1, p2]) { await p.clock.install(); await parentLogin(p, f); }
  await switchTo(p2, B.id);
  await settings(p1, 'Enfants');
  await p1.locator('#new-child-name').fill('Alix');
  await p1.locator('[data-action="add-child"]').click();
  await settle(p1);
  await settings(p2, 'Enfants');
  await p2.locator('#new-child-name').fill('Bruno');
  await p2.locator('[data-action="add-child"]').click();
  await settle(p2);
  for (let i = 0; i < 2; i++) { await syncCycle(p1); await syncCycle(p2); }
  await expect(p1.locator('.topbar')).toContainText(f.familyName);
  await expect(kids(p1)).toHaveText(['Emma', 'Lucas', 'Alix']);
  await expect(p2.locator('.topbar')).toContainText('Chalet');
  await expect(kids(p2)).toHaveText(['Nina', 'Bruno']);
  expect((await famById(request, f, f.family.id)).children.map(c => c.name)).toEqual(['Emma', 'Lucas', 'Alix']);
  expect((await famById(request, f, B.id)).children.map(c => c.name)).toEqual(['Nina', 'Bruno']);
  await ctx1.close(); await ctx2.close();
});

test('trois familles: bascule A → B → C → A, chacune affiche ses propres enfants', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  const C = await addFamily(request, f, 'Plage', fam => { fam.children = [kid('c-oscar', 'Oscar')]; });
  await parentLogin(page, f);
  for (const [id, names] of [[B.id, ['Nina']], [C.id, ['Oscar']], [f.family.id, ['Emma', 'Lucas']], [C.id, ['Oscar']]]) {
    await switchTo(page, id);
    await expect(kids(page)).toHaveText(names);
    await syncCycle(page);
    await expect(kids(page)).toHaveText(names);
  }
  const fams = (await api(request, 'me', {}, f.token)).body.families;
  expect(fams.map(x => x.children.map(c => c.name))).toEqual([['Emma', 'Lucas'], ['Nina'], ['Oscar']]);
});

test('bascule vers A pendant l\'envoi d\'un changement de B: la réponse de B ne remplace pas A à l\'écran ni sur le serveur', async ({ page, request }) => {
  const f = await newFamily(request);
  const B = await addFamily(request, f, 'Chalet', fillB);
  await parentLogin(page, f);
  await switchTo(page, B.id);
  await settings(page, 'Enfants');
  let slow = true;                                                         // enregistrement de B retardé (réseau lent)
  await page.route('**/api', async route => {
    if (slow && route.request().postDataJSON()?.action === 'saveFamily') { slow = false; await new Promise(r => setTimeout(r, 1500)); }
    await route.continue();
  });
  await page.locator('#new-child-name').fill('Zed');
  await page.locator('[data-action="add-child"]').click();
  await page.locator('nav button[data-tab="reglages"]').click();           // sans attendre la fin de l'envoi
  const back = page.locator('[data-action="settings-back"]');
  if (await back.count()) await back.click();
  await page.locator('[data-action="settings-open"]', { hasText: 'Famille' }).click();
  await page.locator(`[data-action="switch-family"][data-id="${f.family.id}"]`).click();
  await settle(page);
  await expect(page.locator('.topbar')).toContainText(f.familyName);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas']);
  await syncCycle(page);
  await expect(kids(page)).toHaveText(['Emma', 'Lucas']);
  expect((await famById(request, f, f.family.id)).children.map(c => c.name)).toEqual(['Emma', 'Lucas']);
  expect((await famById(request, f, B.id)).children.map(c => c.name)).toEqual(['Nina', 'Zed']);
});
