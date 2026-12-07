import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import request from 'supertest';

// Faux service push: on enregistre (endpoint, notification) au lieu de contacter un navigateur.
const sent = [];
vi.mock('web-push', () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: 'pub', privateKey: 'priv' }),
    sendNotification: async (sub, payload) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); return {}; },
  },
}));

import { getApp, api, newParent } from './helpers.js';
import { setEmailSender } from '../src/core.mjs';
import { reminderPayload } from '../src/reminders.mjs';

const I = globalThis.I18n;
const fr = I.dict('fr'), en = I.dict('en');
const emails = [];
const wait = (ms = 5) => new Promise(r => setTimeout(r, ms));
const sub = (n) => ({ endpoint: `https://push.example/${n}-${Math.random().toString(36).slice(2)}`, keys: { p256dh: 'k', auth: 'a' } });
const task = (id, name, over = {}) => ({ id, name, xp: 10, gold: 5, frequency: 'daily', done: false, completedAt: null, ...over });
// requête /api avec un en-tête X-Lang
async function apiL(lang, action, body = {}, token) {
  const req = request(await getApp()).post('/api');
  if (token) req.set('Authorization', `Bearer ${token}`);
  if (lang) req.set('X-Lang', lang);
  return req.send({ action, ...body });
}

beforeEach(() => { sent.length = 0; emails.length = 0; setEmailSender(async (m) => { emails.push(m); }); });

describe('erreurs traduites selon X-Lang', () => {
  it('fr par défaut: texte actuel exact + code; en; inconnu → fr; en-GB → en', async () => {
    const body = { email: 'nobody@x.com', password: 'bad' };
    const f = await apiL(null, 'login', body);
    expect(f.status).toBe(401);
    expect(f.body).toEqual({ error: 'Email ou mot de passe incorrect.', code: 'api.login.failed' });
    expect((await apiL('en', 'login', body)).body.error).toBe('Incorrect email or password.');
    expect((await apiL('en-GB', 'login', body)).body.error).toBe('Incorrect email or password.');
    expect((await apiL('zz', 'login', body)).body.error).toBe('Email ou mot de passe incorrect.');
    expect((await apiL('fr', 'login', body)).body.error).toBe('Email ou mot de passe incorrect.');
  });

  it('message avec paramètre (action inconnue) et 401', async () => {
    const p = await newParent('i18nerr');
    expect((await apiL(null, 'zorglub', {}, p.token)).body.error).toBe('Action inconnue : zorglub');
    expect((await apiL('en', 'zorglub', {}, p.token)).body).toEqual({ error: 'Unknown action: zorglub', code: 'api.unknownAction' });
    expect((await apiL('en', 'saveFamily', {})).body.error).toBe('Not signed in.');
  });

  it('trop de tentatives: pluriels fr inchangés, en correct', () => {
    expect(I.t('api.tooManyAttempts', { n: 1 }, 'fr')).toBe('Trop de tentatives. Réessaie dans 1 minute(s).');
    expect(I.t('api.tooManyAttempts', { n: 15 }, 'fr')).toBe('Trop de tentatives. Réessaie dans 15 minute(s).');
    expect(I.t('api.tooManyAttempts', { n: 1 }, 'en')).toBe('Too many attempts. Try again in 1 minute.');
    expect(I.t('api.tooManyAttempts', { n: 15 }, 'en')).toBe('Too many attempts. Try again in 15 minutes.');
  });

  it('chaque clé api.* a une traduction anglaise (différente du français sauf messages déjà anglais)', () => {
    const same = new Set(['api.raw', 'api.level.badFormat', 'api.level.count', 'api.level.order', 'api.level.xpIncrease']);
    const keys = Object.keys(fr).filter(k => k.startsWith('api.'));
    expect(keys.length).toBeGreaterThan(60);
    for (const k of keys) {
      const e = en[k] ?? en[`${k}_other`];
      expect(e, k).toBeTypeOf('string');
      if (!same.has(k)) expect(e, k).not.toBe(fr[k]);
    }
    expect(I.checkParity(fr, en, 'en')).toEqual([]);
  });
});

