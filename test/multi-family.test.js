import { describe, it, expect, vi, beforeEach } from 'vitest';

// Un parent qui gère plusieurs familles: chaque famille reste isolée (données, accès, notifications).
const sent = [];
vi.mock('web-push', () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: 'pub', privateKey: 'priv' }),
    sendNotification: async (sub, payload) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); return {}; },
  },
}));

import { api, newParent } from './helpers.js';
import { setEmailSender } from '../src/core.mjs';

const emails = [];
beforeEach(() => { sent.length = 0; emails.length = 0; setEmailSender(async (m) => { emails.push(m); }); });

const task = (id, name) => ({ id, name, xp: 10, gold: 5, frequency: 'daily', done: false, completedAt: null });
const kid = (id, name, over = {}) => ({ id, name, xp: 0, gold: 50, pin: '1234', tasks: [], grades: [], sanctions: [], notes: [], ...over });
const sub = (name) => ({ endpoint: `https://push.example/${name}-${Math.random().toString(36).slice(2)}`, keys: { p256dh: 'k', auth: 'a' } });
const names = (l) => (l || []).map(x => x.name);
const ok = (r) => { expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };

// Parent P: famille A (inscription) + famille B (createFamily) + C optionnelle, chacune avec ses propres données.
async function setup({ third = false } = {}) {
  const P = await newParent('mf');
  const fams = { A: P.family };
  fams.B = ok(await api('createFamily', { name: `Bis${Date.now() % 100000}` }, P.token)).family;
  if (third) fams.C = ok(await api('createFamily', { name: `Ter${Date.now() % 100000}` }, P.token)).family;
  const fill = (f, tag) => Object.assign(f, {
    children: [kid(`c-${tag}`, `Kid${tag}`, { tasks: [task(`t-${tag}`, `Quete${tag}`)] })],
    questList: [{ id: `q-${tag}`, name: `Modele${tag}`, xp: 5, gold: 1 }],
    rewards: [{ id: `r-${tag}`, name: `Recompense${tag}`, cost: 10, lvl: 1 }],
    sanctionsList: [{ id: `s-${tag}`, name: `Motif${tag}`, gold: 3 }],
    proposals: [{ id: `p-${tag}`, child: `Kid${tag}`, name: `Prop${tag}`, cost: 9, type: 'reward', status: 'pending' }],
    requests: [{ id: `rq-${tag}`, child: `Kid${tag}`, name: `Recompense${tag}`, rewardId: `r-${tag}`, cost: 10, status: 'pending' }],
    reminders: [{ id: `rm-${tag}`, childId: `c-${tag}`, time: '18:00', days: [1, 2, 3, 4, 5] }],
    events: [{ id: `ev-${tag}`, name: `Event${tag}`, start: '2026-12-01', end: '2026-12-31', xpMult: 2, goldMult: 1 }],
    ...(tag === 'B' ? { gradeScale: [{ labels: ['top'], value: 19 }, { labels: ['bof'], value: 8 }] } : {}),
  });
  for (const [tag, f] of Object.entries(fams)) fams[tag] = await P.save(fill(structuredClone(f), tag));
  return { P, fams };
}
const byId = (list, id) => list.find(f => f.id === id);

