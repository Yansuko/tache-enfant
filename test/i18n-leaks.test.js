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
// es/de: accents propres au français et mots français/anglais absents de ces langues (mots communs « no », « gold », « level »… hors liste)
const FOREIGN_ES_DE = /[àâçèêëîïôûùÿœæ]|\b(les|une|est|pour|avec|dans|vous|ton|tes|aucun|enfants?|quêtes?|tâches?|boutique|niveau|famille|valider|annuler|modifier|enregistrer|ajouter|supprimer|nouvelle?|rappels?|heure|très|assez|défaut|the|and|your|you|with|not|this|that|are|was|have|from|please|delete|cancel|save|add|new|child|children|quests?|grades?|settings|required|invalid|reminders?|pending|approved?|reject(?:ed)?|penalt(?:y|ies)|subject|family|weekly|monthly|wants?|sent|submitted|suggests?|reminder)\b/i;
// it/pt: leurs accents sont aussi français, mots seulement
const FOREIGN_IT_PT = /\b(les|une|est|pour|avec|dans|vous|ton|tes|aucun|enfants?|quêtes?|tâches?|boutique|niveau|famille|valider|annuler|modifier|enregistrer|ajouter|supprimer|nouvelle?|rappels?|heure|très|assez|défaut|the|and|your|you|with|not|this|that|are|was|have|from|please|delete|cancel|save|add|new|child|children|quests?|grades?|settings|required|invalid|reminders?|pending|approved?|reject(?:ed)?|penalt(?:y|ies)|subject|family|weekly|monthly|wants?|sent|submitted|suggests?|reminder)\b/i;
// ar: aucune lettre latine hors sigle XP, marque, prénom/famille saisis par le test (Emma, Leak…/Seed…), adresses et liens
const LATIN_AR = { test: s => /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(String(s).replace(/\bXP\b|DailyKids( Quest)?( IV)?|\bEmma\b|\b(Leak|Seed)\w*|\S+@\S+|https?:\/\/\S+|\b(BREVO_API_KEY|EMAIL_FROM)\b/g, '')) };
const LEAK = { en: FR, es: FOREIGN_ES_DE, de: FOREIGN_ES_DE, it: FOREIGN_IT_PT, pt: FOREIGN_IT_PT, ar: LATIN_AR };
// données de test par langue (contenus saisis: ils ne doivent pas être pris pour des reliquats)
const DATA = {
  en: { dad: 'Dad', t1: 'Make the bed', t2: 'Feed the cat', walk: 'Walk the dog', cake: 'Bake a cake', skate: 'Skateboard', motif: 'Rude words', maths: 'Maths' },
  es: { dad: 'Papá', t1: 'Hacer la cama', t2: 'Dar de comer al gato', walk: 'Pasear al perro', cake: 'Hacer un pastel', skate: 'Patinete', motif: 'Palabrotas', maths: 'Matemáticas' },
  it: { dad: 'Papà', t1: 'Rifare il letto', t2: 'Dare da mangiare al gatto', walk: 'Portare fuori il cane', cake: 'Fare una torta', skate: 'Monopattino', motif: 'Parolacce', maths: 'Matematica' },
  pt: { dad: 'Pai', t1: 'Fazer a cama', t2: 'Dar de comer ao gato', walk: 'Passear o cão', cake: 'Fazer um bolo', skate: 'Skate', motif: 'Palavrões', maths: 'Matemática' },
  ar: { dad: 'بابا', t1: 'ترتيب السرير', t2: 'إطعام القطة', walk: 'تنزيه الكلب', cake: 'خَبز كعكة', skate: 'لوح تزلج', motif: 'كلمات نابية', maths: 'الرياضيات' },
  de: { dad: 'Papa', t1: 'Bett machen', t2: 'Katze füttern', walk: 'Mit dem Hund Gassi gehen', cake: 'Kuchen backen', skate: 'Skateboard', motif: 'Schimpfwörter', maths: 'Mathe' },
};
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

