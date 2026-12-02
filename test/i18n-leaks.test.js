import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';

// Tâche 6 i18n: garde-fou serveur. Pour un profil anglais (parent et enfant), chaque notification push et chaque e-mail
// produits par le serveur, ainsi que les contenus par défaut d'une famille créée en anglais, sont sans français
// (hors contenus saisis, ici tous anglais).
const sent = [];
vi.mock('web-push', () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: 'pub', privateKey: 'priv' }),
    sendNotification: async (sub, payload) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); return {}; },
  },
}));

import { getApp, api } from './helpers.js';
import request from 'supertest';
import { setEmailSender } from '../src/core.mjs';

const FR = /[àâçéèêëîïôûùüÿœæ]|\b(le|la|les|des|du|une|et|pour|avec|ton|ta|tes|vous|aucun|enfant|quête|tâche|boutique|niveau|famille|valider|nouvelle?|bien|tres|assez|configuration|défaut|sans nom|appréciation)\b/i;
const emails = [];
const wait = (ms = 10) => new Promise(r => setTimeout(r, ms));
const sub = n => ({ endpoint: `https://push.example/${n}-${Math.random().toString(36).slice(2)}`, keys: { p256dh: 'k', auth: 'a' } });
const task = (id, name, over = {}) => ({ id, icon: '⭐', name, xp: 10, gold: 5, frequency: 'daily', done: false, completedAt: null, ...over });
let n = 0;
async function apiL(lang, action, body = {}, token) {
  const req = request(await getApp()).post('/api');
  if (token) req.set('Authorization', `Bearer ${token}`);
  if (lang) req.set('X-Lang', lang);
  return req.send({ action, ...body });
}
const strings = v => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];

beforeEach(() => { sent.length = 0; emails.length = 0; setEmailSender(async m => { emails.push(m); }); });