describe('un parent, plusieurs familles', () => {
  it('me / login renvoient toutes les familles, chacune avec ses propres données', async () => {
    const { P, fams } = await setup({ third: true });
    for (const list of [await P.me(), ok(await api('login', { email: P.email, password: P.password })).families]) {
      expect(list.map(f => f.id)).toEqual([fams.A.id, fams.B.id, fams.C.id]);
      for (const tag of ['A', 'B', 'C']) {
        const f = byId(list, fams[tag].id);
        expect(names(f.children)).toEqual([`Kid${tag}`]);
        expect(names(f.children[0].tasks)).toEqual([`Quete${tag}`]);
        expect(names(f.questList)).toEqual([`Modele${tag}`]);
        expect(names(f.rewards)).toEqual([`Recompense${tag}`]);
        expect(names(f.sanctionsList)).toEqual([`Motif${tag}`]);
        expect(names(f.proposals)).toEqual([`Prop${tag}`]);
        expect(f.requests.map(r => r.id)).toEqual([`rq-${tag}`]);
        expect(f.reminders.map(r => r.id)).toEqual([`rm-${tag}`]);
        expect(f.events.map(e => e.id)).toEqual([`ev-${tag}`]);
      }
      expect(byId(list, fams.B.id).gradeScale.map(s => s.labels[0])).toEqual(['top', 'bof']);
      expect(byId(list, fams.A.id).gradeScale?.[0]?.labels[0]).not.toBe('top');
    }
  });

  it('un saveFamily de B n\'écrit que dans B (A et C inchangées)', async () => {
    const { P, fams } = await setup({ third: true });
    const before = await P.me();
    const b = structuredClone(byId(before, fams.B.id));
    b.children[0].tasks.push(task('t-new', 'NouvelleB'));
    b.rewards.push({ id: 'r-new', name: 'NouvelleRecB', cost: 5, lvl: 1 });
    b.children.push(kid('c-B2', 'KidB2'));
    await P.save(b);
    const after = await P.me();
    expect(names(byId(after, fams.B.id).children)).toEqual(['KidB', 'KidB2']);
    for (const tag of ['A', 'C']) {
      const strip = f => ({ ...f, updatedAt: 0 });
      expect(strip(byId(after, fams[tag].id))).toEqual(strip(byId(before, fams[tag].id)));
    }
  });

  it('niveaux: tableau et or par niveau d\'un enfant de B n\'affectent pas A; familyId d\'une autre famille refusé', async () => {
    const { P, fams } = await setup();
    ok(await api('setLevelCosts', { familyId: fams.B.id, childId: 'c-B', costs: [50, 60], levelGold: 7 }, P.token));
    const list = await P.me();
    expect(byId(list, fams.B.id).children[0]).toMatchObject({ levelCosts: [50, 60], levelGold: 7 });
    expect(byId(list, fams.A.id).children[0].levelCosts).toBeUndefined();
    expect(byId(list, fams.A.id).children[0].levelGold).toBeUndefined();
    // enfant de B adressé avec le familyId de A: introuvable, rien n'est écrit
    expect((await api('setLevelCosts', { familyId: fams.A.id, childId: 'c-B', costs: [1] }, P.token)).status).toBe(404);
  });

  it('notes: approbation dans B crédite B seulement', async () => {
    const { P, fams } = await setup();
    ok(await api('submitGrade', { familyId: fams.B.id, childName: 'KidB', subject: 'Maths', grade: '18/20', gold: 4 }));
    const g = byId(await P.me(), fams.B.id).gradeRequests[0];
    expect((await api('approveGrade', { familyId: fams.A.id, gradeId: g.id }, P.token)).status).toBe(404);
    ok(await api('approveGrade', { familyId: fams.B.id, gradeId: g.id }, P.token));
    const list = await P.me();
    expect(byId(list, fams.B.id).children[0].gold).toBe(54);
    expect(byId(list, fams.A.id).children[0].gold).toBe(50);
    expect(byId(list, fams.A.id).gradeRequests).toEqual([]);
  });

  it('suppression de B: A intacte, me ne renvoie plus B, B illisible', async () => {
    const { P, fams } = await setup();
    ok(await api('deleteFamily', { familyId: fams.B.id }, P.token));
    const list = await P.me();
    expect(list.map(f => f.id)).toEqual([fams.A.id]);
    expect(names(list[0].children)).toEqual(['KidA']);
    expect((await api('saveFamily', { family: fams.B }, P.token)).status).toBe(404);
    expect((await api('getGradeStats', { familyId: fams.B.id }, P.token)).status).toBe(404);
  });

  it('les statistiques sont lues dans la famille demandée', async () => {
    const { P, fams } = await setup();
    const r = ok(await api('getRewardStats', { familyId: fams.B.id }, P.token));
    expect(JSON.stringify(r)).not.toContain('KidA');
  });
});

