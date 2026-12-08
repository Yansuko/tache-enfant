import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

// Tâche 3 (niveaux et langues): registre étendu (es, ar, de, it, pt), détection ordonnée de la langue du système,
// repli langue → en → fr → clé, profils en « auto » et langue détectée (detectedLanguage) côté serveur.
const sent = [];
vi.mock('web-push', () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: 'pub', privateKey: 'priv' }),
    sendNotification: async (sub, payload) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); return {}; },
  },
}));

import { getApp, api, newParent } from './helpers.js';
import { setEmailSender, handleApi } from '../src/core.mjs';   // charge aussi public/i18n.js et les 7 dictionnaires

const I = globalThis.I18n;
const emails = [];
const wait = (ms = 5) => new Promise(r => setTimeout(r, ms));
const sub = n => ({ endpoint: `https://push.example/${n}-${Math.random().toString(36).slice(2)}`, keys: { p256dh: 'k', auth: 'a' } });
async function apiH(headers, action, body = {}, token) {
  const req = request(await getApp()).post('/api');
  if (token) req.set('Authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) req.set(k, v);
  return req.send({ action, ...body });
}
const meOf = async token => (await api('me', {}, token)).body;
beforeEach(() => { sent.length = 0; emails.length = 0; setEmailSender(async m => { emails.push(m); }); });

// Langues dont le dictionnaire est encore un simple emplacement (tâches 4 à 6): retirer le code une fois traduit,
// le test de parité ci-dessous s'active alors tout seul.
const PENDING = [];

describe('registre étendu', () => {
  it('7 langues avec nom natif, sens et format Intl', () => {
    expect(Object.keys(I.LOCALES)).toEqual(['fr', 'en', 'es', 'ar', 'de', 'it', 'pt']);
    expect(I.LOCALES.es).toEqual({ name: 'Español', dir: 'ltr', intl: 'es-ES' });
    expect(I.LOCALES.ar).toEqual({ name: 'العربية', dir: 'rtl', intl: 'ar-u-nu-latn' });
    expect(I.LOCALES.de).toEqual({ name: 'Deutsch', dir: 'ltr', intl: 'de-DE' });
    expect(I.LOCALES.it).toEqual({ name: 'Italiano', dir: 'ltr', intl: 'it-IT' });
    expect(I.LOCALES.pt).toEqual({ name: 'Português', dir: 'ltr', intl: 'pt-PT' });
    expect(I.dirOf('ar')).toBe('rtl');
    expect(I.fmtNumber(1234, {}, 'ar')).toMatch(/^1.?234$/);   // chiffres latins
  });
  it('dictionnaires chargés côté serveur, nom natif présent dans chacun', () => {
    for (const [code, l] of Object.entries(I.LOCALES)) expect(I.dict(code)[`ui.lang.${code}`], code).toBe(l.name);
  });
  it('option Automatique traduite en fr et en', () => {
    expect(I.t('ui.lang.auto', null, 'fr')).toBe('Automatique (langue du système)');
    expect(I.t('ui.lang.auto', null, 'en')).toBe('Automatic (system language)');
  });
  for (const code of Object.keys(I.LOCALES).filter(c => c !== 'fr')) {
    (PENDING.includes(code) ? it.skip : it)(`parité ${code} avec fr`, () => {
      expect(I.checkParity(I.dict('fr'), I.dict(code), code)).toEqual([]);
    });
  }
});

describe('t(): repli langue → en → fr → clé', () => {
  it('clé absente d\'une langue partielle: anglais, sinon français, sinon la clé', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    I.register('en', { 'test3.enOnly': 'English only' });
    I.register('fr', { 'test3.enOnly': 'Français', 'test3.frOnly': 'Seulement fr' });
    expect(I.t('test3.enOnly', null, 'de')).toBe('English only');
    expect(I.t('test3.frOnly', null, 'ar')).toBe('Seulement fr');
    expect(I.t('test3.none', null, 'ar')).toBe('test3.none');
    I.register('en', { 'test3.both': 'Cancel' });   // toutes les langues sont traduites: clé de test absente de ar
    I.register('fr', { 'test3.both': 'Annuler' });
    expect(I.t('test3.both', null, 'ar')).toBe('Cancel');
    expect(I.t('test3.both', null, 'fr')).toBe('Annuler');
  });
  it('pluriel choisi selon la règle de la langue demandée, même en repli', () => {
    I.register('en', { 'test3.n_one': 'one {n}', 'test3.n_two': 'two {n}', 'test3.n_other': 'other {n}' });
    expect(I.t('test3.n', { n: 2 }, 'ar')).toBe('two 2');    // ar: 2 → « two », absent de la règle anglaise
    expect(I.t('test3.n', { n: 1 }, 'de')).toBe('one 1');
    expect(I.t('test3.n', { n: 0 }, 'en')).toBe('other 0');
  });
});