describe('scan du serveur', () => {
  const src = ['src/core.mjs', 'src/reminders.mjs', 'server.js'].map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
  it('aucun err( avec un texte littéral: uniquement des clés api.*', () => {
    const calls = [...src.matchAll(/\berr\(\s*\d+\s*,\s*([^,)]+)/g)].map(m => m[1].trim());
    expect(calls.length).toBeGreaterThan(100);
    expect(calls.filter(a => !/^'api\.[\w.]+'$/.test(a))).toEqual([]);
  });
  it('chaque clé api/push/mail/seed utilisée existe en fr et en', () => {
    const used = new Set([...src.matchAll(/'((?:api|push|mail|seed)\.[\w.]+)'/g)].map(m => m[1]));
    expect(used.size).toBeGreaterThan(80);
    const has = (d, k) => k in d || `${k}_other` in d;
    expect([...used].filter(k => !has(fr, k) || !has(en, k))).toEqual([]);
  });
});

async function family() {
  const p = await newParent('lang');
  p.family.children = [
    { id: 'c-emma', name: 'Emma', xp: 0, gold: 100, pin: '1234', tasks: [task('t1', 'Faire son lit')], grades: [], sanctions: [] },
    { id: 'c-lucas', name: 'Lucas', xp: 0, gold: 0, pin: '4321', tasks: [], grades: [], sanctions: [] },
  ];
  const fam = await p.save(p.family);
  const childToken = (await api('unlockChildDirect', { familyName: p.familyName, childName: 'Emma', pin: '1234' })).body.token;
  return { p, fam, childToken };
}
const kid = (fams, id) => fams[0].children.find(c => c.id === id);

describe('setLanguage', () => {
  it('parent: son compte, renvoyé par me', async () => {
    const { p } = await family();
    const r = await api('setLanguage', { language: 'en' }, p.token);
    expect(r.status).toBe(200);
    expect(r.body.language).toBe('en');
    expect((await api('me', {}, p.token)).body.me.language).toBe('en');
  });

  it('parent: un enfant de sa famille (pas son compte), visible par l\'enfant', async () => {
    const { p, childToken } = await family();
    expect((await api('setLanguage', { language: 'en-GB', childId: 'c-lucas' }, p.token)).status).toBe(200);
    expect(kid(await p.me(), 'c-lucas').language).toBe('en-GB');
    expect(kid((await api('me', {}, childToken)).body.families, 'c-lucas').language).toBe('en-GB');
    expect((await api('me', {}, p.token)).body.me.language).toBe('auto');   // défaut des nouveaux profils: langue du système
  });

  it('enfant: soi-même seulement', async () => {
    const { p, childToken } = await family();
    expect((await api('setLanguage', { language: 'en' }, childToken)).status).toBe(200);
    expect((await api('setLanguage', { language: 'fr', childId: 'c-emma' }, childToken)).status).toBe(200);
    expect(kid(await p.me(), 'c-emma').language).toBe('fr');
    expect((await api('setLanguage', { language: 'en', childId: 'c-lucas' }, childToken)).status).toBe(403);
    expect(kid(await p.me(), 'c-lucas').language).toBe('auto');   // défaut des nouveaux profils: langue du système
  });

  it('parent: enfant d\'une autre famille refusé; non authentifié 401', async () => {
    const { p } = await family();
    const other = await newParent('langother');
    expect((await api('setLanguage', { language: 'en', childId: 'c-emma' }, other.token)).status).toBe(403);
    expect(kid(await p.me(), 'c-emma').language).toBe('auto');   // défaut des nouveaux profils: langue du système
    expect((await api('setLanguage', { language: 'en' })).status).toBe(401);
  });

  it('forme invalide: 400 (langue inconnue mais bien formée acceptée)', async () => {
    const { p } = await family();
    for (const language of [undefined, '', 'EN', 'e', 'english', 'en_GB', 'en-', 'en-GB-x-toolongvalue', 42, {}, 'fr; drop'])
      expect((await api('setLanguage', { language }, p.token)).status, String(language)).toBe(400);
    expect((await apiL('en', 'setLanguage', { language: 'x' }, p.token)).body.error).toBe('Invalid language.');
    expect((await api('setLanguage', { language: 'ar' }, p.token)).status).toBe(200);
    expect((await api('setLanguage', { language: 'zh-Hant' }, p.token)).status).toBe(200);
  });

  it('saveFamily (parent ou enfant, copie périmée ou forgée) n\'écrase pas la langue d\'un enfant', async () => {
    const { p, fam, childToken } = await family();
    await api('setLanguage', { language: 'en', childId: 'c-emma' }, p.token);
    const stale = structuredClone(fam);
    stale.children[1].language = 'de';
    await p.save(stale);
    expect(kid(await p.me(), 'c-emma').language).toBe('en');
    expect(kid(await p.me(), 'c-lucas').language).toBe('auto');   // défaut des nouveaux profils: langue du système
    const forged = structuredClone((await api('me', {}, childToken)).body.families[0]);
    forged.children[0].language = 'de';
    expect((await api('saveFamily', { family: forged }, childToken)).status).toBe(200);
    expect(kid(await p.me(), 'c-emma').language).toBe('en');
  });
});