describe('profil anglais: aucun texte français produit par le serveur', () => {
  it('push et e-mails de toutes les actions (quêtes, achats, sanctions, propositions, notes, rappel, invitation, réinitialisation)', async () => {
    const id = ++n, email = `leak${id}${Date.now()}@x.com`, familyName = `Leak${id}x${Date.now() % 100000}`;
    const su = await apiL('en', 'signup', { email, password: 'test123', name: 'Dad', familyName });
    expect(su.status).toBe(200);
    const token = su.body.token, fam0 = su.body.families[0];
    fam0.children = [{ id: 'c-emma', name: 'Emma', xp: 0, gold: 100, pin: '1234', tasks: [task('t1', 'Make the bed')], grades: [], sanctions: [] }];
    fam0.emailNotifications = true;
    expect((await api('saveFamily', { family: fam0 }, token)).status).toBe(200);
    expect((await api('setLanguage', { language: 'en' }, token)).status).toBe(200);
    expect((await api('setLanguage', { language: 'en', childId: 'c-emma' }, token)).status).toBe(200);
    const kid = (await api('unlockChildDirect', { familyName, childName: 'Emma', pin: '1234' })).body.token;
    for (const [t, s] of [[token, sub('P')], [kid, sub('C')]]) expect((await api('subscribePush', { familyId: fam0.id, subscription: s }, t)).status).toBe(200);
    const cur = async () => structuredClone((await api('me', {}, token)).body.families.find(f => f.id === fam0.id));
    const save = async (t, f) => { const r = await api('saveFamily', { family: f }, t); expect(r.status).toBe(200); await wait(); };

    let f = await cur();   // l'enfant coche, propose (quête, tâche, article) et demande un achat
    f.taskRequests = [{ id: 'tr1', child: 'Emma', taskIndex: 0, taskName: 'Make the bed', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    f.proposals = [{ id: 'p1', child: 'Emma', name: 'Walk the dog', type: 'quest', status: 'pending' },
      { id: 'p2', child: 'Emma', name: 'Bake a cake', xp: 5, gold: 2, status: 'pending' },
      { id: 'p3', child: 'Emma', name: 'Skateboard', cost: 80, type: 'reward', status: 'pending' }];
    const rw = f.rewards[0];
    f.requests = [{ id: 'q1', child: 'Emma', name: rw.name, cost: rw.cost, icon: rw.icon, status: 'pending', submittedAt: Date.now() }];
    await save(kid, f);
    f = await cur();       // le parent valide, ajoute une quête, sanctionne, approuve l'achat
    Object.assign(f.children[0].tasks[0], { done: true, completedAt: Date.now() });
    f.children[0].tasks.push(task('t2', 'Feed the cat'));
    f.children[0].sanctions = [{ motif: 'Rude words', gold: 5, date: Date.now() }];
    f.requests[0].status = 'approved';
    await save(token, f);
    const g = await api('submitGrade', { familyId: fam0.id, childName: 'Emma', subject: 'Maths', grade: '15', gold: 3 }, kid);
    expect(g.status).toBe(200);
    await wait();
    const gid = (await cur()).gradeRequests.find(r => r.status === 'pending').id;
    expect((await api('approveGrade', { familyId: fam0.id, gradeId: gid }, token)).status).toBe(200);
    expect((await api('remindQuest', { familyId: fam0.id, childId: 'c-emma', taskId: 't2' }, token)).status).toBe(200);
    await api('invite', { familyId: fam0.id, email: `new${id}@x.com` }, token);
    await apiL(null, 'reset-password', { step: 1, email });
    await wait();

    expect(sent.length, 'notifications envoyées').toBeGreaterThanOrEqual(10);
    expect(emails.length, 'e-mails envoyés').toBeGreaterThanOrEqual(5);
    const leaks = [...sent.flatMap(s => [s.title, s.body]), ...emails.flatMap(m => [m.subject, m.body, m.html].filter(Boolean))]
      .filter(s => FR.test(String(s).replace(/<[^>]*>/g, ' ')));
    expect(leaks).toEqual([]);
  });

  it('famille créée en anglais: contenus par défaut (récompenses, barème d\'appréciations) anglais', async () => {
    const su = await apiL('en', 'signup', { email: `seedleak${Date.now()}@x.com`, password: 'test123', name: 'Mum', familyName: `SeedLeak${Date.now() % 100000}` });
    const fam = su.body.families[0];
    expect(strings({ rewards: fam.rewards, questList: fam.questList, sanctionsList: fam.sanctionsList }).filter(s => FR.test(s))).toEqual([]);
    const scale = fam.gradeScale?.length ? fam.gradeScale : globalThis.Grades.DEFAULT_SCALE;
    expect(scale.flatMap(r => r.labels).filter(s => FR.test(s) || /^(tb|ab)$/i.test(s))).toEqual([]);
    // une note saisie avec une appréciation anglaise par défaut est acceptée
    const kidFam = structuredClone(fam);
    kidFam.children = [{ id: 'c1', name: 'Emma', xp: 0, gold: 0, pin: '1234', tasks: [] }];
    expect((await api('saveFamily', { family: kidFam }, su.body.token)).status).toBe(200);
    expect((await api('submitGrade', { familyId: fam.id, childName: 'Emma', subject: 'Maths', grade: scale[0].labels.at(-1), gold: 1 })).status).toBe(200);
    // famille créée en français: barème inchangé (valeur par défaut)
    const fr = (await apiL(null, 'signup', { email: `seedfr${Date.now()}@x.com`, password: 'test123', name: 'P', familyName: `SeedFr${Date.now() % 100000}` })).body.families[0];
    expect(fr.gradeScale ?? null).toBe(null);
  });

  it('index.html: chaque alert/confirm/prompt reçoit un texte traduit t(...)', () => {
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const calls = [...html.matchAll(/\b(alert|confirm|prompt)\(([^)]?)/g)].filter(m => !/\.prompt\(/.test(html.slice(m.index - 2, m.index + 7)));
    expect(calls.length).toBeGreaterThan(20);
    expect(calls.filter(m => !html.slice(m.index).match(/^\w+\(\s*(!?\s*)?t\(/)).map(m => html.slice(m.index, m.index + 60))).toEqual([]);
  });
});