describe('detect(): première langue gérée dans l\'ordre, repli anglais', () => {
  it('variantes régionales et d\'écriture, casse insensible', () => {
    expect(I.detect(['pt-BR'])).toBe('pt');
    expect(I.detect(['es-MX', 'fr'])).toBe('es');
    expect(I.detect(['ar-EG'])).toBe('ar');
    expect(I.detect(['de-AT'])).toBe('de');
    expect(I.detect(['IT-it'])).toBe('it');
    expect(I.detect(['FR-ca'])).toBe('fr');
  });
  it('ordre respecté, langues non gérées sautées', () => {
    expect(I.detect(['zh-Hant', 'nl', 'ja', 'de-CH', 'fr'])).toBe('de');
    expect(I.detect(['en-US', 'fr'])).toBe('en');
    expect(I.detect(['fr', 'en'])).toBe('fr');
  });
  it('aucune langue gérée → en', () => {
    expect(I.detect(['zh-Hant', 'nl', 'ja'])).toBe('en');
    expect(I.detect([])).toBe('en');
    expect(I.detect(undefined)).toBe('en');
  });
});

describe('serveur: profils « auto » et langue détectée', () => {
  const signup = async (headers, n) => {
    const email = `auto${n}${Date.now()}@x.com`;
    const r = await apiH(headers, 'signup', { email, password: 'test123', name: 'P', familyName: `Auto${n}${Date.now() % 100000}` });
    expect(r.status).toBe(200);
    return { email, token: r.body.token, family: r.body.families[0] };
  };

  it('inscription: profil en auto, langue détectée retenue (X-Lang ar-EG → ar, X-Lang-System prioritaire)', async () => {
    const A = await signup({ 'X-Lang': 'ar-EG' }, 1);
    expect((await meOf(A.token)).me).toMatchObject({ language: 'auto', detectedLanguage: 'ar' });
    const B = await signup({ 'X-Lang': 'fr', 'X-Lang-System': 'de-AT' }, 2);
    expect((await meOf(B.token)).me).toMatchObject({ language: 'auto', detectedLanguage: 'de' });
    const C = await signup({}, 3);
    expect((await meOf(C.token)).me.language).toBe('auto');
    expect((await meOf(C.token)).me.detectedLanguage).toBeUndefined();
  });

  it('X-Lang ar-EG ne casse rien: erreurs en arabe (dictionnaire complet depuis la tâche 6), requêtes normales', async () => {
    const r = await apiH({ 'X-Lang': 'ar-EG' }, 'login', { email: 'nobody@x.com', password: 'bad' });
    expect(r.body).toEqual({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.', code: 'api.login.failed' });
    const P = await newParent('arx');
    expect((await apiH({ 'X-Lang': 'ar-EG' }, 'me', {}, P.token)).status).toBe(200);
    expect((await apiH({ 'X-Lang': 'zh-Hant' }, 'me', {}, P.token)).status).toBe(200);
  });

  it('setLanguage accepte auto; detectedLanguage suit l\'appareil pour un profil auto seulement', async () => {
    const P = await newParent('det');
    expect((await meOf(P.token)).me.language).toBe('auto');
    await apiH({ 'X-Lang-System': 'es-MX' }, 'me', {}, P.token);
    expect((await meOf(P.token)).me.detectedLanguage).toBe('es');
    await apiH({ 'X-Lang': 'pt-BR' }, 'me', {}, P.token);              // X-Lang seul (synchro): rien n'est noté (revue I1)
    expect((await meOf(P.token)).me.detectedLanguage).toBe('es');
    await apiH({ 'X-Lang': 'pt-BR' }, 'login', { email: P.email, password: P.password });   // connexion: X-Lang à défaut
    expect((await meOf(P.token)).me.detectedLanguage).toBe('pt');
    await apiH({ 'X-Lang-System': 'ja' }, 'me', {}, P.token);         // non gérée: inchangée
    expect((await meOf(P.token)).me.detectedLanguage).toBe('pt');
    expect((await api('setLanguage', { language: 'en' }, P.token)).status).toBe(200);
    await apiH({ 'X-Lang-System': 'de' }, 'me', {}, P.token);         // choix explicite: plus mis à jour
    expect((await meOf(P.token)).me).toMatchObject({ language: 'en', detectedLanguage: 'pt' });
    expect((await api('setLanguage', { language: 'auto' }, P.token)).status).toBe(200);
    await apiH({ 'X-Lang-System': 'de' }, 'me', {}, P.token);
    expect((await meOf(P.token)).me).toMatchObject({ language: 'auto', detectedLanguage: 'de' });
    expect((await api('setLanguage', { language: 'AUTO' }, P.token)).status).toBe(400);
  });

  it('enfant: nouveau profil auto (langue du créateur en attendant), détectée à sa connexion, jamais par le parent; champ non forgeable', async () => {
    const P = await signup({ 'X-Lang': 'en-GB' }, 4);
    const fam = structuredClone(P.family);
    fam.children = [{ id: 'c-amy', name: 'Amy', xp: 0, gold: 0, pin: '1234', tasks: [], grades: [], sanctions: [], language: 'de', detectedLanguage: 'it' }];
    expect((await api('saveFamily', { family: fam }, P.token)).status).toBe(200);
    const kidOf = async () => (await meOf(P.token)).families[0].children[0];
    expect(await kidOf()).toMatchObject({ language: 'auto', detectedLanguage: 'en' });
    const unlock = await apiH({ 'X-Lang-System': 'es-ES' }, 'unlockChildDirect', { familyName: fam.name, childName: 'Amy', pin: '1234' });
    expect(unlock.status).toBe(200);
    expect((await kidOf()).detectedLanguage).toBe('es');
    await apiH({ 'X-Lang-System': 'pt' }, 'me', {}, unlock.body.token);
    expect((await kidOf()).detectedLanguage).toBe('pt');
    await apiH({ 'X-Lang-System': 'de' }, 'me', {}, P.token);        // requête du parent: l'enfant ne change pas
    expect((await kidOf()).detectedLanguage).toBe('pt');
    const forged = structuredClone((await meOf(P.token)).families[0]);
    forged.children[0].detectedLanguage = 'ar'; forged.children[0].language = 'it';
    expect((await api('saveFamily', { family: forged }, P.token)).status).toBe(200);
    expect(await kidOf()).toMatchObject({ language: 'auto', detectedLanguage: 'pt' });
  });

  it('destinataires: push et e-mail dans la langue explicite, sinon détectée, sinon fr', async () => {
    const A = await signup({ 'X-Lang-System': 'en-US' }, 5);           // auto, détectée en
    const fam = structuredClone(A.family);
    fam.emailNotifications = true;
    fam.children = [{ id: 'c-zoe', name: 'Zoé', xp: 0, gold: 0, pin: '1234', tasks: [{ id: 't1', name: 'Lit', xp: 10, gold: 5, frequency: 'daily', done: false, completedAt: null }], grades: [], sanctions: [] }];
    expect((await api('saveFamily', { family: fam }, A.token)).status).toBe(200);
    const kidToken = (await apiH({ 'X-Lang-System': 'fr-FR' }, 'unlockChildDirect', { familyName: fam.name, childName: 'Zoé', pin: '1234' })).body.token;
    const sA = sub('A'), sK = sub('K');
    expect((await api('subscribePush', { familyId: fam.id, subscription: sA }, A.token)).status).toBe(200);
    expect((await api('subscribePush', { familyId: fam.id, subscription: sK }, kidToken)).status).toBe(200);
    await wait(); sent.length = 0; emails.length = 0;
    const base = (await meOf(A.token)).families[0];
    const f = structuredClone(base);
    f.taskRequests = [{ id: 'tr1', child: 'Zoé', taskIndex: 0, taskName: 'Lit', xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    expect((await api('saveFamily', { family: f }, kidToken)).status).toBe(200);
    await wait();
    expect(sent.filter(n => n.endpoint === sA.endpoint).map(n => [n.title, n.lang])).toEqual([["⏳ Zoé finished 'Lit'", 'en']]);
    expect(emails.find(m => m.to === A.email)).toMatchObject({ subject: "⏳ Zoé finished 'Lit'" });
    // validation par le parent: l'enfant (auto, détectée fr) prévenu en français; explicite en → anglais
    sent.length = 0;
    const g = structuredClone((await meOf(A.token)).families[0]);
    Object.assign(g.children[0].tasks[0], { done: true, completedAt: Date.now() });
    expect((await api('saveFamily', { family: g }, A.token)).status).toBe(200);
    await wait();
    expect(sent.filter(n => n.endpoint === sK.endpoint).map(n => n.lang)).toEqual(['fr']);
    // reset du mot de passe: langue détectée du compte
    await apiH({}, 'reset-password', { step: 1, email: A.email });
    expect(emails.at(-1).subject).toBe('Reset code - DailyKids Quest');
  });

  it('profil existant avec une langue enregistrée: choix explicite conservé (aucun changement)', async () => {
    const P = await newParent('legacy');
    expect((await api('setLanguage', { language: 'fr' }, P.token)).status).toBe(200);
    await apiH({ 'X-Lang-System': 'en-GB' }, 'login', { email: P.email, password: P.password });
    await apiH({ 'X-Lang-System': 'en-GB' }, 'me', {}, P.token);
    const me = (await meOf(P.token)).me;
    expect(me.language).toBe('fr');
    expect(me.detectedLanguage).toBeUndefined();
  });
});

// Revue finale I1: la langue détectée n'est notée qu'à la connexion (ou quand le client signale un changement par
// X-Lang-System), jamais à chaque requête de synchro: aucune réécriture de la famille ni du compte en boucle.
describe('detectedLanguage: écritures limitées (revue I1)', () => {
  const mem = () => {
    const m = new Map(), sets = [];
    return {
      sets, m,
      get: async k => (m.has(k) ? structuredClone(m.get(k)) : null),
      set: async (k, v) => { sets.push(k); m.set(k, structuredClone(v)); },
      del: async k => { m.delete(k); },
      list: async () => [...m.keys()],
    };
  };
  const call = (store, action, body = {}, token, headers = {}) =>
    handleApi({ action, token, body, lang: headers['X-Lang'], system: headers['X-Lang-System'] }, store);

  it('deux appareils de langues différentes (même enfant auto) et synchros répétées: aucune écriture de famille ni de compte', async () => {
    const store = mem();
    const su = await call(store, 'signup', { email: 'i1@x.com', password: 'test123', name: 'P', familyName: 'FamIone' }, null, { 'X-Lang': 'fr' });
    expect(su.status).toBe(200);
    const fam = structuredClone(su.body.families[0]);
    fam.children = [{ id: 'c-a', name: 'Ana', xp: 0, gold: 0, pin: '1234', tasks: [], grades: [], sanctions: [] }];
    expect((await call(store, 'saveFamily', { family: fam }, su.body.token)).status).toBe(200);
    const unlock = h => call(store, 'unlockChildDirect', { familyName: 'FamIone', childName: 'Ana', pin: '1234' }, null, h);
    const A = (await unlock({ 'X-Lang-System': 'es' })).body.token, B = (await unlock({ 'X-Lang-System': 'de' })).body.token;
    const P = su.body.token;
    store.sets.length = 0;
    for (let i = 0; i < 5; i++) {   // synchros: X-Lang (langue affichée) seulement, comme le client hors changement
      await call(store, 'me', {}, A, { 'X-Lang': 'es' });
      await call(store, 'me', {}, B, { 'X-Lang': 'de' });
      await call(store, 'me', {}, P, { 'X-Lang': 'it' });
    }
    expect(store.sets.filter(k => k.startsWith('family:') || k.startsWith('account:'))).toEqual([]);
  });

  it('saveFamily concurrent jamais écrasé par la notation de la langue; langue notée à la connexion et sur signal', async () => {
    const store = mem();
    const su = await call(store, 'signup', { email: 'i1b@x.com', password: 'test123', name: 'P', familyName: 'FamItwo' }, null, { 'X-Lang-System': 'en' });
    const P = su.body.token;
    const fam = structuredClone(su.body.families[0]);
    fam.children = [{ id: 'c-b', name: 'Bo', xp: 0, gold: 0, pin: '1234', tasks: [], grades: [], sanctions: [] }];
    await call(store, 'saveFamily', { family: fam }, P);
    const K = (await call(store, 'unlockChildDirect', { familyName: 'FamItwo', childName: 'Bo', pin: '1234' }, null, { 'X-Lang-System': 'pt' })).body.token;
    const kid = () => store.m.get('family:' + fam.id).children[0];
    expect(kid().detectedLanguage).toBe('pt');
    // le client signale un changement de langue du système pendant qu'un parent enregistre la famille
    const f2 = structuredClone((await call(store, 'me', {}, P)).body.families[0]);
    f2.children[0].gold = 42;
    await Promise.all([call(store, 'me', {}, K, { 'X-Lang-System': 'ar' }), call(store, 'saveFamily', { family: f2 }, P)]);
    expect(kid().gold).toBe(42);                                       // l'enregistrement du parent n'est pas perdu
    await call(store, 'me', {}, K, { 'X-Lang-System': 'ar' });
    expect(kid().detectedLanguage).toBe('ar');
    expect(kid().gold).toBe(42);
    expect(store.m.get('account:i1b@x.com').detectedLanguage).toBe('en');
  });
});