for (const lang of ['en', 'es', 'de', 'it', 'pt', 'ar']) describe(`profil ${lang}: aucun texte français (ou anglais pour es/de) produit par le serveur`, () => {
  const D = DATA[lang];
  it('push et e-mails de toutes les actions (quêtes, achats, sanctions, propositions, notes, rappel, invitation, réinitialisation)', async () => {
    const id = ++n, email = `leak${id}${Date.now()}@x.com`, familyName = `Leak${id}x${Date.now() % 100000}`;
    const su = await apiL(lang, 'signup', { email, password: 'test123', name: D.dad, familyName });
    expect(su.status).toBe(200);
    const token = su.body.token, fam0 = su.body.families[0];
    fam0.children = [{ id: 'c-emma', name: 'Emma', xp: 0, gold: 100, pin: '1234', tasks: [task('t1', D.t1)], grades: [], sanctions: [] }];
    fam0.emailNotifications = true;
    expect((await api('saveFamily', { family: fam0 }, token)).status).toBe(200);
    expect((await api('setLanguage', { language: lang }, token)).status).toBe(200);
    expect((await api('setLanguage', { language: lang, childId: 'c-emma' }, token)).status).toBe(200);
    const kid = (await api('unlockChildDirect', { familyName, childName: 'Emma', pin: '1234' })).body.token;
    for (const [t, s] of [[token, sub('P')], [kid, sub('C')]]) expect((await api('subscribePush', { familyId: fam0.id, subscription: s }, t)).status).toBe(200);
    const cur = async () => structuredClone((await api('me', {}, token)).body.families.find(f => f.id === fam0.id));
    const save = async (t, f) => { const r = await api('saveFamily', { family: f }, t); expect(r.status).toBe(200); await wait(); };

    let f = await cur();   // l'enfant coche, propose (quête, tâche, article) et demande un achat
    f.taskRequests = [{ id: 'tr1', child: 'Emma', taskIndex: 0, taskName: D.t1, xp: 10, gold: 5, status: 'pending', submittedAt: Date.now() }];
    f.proposals = [{ id: 'p1', child: 'Emma', name: D.walk, type: 'quest', status: 'pending' },
      { id: 'p2', child: 'Emma', name: D.cake, xp: 5, gold: 2, status: 'pending' },
      { id: 'p3', child: 'Emma', name: D.skate, cost: 80, type: 'reward', status: 'pending' }];
    const rw = f.rewards[0];
    f.requests = [{ id: 'q1', child: 'Emma', name: rw.name, cost: rw.cost, icon: rw.icon, status: 'pending', submittedAt: Date.now() }];
    await save(kid, f);
    f = await cur();       // le parent valide, ajoute une quête, sanctionne, approuve l'achat
    Object.assign(f.children[0].tasks[0], { done: true, completedAt: Date.now() });
    f.children[0].tasks.push(task('t2', D.t2));
    f.children[0].sanctions = [{ motif: D.motif, gold: 5, date: Date.now() }];
    f.requests[0].status = 'approved';
    await save(token, f);
    const g = await api('submitGrade', { familyId: fam0.id, childName: 'Emma', subject: D.maths, grade: '15', gold: 3 }, kid);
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
      .filter(s => LEAK[lang].test(String(s).replace(/<[^>]*>/g, ' ').replace(/DailyKids Quest( IV)?/g, '')));
    expect(leaks).toEqual([]);
  });

});

