import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Exécute public/sw.js dans un faux contexte de service worker et renvoie ses gestionnaires d'événements.
function loadSw() {
  const handlers = {};
  const shown = [];
  const self = {
    addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); },
    registration: { showNotification: async (title, options) => { shown.push({ title, options }); } },
    skipWaiting: () => {},
  };
  const clients = { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} };
  const ctx = vm.createContext({ self, clients, console: { log() {}, error() {}, warn() {} }, Date, Intl });
  // importScripts du navigateur: exécute les scripts de public/ dans le même contexte global
  ctx.importScripts = (...files) => { for (const f of files) vm.runInContext(readFileSync(new URL('../public' + f, import.meta.url), 'utf8'), ctx); };
  vm.runInContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), ctx);
  const fire = async (type, event) => { const pending = []; for (const fn of handlers[type] || []) fn({ ...event, waitUntil: p => pending.push(p) }); await Promise.all(pending); };
  return { fire, shown };
}

describe('service worker: chaque push affiche une notification (exigé par iOS)', () => {
  it('push avec contenu JSON', async () => {
    const { fire, shown } = loadSw();
    await fire('push', { data: { json: () => ({ title: 'Titre', body: 'Texte', tag: 'task' }), text: () => '' } });
    expect(shown.map(n => [n.title, n.options.body, n.options.tag])).toEqual([['Titre', 'Texte', 'task']]);
  });

  it('push avec contenu texte brut', async () => {
    const { fire, shown } = loadSw();
    await fire('push', { data: { json: () => { throw new Error('pas du JSON'); }, text: () => 'Bonjour' } });
    expect(shown.map(n => [n.title, n.options.body])).toEqual([['DailyKids', 'Bonjour']]);
  });

  it('push sans aucun contenu: une notification générique est quand même affichée', async () => {
    const { fire, shown } = loadSw();
    await fire('push', { data: null });
    expect(shown.length).toBe(1);
    expect(shown[0].title).toBe('DailyKids');
  });

  it('textes par défaut en français sans langue connue (bouton « Ouvrir », « Il y a du nouveau »)', async () => {
    const { fire, shown } = loadSw();
    await fire('push', { data: null });
    expect([shown[0].options.body, shown[0].options.actions[0].title]).toEqual(['Il y a du nouveau', 'Ouvrir']);
  });

  it('langue du push (payload.lang), sinon celle enregistrée par la page (message SET_LANG)', async () => {
    let sw = loadSw();
    await sw.fire('push', { data: { json: () => ({ title: 'Quest approved', body: 'x', lang: 'en' }), text: () => '' } });
    expect(sw.shown[0].options.actions[0].title).toBe('Open');
    sw = loadSw();
    await sw.fire('message', { data: { type: 'SET_LANG', lang: 'en' } });
    await sw.fire('push', { data: null });
    expect([sw.shown[0].options.body, sw.shown[0].options.actions[0].title]).toEqual(['Something new is waiting', 'Open']);
  });
});
