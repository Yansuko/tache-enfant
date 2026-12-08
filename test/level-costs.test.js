import { describe, it, expect, beforeAll } from 'vitest';
import { api, newParent } from './helpers.js';

const adminKey = 'cle-admin-niveaux';
beforeAll(() => { process.env.ADMIN_KEY = adminKey; });

async function setup() {
  const p = await newParent('lvl');
  p.family.children = [
    { id: 'c-emma', name: 'Emma', xp: 0, gold: 0, pin: '1234', tasks: [], grades: [], sanctions: [] },
    { id: 'c-lucas', name: 'Lucas', xp: 0, gold: 0, pin: '4321', tasks: [], grades: [], sanctions: [] },
  ];
  const fam = await p.save(p.family);
  const unlock = await api('unlockChildDirect', { familyName: p.familyName, childName: 'Emma', pin: '1234' });
  return { p, fam, childToken: unlock.body.token };
}
const set = (body, token) => api('setLevelCosts', body, token);
const kid = (fams, id) => fams[0].children.find(c => c.id === id);

describe('setLevelCosts', () => {
  it('parent: enregistre, renvoyé avec les enfants (parent et enfant), journalisé', async () => {
    const { p, childToken } = await setup();
    const r = await set({ childId: 'c-lucas', costs: [50, 150] }, p.token);
    expect(r.status).toBe(200);
    expect(r.body.levelCosts).toEqual([50, 150]);
    expect(kid(await p.me(), 'c-lucas').levelCosts).toEqual([50, 150]);
    expect(kid(await p.me(), 'c-emma').levelCosts).toBeUndefined();
    expect(kid((await api('me', {}, childToken)).body.families, 'c-lucas').levelCosts).toEqual([50, 150]);
    const stats = await api('getAdminStats', { adminKey });
    expect(stats.body.activityHistory.some(a => a.type === 'setLevelCosts' && a.subject === p.email)).toBe(true);
  });

  it('null: revient au défaut (champ supprimé)', async () => {
    const { p } = await setup();
    await set({ childId: 'c-lucas', costs: [50] }, p.token);
    const r = await set({ childId: 'c-lucas', costs: null }, p.token);
    expect(r.status).toBe(200);
    expect(r.body.levelCosts).toBeNull();
    expect('levelCosts' in kid(await p.me(), 'c-lucas')).toBe(false);
  });

  it('enfant: 403 (même pour lui-même), rien n\'est écrit', async () => {
    const { p, childToken } = await setup();
    expect((await set({ childId: 'c-emma', costs: [1] }, childToken)).status).toBe(403);
    expect((await set({ childId: 'c-lucas', costs: [1] }, childToken)).status).toBe(403);
    expect(kid(await p.me(), 'c-emma').levelCosts).toBeUndefined();
  });

  it('autre famille: 404 enfant inconnu pour ce parent, 403 si la famille est nommée', async () => {
    const { p, fam } = await setup();
    const other = await newParent('lvl-other');
    const r = await set({ childId: 'c-emma', costs: [10] }, other.token);
    expect(r.status).toBe(404);
    expect(r.body.error).toBeTruthy();
    expect((await set({ familyId: fam.id, childId: 'c-emma', costs: [10] }, other.token)).status).toBe(403);
    expect((await set({ familyId: 'nope', childId: 'c-emma', costs: [10] }, p.token)).status).toBe(404);
    expect((await set({ childId: 'inconnu', costs: [10] }, p.token)).status).toBe(404);
    expect(kid(await p.me(), 'c-emma').levelCosts).toBeUndefined();
  });

  it('invalide: 400 avec message traduit', async () => {
    const { p } = await setup();
    for (const costs of [[], [0], [1.5], [100001], ['10'], Array(100).fill(10), 'x', { a: 1 }]) {
      const r = await set({ childId: 'c-emma', costs }, p.token);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/niveau/i);
    }
    expect((await set({ childId: 'c-emma' }, p.token)).status).toBe(400);   // costs absent ≠ null
  });

  it('possédé par le serveur: saveFamily (parent périmé ou enfant) ne l\'écrase pas', async () => {
    const { p, childToken } = await setup();
    const stale = await p.me();
    await set({ childId: 'c-emma', costs: [30, 60] }, p.token);
    // appareil parent périmé: sans le champ, puis avec une valeur forgée
    let f = await p.save(stale[0]);
    expect(f.children.find(c => c.id === 'c-emma').levelCosts).toEqual([30, 60]);
    const forged = structuredClone(stale[0]);
    forged.children.find(c => c.id === 'c-lucas').levelCosts = [1];
    forged.children.find(c => c.id === 'c-emma').levelCosts = [1];
    f = await p.save(forged);
    expect(f.children.find(c => c.id === 'c-emma').levelCosts).toEqual([30, 60]);
    expect(f.children.find(c => c.id === 'c-lucas').levelCosts).toBeUndefined();
    // jeton enfant
    const cf = (await api('me', {}, childToken)).body.families[0];
    cf.children.forEach(c => { c.levelCosts = [1]; });
    expect((await api('saveFamily', { family: cf }, childToken)).status).toBe(200);
    const after = await p.me();
    expect(kid(after, 'c-emma').levelCosts).toEqual([30, 60]);
    expect(kid(after, 'c-lucas').levelCosts).toBeUndefined();
    // nouvel enfant ajouté avec un tableau forgé: ignoré
    after[0].children.push({ id: 'c-new', name: 'Zoé', xp: 0, gold: 0, pin: '1111', tasks: [], levelCosts: [1] });
    f = await p.save(after[0]);
    expect(f.children.find(c => c.id === 'c-new').levelCosts).toBeUndefined();
  });

  it('levelDefault: absent sans levelConfig, dérivé de levelConfig sinon, non enregistré par saveFamily', async () => {
    const { p, fam, childToken } = await setup();
    expect((await p.me())[0].levelDefault).toBeUndefined();
    const levels = [{ level: 1, xpRequired: 50 }, { level: 2, xpRequired: 150 }, { level: 3, xpRequired: 400 }];
    expect((await api('updateLevelConfig', { familyId: fam.id, adminKey, levelConfig: { levels } })).status).toBe(200);
    const fams = await p.me();
    expect(fams[0].levelDefault).toEqual([50, 100, 250]);
    expect((await api('me', {}, childToken)).body.families[0].levelDefault).toEqual([50, 100, 250]);
    // renvoyé par saveFamily; une valeur forgée n'est pas prise
    const forged = { ...fams[0], levelDefault: [1] };
    expect((await p.save(forged)).levelDefault).toEqual([50, 100, 250]);
    expect((await api('resetLevelConfig', { familyId: fam.id, adminKey })).status).toBe(200);
    expect((await p.me())[0].levelDefault).toEqual(Array(50).fill(100));
  });

  it('famille créée par createFamily: levelDefault = 100 par niveau', async () => {
    const p = await newParent('lvl-create');
    const r = await api('createFamily', { name: 'Autre' + Date.now() }, p.token);
    expect(r.status).toBe(200);
    expect(r.body.family.levelDefault).toEqual(Array(50).fill(100));
  });
});