describe('contenus par défaut et page serveur', () => {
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

  for (const lang of ['es', 'de', 'it', 'pt', 'ar']) it(`famille créée en ${lang}: contenus par défaut (récompenses, quêtes, sanctions, barème) dans la langue, sans français ni anglais`, async () => {
    const su = await apiL(lang, 'signup', { email: `seed${lang}${Date.now()}@x.com`, password: 'test123', name: DATA[lang].dad, familyName: `Seed${lang}${Date.now() % 100000}` });
    const fam = su.body.families[0];
    const seeds = strings({ rewards: fam.rewards, questList: fam.questList, sanctionsList: fam.sanctionsList });
    expect(seeds.length).toBeGreaterThan(8);
    expect(seeds.filter(s => LEAK[lang].test(s))).toEqual([]);
    expect(fam.gradeScale?.length, 'barème propre à la langue').toBeGreaterThan(0);
    expect(fam.gradeScale.flatMap(r => r.labels).filter(s => LEAK[lang].test(s) || /^(tb|ab)$/i.test(s))).toEqual([]);
    const kidFam = structuredClone(fam);
    kidFam.children = [{ id: 'c1', name: 'Emma', xp: 0, gold: 0, pin: '1234', tasks: [] }];
    expect((await api('saveFamily', { family: kidFam }, su.body.token)).status).toBe(200);
    expect((await api('submitGrade', { familyId: fam.id, childName: 'Emma', subject: DATA[lang].maths, grade: fam.gradeScale[0].labels.at(-1), gold: 1 })).status).toBe(200);
  });

  it('index.html: chaque alert/confirm/prompt reçoit un texte traduit t(...)', () => {
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const calls = [...html.matchAll(/\b(alert|confirm|prompt)\(([^)]?)/g)].filter(m => !/\.prompt\(/.test(html.slice(m.index - 2, m.index + 7)));
    expect(calls.length).toBeGreaterThan(20);
    expect(calls.filter(m => !html.slice(m.index).match(/^\w+\(\s*(!?\s*)?t\(/)).map(m => html.slice(m.index, m.index + 60))).toEqual([]);
  });
});

// Heuristique de reliquats dans les dictionnaires: une valeur identique à l'anglais ou au français n'est tolérée que pour
// les clés listées ici, chacune JUSTIFIÉE (sigle, marque, emprunt courant, mot identique dans la langue).
describe('dictionnaires es/de/it/pt: aucune valeur laissée en anglais ou en français', async () => {
  const I = (await import('../src/core.mjs').then(() => globalThis.I18n));
  const NATIVE = Object.fromEntries(['fr', 'en', 'es', 'ar', 'de', 'it', 'pt'].map(c => [`ui.lang.${c}`, 'nom natif de la langue']));
  const COMMON = {
    'ui.common.ok': 'sigle OK', 'ui.app.title': 'marque DailyKids Quest IV', 'ui.event.xpMult': 'sigle XP + multiplicateur',
    'ui.appearance.auto': '« Auto »: même mot', 'ui.authParent.demo': 'identifiants de démonstration (donnée technique, pas de la langue)',
    'api.raw': 'message brut {message}, sans mot', 'ui.xs.pointTitle': 'format {subject}: {grade} ({date}), sans mot',
    'ui.nav.stats': 'abréviation usuelle « Stats » (la barre de 5 onglets doit tenir à 320 px)',
  };
  // Chaque exception est JUSTIFIÉE: mot identique dans la langue (pas un reliquat), sigle, marque ou donnée technique.
  const EXCEPTIONS = {
    es: { ...NATIVE, ...COMMON,
      'ui.common.httpError': '« Error {status} »: « error » est aussi le mot espagnol', 'ui.common.error': '« Error: … »: mot espagnol identique',
      'api.error': '« Error: … »: mot espagnol identique', 'ui.push.no': '« no »: mot espagnol identique',
      'ui.day.mon': '« Lun »: abréviation espagnole identique', 'ui.day.tue': '« Mar »: abréviation espagnole identique',
      'ui.levels.total': '« Total: … XP »: mot espagnol identique', 'ui.levels.totalNone': '« Total: — »: mot espagnol identique',
      'ui.stats.xpTotal': '« XP total »: sigle XP + « total » espagnol', 'ui.xs.perWeek': '« /sem »: abréviation espagnole de semana' },
    de: { ...NATIVE, ...COMMON,
      'ui.nav.shop': '« Shop »: mot allemand courant', 'ui.shop.title': '« Shop »: mot allemand courant',
      'ui.home.level': '« Level »: emprunt allemand courant (jeu)', 'ui.celebrate.level': '« Level »: emprunt allemand courant (jeu)',
      'ui.event.goldMult': '« Gold »: mot allemand', 'ui.common.goldLabel': '« Gold »: mot allemand', 'ui.stats.gold': '« Gold »: mot allemand',
      'ui.parentGrades.goldLabel': '« Gold: »: mot allemand', 'ui.reset.devCode': 'texte de développement (« Dev: Code = »)',
      'ui.childGrades.grade': '« Note »: mot allemand (une note scolaire)', 'ui.parentGrades.gradeLabel': '« Note: »: mot allemand',
      'ui.parentGrades.dateGrade': '« Note »: mot allemand', 'ui.xs.grade': '« Note »: mot allemand',
      'ui.templates.name': '« Name »: mot allemand', 'ui.events.name': '« Name »: mot allemand',
      'ui.levels.start': '« Start (XP) »: mot allemand', 'ui.levels.row': '« Level … → … »: emprunt allemand courant',
      'ui.xs.trend': '« Trend »: mot allemand' },
  };
  EXCEPTIONS.it = { ...NATIVE, ...COMMON,
    'ui.settings.account': '« Account »: emprunt italien courant', 'ui.auth.email': '« Email »: mot italien courant', 'ui.auth.password': '« Password »: mot italien courant',
    'ui.push.no': '« no »: mot italien identique', 'mail.test.subject': '« Test »: mot italien courant',
    'ui.day.mon': '« Lun »: abréviation italienne identique', 'ui.day.tue': '« Mar »: abréviation italienne identique',
    'ui.day.wed': '« Mer »: abréviation italienne identique', 'ui.day.fri': '« Ven »: abréviation italienne identique' };
  EXCEPTIONS.pt = { ...NATIVE, ...COMMON,
    'ui.auth.email': '« Email »: mot portugais courant',
    'ui.levels.total': '« Total: … XP »: mot portugais identique', 'ui.levels.totalNone': '« Total: — »: mot portugais identique',
    'ui.stats.xpTotal': '« XP total »: sigle XP + « total » portugais' };
  for (const lang of ['es', 'de', 'it', 'pt']) it(`${lang}: valeurs identiques à en/fr uniquement pour les exceptions justifiées`, () => {
    const d = I.dict(lang), en = I.dict('en'), fr = I.dict('fr');
    const same = Object.keys(d).filter(k => d[k] === en[k] || d[k] === fr[k]);
    const unlisted = same.filter(k => !(k in EXCEPTIONS[lang]));
    expect(unlisted, 'valeurs identiques à l\'anglais ou au français, non justifiées').toEqual([]);
    expect(Object.keys(EXCEPTIONS[lang]).filter(k => !same.includes(k)), 'exceptions périmées (la valeur a changé)').toEqual([]);
  });
});

describe('pluriels es/de/it/pt', async () => {
  const I = (await import('../src/core.mjs').then(() => globalThis.I18n));
  it('1 / 2 / 0 / grand nombre', () => {
    expect([1, 2, 0].map(n => I.t('ui.parentGrades.count', { n }, 'es'))).toEqual(['1 nota', '2 notas', '0 notas']);
    expect(I.t('ui.parentGrades.count', { n: 1000000 }, 'es')).toBe('1000000 de notas');
    expect([1, 2].map(n => I.t('ui.stats.tasksCount', { n }, 'de'))).toEqual(['1 Aufgabe', '2 Aufgaben']);
    expect([1, 2].map(n => I.t('ui.family.childCount', { n }, 'de'))).toEqual(['1 Kind', '2 Kinder']);
    expect([1, 3].map(n => I.t('ui.quests.group.progress', { n, done: 1 }, 'es'))).toEqual(['1/1 hecha', '1/3 hechas']);
    expect([1, 2, 0].map(n => I.t('ui.parentGrades.count', { n }, 'it'))).toEqual(['1 voto', '2 voti', '0 voti']);
    expect(I.t('ui.parentGrades.count', { n: 1000000 }, 'it')).toBe('1000000 di voti');
    expect([1, 2, 0].map(n => I.t('ui.parentGrades.count', { n }, 'pt'))).toEqual(['1 nota', '2 notas', '0 notas']);
    expect(I.t('ui.parentGrades.count', { n: 1000000 }, 'pt')).toBe('1000000 de notas');
    expect([1, 2].map(n => I.t('ui.stats.tasksCount', { n }, 'pt'))).toEqual(['1 tarefa', '2 tarefas']);
    expect([1, 2].map(n => I.t('ui.stats.tasksCount', { n }, 'it'))).toEqual(['1 attività', '2 attività']);
    expect([1, 3].map(n => I.t('ui.quests.group.progress', { n, done: 1 }, 'pt'))).toEqual(['1/1 concluída', '1/3 concluídas']);
    expect([1, 3].map(n => I.t('ui.quests.group.progress', { n, done: 1 }, 'it'))).toEqual(['1/1 completata', '1/3 completate']);
    expect([1, 2].map(n => I.t('ui.family.childCount', { n }, 'it'))).toEqual(['1 bambino', '2 bambini']);
    expect([1, 5].map(n => I.t('api.tooManyAttempts', { n }, 'es'))).toEqual(['Demasiados intentos. Inténtalo de nuevo en 1 minuto.', 'Demasiados intentos. Inténtalo de nuevo en 5 minutos.']);
  });
});

// Tâche 6 (arabe): aucune lettre latine dans les phrases arabes, hors exceptions justifiées (sigle XP, marque,
// noms natifs, noms techniques de paramètres/variables, exemples d'adresses, noms de produits Apple).
describe('dictionnaire ar: pas de lettres latines résiduelles', async () => {
  const I = (await import('../src/core.mjs').then(() => globalThis.I18n));
  const OK = /\{\w+\}|\bXP\b|DailyKids( Quest)?( IV)?/g;   // paramètres, sigle, marque
  const EXCEPTIONS = {
    ...Object.fromEntries(['fr', 'en', 'es', 'de', 'it', 'pt'].map(c => [`ui.lang.${c}`, 'nom natif de la langue'])),
    'ui.auth.emailPlaceholder': 'exemple d\'adresse e-mail', 'ui.family.invitePlaceholder': 'exemple d\'adresse e-mail',
    'ui.authParent.demo': 'identifiants de démonstration (donnée technique)',
    'ui.install.iosHelp': 'nom de produit Safari', 'ui.push.iosSafari': 'nom de produit Safari',
    'ui.push.iosUnsupported': 'noms de produits iPhone, iOS, Safari', 'ui.push.detail': 'nom d\'API technique PushManager',
    'api.admin.noEmailSender': 'variables d\'environnement BREVO_API_KEY / EMAIL_FROM',
    'api.childId.required': 'nom de paramètre technique childId', 'api.familyId.required': 'nom de paramètre technique familyId',
    'api.level.configRequired': 'nom de paramètre technique levelConfig', 'api.push.endpointRequired': 'nom de paramètre technique endpoint',
    'api.notify.titleRequired': 'nom de paramètre technique title',
    'api.stats.badEnd': 'paramètre endDate et format YYYY-MM-DD', 'api.stats.badStart': 'paramètre startDate et format YYYY-MM-DD',
    'api.stats.badRange': 'paramètres startDate/endDate',
  };
  it('toutes les valeurs sans lettres latines (hors exceptions), toutes les valeurs en écriture arabe', () => {
    const d = I.dict('ar');
    const latin = Object.keys(d).filter(k => /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(d[k].replace(OK, '')));
    expect(latin.filter(k => !(k in EXCEPTIONS)), 'lettres latines non justifiées').toEqual([]);
    expect(Object.keys(EXCEPTIONS).filter(k => !latin.includes(k)), 'exceptions périmées').toEqual([]);
    const noArabic = Object.keys(d).filter(k => !/[؀-ۿ]/.test(d[k]) && !k.startsWith('ui.lang.'));
    expect(noArabic.sort()).toEqual(['api.raw', 'ui.app.title', 'ui.auth.emailPlaceholder', 'ui.event.xpMult', 'ui.family.invitePlaceholder', 'ui.stats.na', 'ui.xs.pointTitle'].sort());
  });
  it('ponctuation arabe: pas de virgule, point-virgule ni point d\'interrogation latins entre mots arabes', () => {
    const d = I.dict('ar');
    expect(Object.keys(d).filter(k => /[؀-ۿ]\s*[,;?]/.test(d[k]))).toEqual([]);
  });
});

describe('pluriels ar (6 formes CLDR) et isolation bidirectionnelle des valeurs', async () => {
  const I = (await import('../src/core.mjs').then(() => globalThis.I18n));
  const G = globalThis.Grades;
  it('0 / 1 / 2 / 3-10 / 11-99 / 100+', () => {
    expect([0, 1, 2, 3, 11, 100].map(n => I.t('ui.parentGrades.count', { n }, 'ar'))).toEqual(['لا علامات', 'علامة واحدة', 'علامتان', '3 علامات', '11 علامة', '100 علامة']);
    expect([0, 1, 2, 5, 25, 102].map(n => I.t('ui.family.childCount', { n }, 'ar'))).toEqual(['لا أطفال', 'طفل واحد', 'طفلان', '5 أطفال', '25 طفلًا', '102 طفل']);
    expect([1, 2, 10, 12].map(n => I.t('ui.stats.tasksCount', { n }, 'ar'))).toEqual(['مهمة واحدة', 'مهمتان', '10 مهام', '12 مهمة']);
    expect(I.t('api.tooManyAttempts', { n: 2 }, 'ar')).toBe('محاولات كثيرة جدًا. أعد المحاولة بعد دقيقتين.');
    expect(I.t('ui.quests.group.progress', { done: 1, n: 3 }, 'ar')).toBe('1/3 منجزة');   // nombres non isolés: « 1/3 » garde son ordre
  });
  it('valeurs textuelles isolées (FSI…PDI) dans une phrase droite-à-gauche, jamais en ltr ni pour les nombres', () => {
    expect(I.t('ui.lock.hello', { name: 'Emma' }, 'ar')).toBe('مرحبًا ⁨Emma⁩!');
    expect(I.t('push.reward.request', { child: 'Emma', name: 'Pizza!', cost: 10 }, 'ar')).toBe('🎁 يطلب ⁨Emma⁩ «⁨Pizza!⁩»');
    expect(I.t('ui.lock.hello', { name: 'Emma' }, 'fr')).toBe('Salut Emma !');
    expect(I.t('ui.levels.current', { level: 3, xp: '1 250' }, 'ar')).toBe('حاليًا في المستوى 3 بـ1 250 XP.');
  });
  it('barème arabe par défaut: libellés acceptés avec ou sans voyelles brèves', () => {
    expect(G.SCALES.ar.map(r => r.labels[0])).toEqual(['ممتاز', 'جيد جدًا', 'جيد']);
    expect(G.parseGrade('جيد جدا', G.SCALES.ar)).toMatchObject({ ok: true, value20: 15 });
    expect(G.parseGrade('جيد جدًا', G.SCALES.ar)).toMatchObject({ ok: true, value20: 15 });
    expect(G.parseGrade('ممتاز', G.SCALES.ar)).toMatchObject({ ok: true, value20: 18 });
  });
});