describe('notifications dans la langue du destinataire', () => {
  async function setup({ emailNotifications = false } = {}) {
    const A = await newParent('plA');
    const B = await newParent('plB');
    A.family.children = [{ id: 'c-emma', name: 'Emma', xp: 0, gold: 100, pin: '1234', tasks: [task('t1', 'Faire son lit')], grades: [], sanctions: [] }];
    A.family.emailNotifications = emailNotifications;
    const base = await A.save(A.family);
    expect((await api('invite', { familyId: A.family.id, email: B.email }, A.token)).status).toBe(200);
    const childToken = (await api('unlockChildDirect', { familyName: A.familyName, childName: 'Emma', pin: '1234' })).body.token;
    const devices = { A: { token: A.token, sub: sub('A') }, B: { token: B.token, sub: sub('B') }, C: { token: childToken, sub: sub('C') } };
    for (const d of Object.values(devices)) expect((await api('subscribePush', { familyId: A.family.id, subscription: d.sub }, d.token)).status).toBe(200);
    // A et l'enfant en anglais, B sans langue (français)
    expect((await api('setLanguage', { language: 'en' }, A.token)).status).toBe(200);
    expect((await api('setLanguage', { language: 'en', childId: 'c-emma' }, A.token)).status).toBe(200);
    const save = async (who, f) => { const r = await api('saveFamily', { family: f }, devices[who].token); expect(r.status).toBe(200); return r.body.family; };
    await wait(); sent.length = 0; emails.length = 0;
    return { A, B, base: structuredClone((await api('me', {}, A.token)).body.families.find(f => f.id === A.family.id)), devices, save, fam: A.family.id };
  }
  const of = (d) => sent.filter(n => n.endpoint === d.sub.endpoint);

  it('quête cochée par l\'enfant: A en anglais, B en français (push et e-mail)', async () => {
    const { A, B, base, devices, save } = await setup({ emailNotifications: true });
    const f = structuredClone(base);
    f.taskRequests = [{ id: 'tr1', child: 'Emma', taskIndex: 0, taskName: 'Faire son lit', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    await save('C', f);
    await wait();
    expect(of(devices.A).map(n => [n.title, n.body])).toEqual([["⏳ Emma finished 'Faire son lit'", 'To approve: +10 XP, +5 gold']]);
    expect(of(devices.B).map(n => [n.title, n.body])).toEqual([["⏳ Emma a terminé 'Faire son lit'", 'À valider: +10 XP, +5 or']]);
    // langue jointe au push: le service worker l'utilise pour ses propres textes (bouton, texte par défaut)
    expect([of(devices.A)[0].lang, of(devices.B)[0].lang]).toEqual(['en', 'fr']);
    const mail = to => emails.find(m => m.to === to.toLowerCase());
    expect(mail(A.email)).toMatchObject({ subject: "⏳ Emma finished 'Faire son lit'", body: 'To approve: +10 XP, +5 gold' });
    expect(mail(B.email)).toMatchObject({ subject: "⏳ Emma a terminé 'Faire son lit'", body: 'À valider: +10 XP, +5 or' });
  });

  it('validation par B: l\'enfant (anglais) est prévenu en anglais', async () => {
    const { base, devices, save } = await setup();
    const f = structuredClone(base);
    Object.assign(f.children[0].tasks[0], { done: true, completedAt: Date.now() });
    await save('B', f);
    await wait();
    expect(of(devices.C).map(n => [n.title, n.body])).toEqual([["✅ Quest approved: 'Faire son lit'", '+10 XP, +5 gold']]);
  });

  it('rappel manuel d\'une quête: en anglais pour l\'enfant', async () => {
    const { A, devices, fam } = await setup();
    const r = await api('remindQuest', { familyId: fam, childId: 'c-emma', taskId: 't1' }, A.token);
    expect(r.body.sent).toBe(1);
    expect(of(devices.C)[0]).toMatchObject({ title: 'Quest reminder', body: 'Faire son lit' });
  });

  it('reminderPayload: fr par défaut, en sur demande', () => {
    const ts = [task('a', 'A'), task('b', 'B')];
    expect(reminderPayload('Emma', ts)).toMatchObject({ title: 'Rappel de quête', body: '2 quêtes à faire : A, B' });
    expect(reminderPayload('Emma', ts, 'en')).toMatchObject({ title: 'Quest reminder', body: '2 quests to do: A, B' });
  });
});

describe('e-mails dans la langue du destinataire', () => {
  it('invitation d\'une personne sans compte: langue de l\'invitant; avec compte: la sienne', async () => {
    const A = await newParent('mailA');
    await api('setLanguage', { language: 'en' }, A.token);
    await api('invite', { familyId: A.family.id, email: 'newbie@x.com' }, A.token);
    expect(emails.at(-1)).toMatchObject({ to: 'newbie@x.com', subject: `Invitation to join the “${A.familyName}” family` });
    const B = await newParent('mailB');                   // compte existant, sans langue → français
    await api('invite', { familyId: A.family.id, email: B.email }, A.token);
    expect(emails.at(-1).subject).toBe(`Invitation à la famille « ${A.familyName} »`);
    expect(emails.at(-1).body).toBe(`Parent vous a invité à rejoindre la famille « ${A.familyName} » sur DailyKids Quest IV.`);
  });

  it('code de réinitialisation dans la langue du compte', async () => {
    const A = await newParent('mailR');
    await api('setLanguage', { language: 'en' }, A.token);
    const r = await apiL(null, 'reset-password', { step: 1, email: A.email });
    expect(r.status).toBe(200);
    expect(emails.at(-1)).toMatchObject({ subject: 'Reset code - DailyKids Quest', body: `Your reset code: ${r.body.devCode}\nValid for 15 minutes.` });
    const B = await newParent('mailR');
    await apiL(null, 'reset-password', { step: 1, email: B.email });
    expect(emails.at(-1).subject).toBe('Code de réinitialisation - DailyKids Quest');
  });

  it('testEmail dans la langue de la requête', async () => {
    process.env.ADMIN_KEY = 'adm';
    await apiL('en', 'testEmail', { adminKey: 'adm', to: 'a@b.com' });
    expect(emails.at(-1)).toMatchObject({ subject: 'DailyKids test', body: 'DailyKids Quest test email.' });
    await apiL(null, 'testEmail', { adminKey: 'adm', to: 'a@b.com' });
    expect(emails.at(-1)).toMatchObject({ subject: 'Test DailyKids', body: 'E-mail de test DailyKids Quest.' });
  });
});

describe('contenus par défaut dans la langue du créateur', () => {
  const signup = (lang, n) => apiL(lang, 'signup', { email: `seed${n}${Date.now()}@x.com`, password: 'test123', name: 'P', familyName: `Seed${n}${Date.now() % 100000}` });
  it('inscription fr: récompenses actuelles; en: récompenses anglaises', async () => {
    const f = (await signup(null, 1)).body.families[0];
    expect(f.rewards.map(r => r.name)).toEqual(['Temps écran +30min', 'Session de jeu +1h', 'Pizza au dîner', 'Sortie à vélo', 'Soirée cinéma en famille', 'Sortie au parc d\'attraction']);
    const e = (await signup('en', 2)).body.families[0];
    expect(e.rewards.map(r => r.name)).toEqual(['Screen time +30min', 'Gaming session +1h', 'Pizza for dinner', 'Bike ride', 'Family movie night', 'Theme park trip']);
    expect(e.rewards.map(r => r.cost)).toEqual(f.rewards.map(r => r.cost));
  });
  it('createFamily en: récompenses anglaises', async () => {
    const p = await newParent('seedc');
    const r = await apiL('en', 'createFamily', { name: 'Second' }, p.token);
    expect(r.body.family.rewards[0].name).toBe('Screen time +30min');
  });
});

describe('langue enregistrée par défaut (revue I1)', () => {
  const mk = async (lang, n) => {
    const email = `deflang${n}${Date.now()}@x.com`, familyName = `Def${n}${Date.now() % 100000}`;
    const r = await apiL(lang, 'signup', { email, password: 'test123', name: 'Mum', familyName });
    expect(r.status).toBe(200);
    return { email, familyName, token: r.body.token, family: r.body.families[0] };
  };
  it('inscription: profil en auto, langue de la requête retenue si elle est au registre (X-Lang en / fr / inconnue / absente)', async () => {
    // tâche 3 (langues): les nouveaux comptes suivent la langue du système (auto), mémorisée dans detectedLanguage
    const meOf = async p => { const m = (await api('me', {}, p.token)).body.me; return [m.language, m.detectedLanguage]; };
    expect(await meOf(await mk('en', 1))).toEqual(['auto', 'en']);
    expect(await meOf(await mk('fr', 2))).toEqual(['auto', 'fr']);
    expect(await meOf(await mk('zz', 3))).toEqual(['auto', undefined]);
    expect(await meOf(await mk(null, 4))).toEqual(['auto', undefined]);
  });
  it('famille anglophone sans setLanguage: enfant ajouté par le parent dans sa langue, push et e-mail parent en anglais', async () => {
    const A = await mk('en', 5);
    const fam = structuredClone(A.family);
    fam.emailNotifications = true;
    fam.children = [{ id: 'c-amy', name: 'Amy', xp: 0, gold: 0, pin: '1234', tasks: [task('t1', 'Make the bed')], grades: [], sanctions: [] }];
    expect((await api('saveFamily', { family: fam }, A.token)).status).toBe(200);
    const base = (await api('me', {}, A.token)).body.families[0];
    expect([base.children[0].language, base.children[0].detectedLanguage]).toEqual(['auto', 'en']);   // auto, langue du créateur en attendant
    const childToken = (await api('unlockChildDirect', { familyName: A.familyName, childName: 'Amy', pin: '1234' })).body.token;
    const subA = sub('defA');
    expect((await api('subscribePush', { familyId: fam.id, subscription: subA }, A.token)).status).toBe(200);
    await wait(); sent.length = 0; emails.length = 0;
    const f = structuredClone(base);
    f.taskRequests = [{ id: 'tr1', child: 'Amy', taskIndex: 0, taskName: 'Make the bed', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    expect((await api('saveFamily', { family: f }, childToken)).status).toBe(200);
    await wait();
    expect(sent.filter(n => n.endpoint === subA.endpoint).map(n => n.title)).toEqual(["⏳ Amy finished 'Make the bed'"]);
    expect(emails.find(m => m.to === A.email)).toMatchObject({ subject: "⏳ Amy finished 'Make the bed'" });
  });
  it('enfant ajouté par un parent sans langue: aucune langue; langue forgée sur un nouvel enfant ignorée', async () => {
    const P = await mk(null, 6);
    const fam = structuredClone(P.family);
    fam.children = [{ id: 'c-x', name: 'Xavier', xp: 0, gold: 0, tasks: [], grades: [], sanctions: [], language: 'de' }];
    expect((await api('saveFamily', { family: fam }, P.token)).status).toBe(200);
    expect((await api('me', {}, P.token)).body.families[0].children[0]).toMatchObject({ language: 'auto' });   // défaut: langue du système
    expect((await api('me', {}, P.token)).body.families[0].children[0].detectedLanguage).toBeUndefined();
  });
});