describe('setLevelCosts: levelGold (or par niveau franchi)', () => {
  it('parent: enregistre seul, renvoyé avec les enfants, costs absent n\'efface pas le tableau', async () => {
    const { p, childToken } = await setup();
    await set({ childId: 'c-lucas', costs: [10] }, p.token);
    const r = await set({ childId: 'c-lucas', levelGold: 200 }, p.token);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ levelCosts: [10], levelGold: 200 });
    expect(kid(await p.me(), 'c-lucas')).toMatchObject({ levelCosts: [10], levelGold: 200 });
    expect(kid(await p.me(), 'c-emma').levelGold).toBeUndefined();
    expect(kid((await api('me', {}, childToken)).body.families, 'c-lucas').levelGold).toBe(200);
    // costs seul: l'or reste
    await set({ childId: 'c-lucas', costs: [20] }, p.token);
    expect(kid(await p.me(), 'c-lucas')).toMatchObject({ levelCosts: [20], levelGold: 200 });
    // ensemble; 0 = aucun bonus
    expect((await set({ childId: 'c-lucas', costs: [30], levelGold: 0 }, p.token)).body).toEqual({ levelCosts: [30], levelGold: 0 });
    expect(kid(await p.me(), 'c-lucas').levelGold).toBe(0);
  });

  it('null: revient au défaut (champ supprimé), le tableau reste', async () => {
    const { p } = await setup();
    await set({ childId: 'c-lucas', costs: [10], levelGold: 300 }, p.token);
    const r = await set({ childId: 'c-lucas', levelGold: null }, p.token);
    expect(r.status).toBe(200);
    expect(r.body.levelGold).toBeNull();
    const k = kid(await p.me(), 'c-lucas');
    expect('levelGold' in k).toBe(false);
    expect(k.levelCosts).toEqual([10]);
  });

  it('enfant 403, autre famille 404/403', async () => {
    const { p, fam, childToken } = await setup();
    expect((await set({ childId: 'c-emma', levelGold: 1000 }, childToken)).status).toBe(403);
    const other = await newParent('lvl-gold-other');
    expect((await set({ childId: 'c-emma', levelGold: 1000 }, other.token)).status).toBe(404);
    expect((await set({ familyId: fam.id, childId: 'c-emma', levelGold: 1000 }, other.token)).status).toBe(403);
    expect(kid(await p.me(), 'c-emma').levelGold).toBeUndefined();
  });

  it('invalide: 400, rien n\'est écrit (ni le tableau envoyé avec)', async () => {
    const { p } = await setup();
    for (const levelGold of [-1, 1001, 1.5, '50', true, [], {}]) {
      const r = await set({ childId: 'c-emma', costs: [10], levelGold }, p.token);
      expect(r.status).toBe(400);
      expect(r.body.error).toBeTruthy();
    }
    expect(kid(await p.me(), 'c-emma').levelGold).toBeUndefined();
    expect(kid(await p.me(), 'c-emma').levelCosts).toBeUndefined();
  });

  it('possédé par le serveur: saveFamily (parent périmé, valeur forgée, enfant) ne l\'écrase pas', async () => {
    const { p, childToken } = await setup();
    const stale = await p.me();
    await set({ childId: 'c-emma', levelGold: 120 }, p.token);
    let f = await p.save(stale[0]);
    expect(f.children.find(c => c.id === 'c-emma').levelGold).toBe(120);
    const forged = structuredClone(stale[0]);
    forged.children.forEach(c => { c.levelGold = 1000; });
    f = await p.save(forged);
    expect(f.children.find(c => c.id === 'c-emma').levelGold).toBe(120);
    expect(f.children.find(c => c.id === 'c-lucas').levelGold).toBeUndefined();
    const cf = (await api('me', {}, childToken)).body.families[0];
    cf.children.forEach(c => { c.levelGold = 1000; });
    expect((await api('saveFamily', { family: cf }, childToken)).status).toBe(200);
    const after = await p.me();
    expect(kid(after, 'c-emma').levelGold).toBe(120);
    expect(kid(after, 'c-lucas').levelGold).toBeUndefined();
    after[0].children.push({ id: 'c-new', name: 'Zoé', xp: 0, gold: 0, pin: '1111', tasks: [], levelGold: 1000 });
    f = await p.save(after[0]);
    expect(f.children.find(c => c.id === 'c-new').levelGold).toBeUndefined();
  });
});