describe('isolation entre comptes', () => {
  it('un parent invité dans B seulement ne voit que B et ne peut pas écrire/lire A', async () => {
    const { P, fams } = await setup();
    const Q = await newParent('mfq');
    ok(await api('invite', { familyId: fams.B.id, email: Q.email }, P.token));
    const list = await Q.me();
    expect(list.map(f => f.id).sort()).toEqual([Q.family.id, fams.B.id].sort());
    expect(list.some(f => f.id === fams.A.id)).toBe(false);
    const forged = structuredClone(fams.A); forged.children = [];
    expect((await api('saveFamily', { family: forged }, Q.token)).status).toBe(403);
    expect((await api('getGradeStats', { familyId: fams.A.id }, Q.token)).status).toBe(403);
    expect((await api('setLevelCosts', { familyId: fams.A.id, childId: 'c-A', costs: [1] }, Q.token)).status).toBe(403);
    expect((await api('approveGrade', { familyId: fams.A.id, gradeId: 'x' }, Q.token)).status).toBe(403);
    expect((await api('subscribePush', { familyId: fams.A.id, subscription: sub('Q') }, Q.token)).status).toBe(403);
    expect((await api('remindQuest', { familyId: fams.A.id, childId: 'c-A', taskId: 't-A' }, Q.token)).status).toBe(403);
    expect(names(byId(await P.me(), fams.A.id).children)).toEqual(['KidA']);
  });

  it('ajout/retrait d\'un adulte dans B ne touche pas les membres de A', async () => {
    const { P, fams } = await setup();
    const Q = await newParent('mfr');
    ok(await api('invite', { familyId: fams.B.id, email: Q.email }, P.token));
    let list = await P.me();
    expect(byId(list, fams.B.id).members).toContain(Q.email);
    expect(byId(list, fams.A.id).members).toEqual([P.email]);
    ok(await api('removeAdult', { familyId: fams.B.id, email: Q.email }, P.token));
    list = await P.me();
    expect(byId(list, fams.B.id).members).toEqual([P.email]);
    expect(byId(list, fams.A.id).members).toEqual([P.email]);
    expect((await Q.me()).map(f => f.id)).toEqual([Q.family.id]);
  });

  it('un enfant de B connecté par PIN ne reçoit que B et ne peut pas écrire dans A', async () => {
    const { P, fams } = await setup();
    const u = ok(await api('unlockChildDirect', { familyName: fams.B.name, childName: 'KidB', pin: '1234' }));
    expect(u.families.map(f => f.id)).toEqual([fams.B.id]);
    const meKid = ok(await api('me', {}, u.token));
    expect(meKid.families.map(f => f.id)).toEqual([fams.B.id]);
    expect((await api('saveFamily', { family: structuredClone(fams.A) }, u.token)).status).toBe(403);
    expect(names(byId(await P.me(), fams.A.id).children)).toEqual(['KidA']);
  });
});

describe('notifications par famille', () => {
  it('une demande dans B notifie les appareils abonnés à B, pas ceux de A', async () => {
    const { P, fams } = await setup();
    const dA = sub('pA'), dB = sub('pB');
    ok(await api('subscribePush', { familyId: fams.A.id, subscription: dA }, P.token));
    ok(await api('subscribePush', { familyId: fams.B.id, subscription: dB }, P.token));
    const u = ok(await api('unlockChildDirect', { familyName: fams.B.name, childName: 'KidB', pin: '1234' }));
    const f = structuredClone(byId(await P.me(), fams.B.id));
    f.taskRequests = [{ id: 'tr1', child: 'KidB', taskIndex: 0, taskName: 'QueteB', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    f.children[0].tasks[0].done = true;
    ok(await api('saveFamily', { family: f }, u.token));
    await new Promise(r => setTimeout(r, 5));
    expect(sent.filter(n => n.endpoint === dB.endpoint).length).toBe(1);
    expect(sent.filter(n => n.endpoint === dA.endpoint).length).toBe(0);
  });

  it('e-mails: seule la famille B (option activée) envoie, pour l\'événement de B', async () => {
    const { P, fams } = await setup();
    const b = structuredClone(byId(await P.me(), fams.B.id)); b.emailNotifications = true; await P.save(b);
    ok(await api('submitGrade', { familyId: fams.A.id, childName: 'KidA', subject: 'Maths', grade: '18/20', gold: 1 }));
    expect(emails).toEqual([]);
    ok(await api('submitGrade', { familyId: fams.B.id, childName: 'KidB', subject: 'Maths', grade: '18/20', gold: 1 }));
    expect(emails.map(m => m.to)).toEqual([P.email]);
    expect(emails[0].subject).toContain('KidB');
  });
});

describe('concurrence: deux appareils du même parent sur deux familles', () => {
  it('saves entrelacés sur A et B: chacun garde ses changements', async () => {
    const { P, fams } = await setup();
    const list = await P.me();
    const a = structuredClone(byId(list, fams.A.id)), b = structuredClone(byId(list, fams.B.id));
    a.rewards.push({ id: 'r-a2', name: 'A2', cost: 3, lvl: 1 });
    b.rewards.push({ id: 'r-b2', name: 'B2', cost: 3, lvl: 1 });
    await Promise.all([P.save(a), P.save(b), P.save(a), P.save(b)]);
    const after = await P.me();
    expect(names(byId(after, fams.A.id).rewards)).toEqual(['RecompenseA', 'A2']);
    expect(names(byId(after, fams.B.id).rewards)).toEqual(['RecompenseB', 'B2']);
  });
});
