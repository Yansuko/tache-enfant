import { describe, it, expect, beforeAll } from 'vitest';

let Ux;
beforeAll(async () => {
  await import('../public/ux.js');
  Ux = globalThis.Ux;
});

describe('migrateTab', () => {
  it('parent: onglets actuels inchangés', () => {
    for (const id of ['inbox', 'taches', 'sanctions', 'stats', 'reglages']) expect(Ux.migrateTab(id, 'parent')).toBe(id);
  });
  it('parent: anciens onglets redirigés', () => {
    expect(Ux.migrateTab('grades', 'parent')).toBe('inbox');
    expect(Ux.migrateTab('enfants', 'parent')).toBe('reglages');
    expect(Ux.migrateTab('famille', 'parent')).toBe('reglages');
  });
  it('parent: alias des raccourcis (?tab=quetes…)', () => {
    expect(Ux.migrateTab('quetes', 'parent')).toBe('taches');
    expect(Ux.migrateTab('boutique', 'parent')).toBe('sanctions');
  });
  it('parent: inconnu, vide ou hérité de l\'objet → Quêtes', () => {
    for (const id of [undefined, null, '', 'nope', 'constructor', '__proto__', 'toString']) expect(Ux.migrateTab(id, 'parent')).toBe('taches');
  });
  it('enfant: onglets inchangés, alias et anciens ids parent ramenés aux siens', () => {
    for (const id of ['accueil', 'notes', 'recompenses']) expect(Ux.migrateTab(id, 'enfant')).toBe(id);
    expect(Ux.migrateTab('quetes', 'enfant')).toBe('accueil');
    expect(Ux.migrateTab('taches', 'enfant')).toBe('accueil');
    expect(Ux.migrateTab('grades', 'enfant')).toBe('notes');
    expect(Ux.migrateTab('boutique', 'enfant')).toBe('recompenses');
    for (const id of ['famille', 'reglages', 'inbox', undefined, 'constructor']) expect(Ux.migrateTab(id, 'enfant')).toBe('accueil');
  });
  it('rôle inconnu: traité comme enfant', () => {
    expect(Ux.migrateTab('famille', undefined)).toBe('accueil');
  });
});

const sample = () => ({
  taskRequests: [{ child: 'Lucas', status: 'pending', submittedAt: 30 }, { child: 'Emma', status: 'approved', submittedAt: 1 }, { child: 'Emma', status: 'pending', submittedAt: 10 }],
  gradeRequests: [{ id: 'g2', child: 'Emma', status: 'pending', submittedAt: 50 }, null, { id: 'g1', child: 'Lucas', status: 'pending', submittedAt: 20 }, { id: 'g0', child: 'Emma', status: 'refused' }],
  requests: [{ id: 'req_200_a', child: 'Emma', status: 'pending' }, { id: 'req_100_b', child: 'Lucas', status: 'pending' }, { id: 'req_5_c', child: 'Emma', status: 'refused' }],
  proposals: [{ child: 'Emma', status: 'pending', type: 'quest', proposedAt: 9 }, { child: 'Lucas', status: 'pending', type: 'reward' }, { child: 'Emma', status: 'accepted', type: 'reward' }, { child: 'Emma', status: 'pending', type: 'reward' }, { child: 'Emma', status: 'withdrawn', type: 'quest' }],
});

describe('pendingCount', () => {
  it('compte les éléments « pending » de tous les types, rien d\'autre', () => {
    expect(Ux.pendingCount(sample())).toBe(2 + 2 + 2 + 1 + 2);
  });
  it('vide, null, files absentes ou en objet: pas d\'erreur', () => {
    expect(Ux.pendingCount({})).toBe(0);
    expect(Ux.pendingCount(null)).toBe(0);
    expect(Ux.pendingCount({ requests: { 0: { status: 'pending' } }, proposals: 'x' })).toBe(0);
  });
  it('une proposition sans type est une récompense', () => {
    expect(Ux.pendingCount({ proposals: [{ status: 'pending' }] })).toBe(1);
  });
});

describe('inboxGroups', () => {
  const ids = g => g.items.map(x => x.i);
  it('groupes dans l\'ordre, index d\'origine, plus ancien d\'abord', () => {
    const g = Ux.inboxGroups(sample());
    expect(g.map(x => x.type)).toEqual(['tasks', 'grades', 'purchases', 'questProposals', 'rewardProposals']);
    expect(ids(g[0])).toEqual([2, 0]);              // 10 puis 30
    expect(ids(g[1])).toEqual([2, 0]);              // 20 puis 50
    expect(ids(g[2])).toEqual([1, 0]);              // req_100 puis req_200
    expect(ids(g[3])).toEqual([0]);
    expect(ids(g[4])).toEqual([1, 3]);              // sans date: ordre d'arrivée
    expect(g[1].items[0].item.id).toBe('g1');
  });
  it('filtre par enfant (nom), vide = tous', () => {
    const g = Ux.inboxGroups(sample(), 'Emma');
    expect(g.map(x => x.items.length)).toEqual([1, 1, 1, 1, 1]);
    expect(Ux.inboxGroups(sample(), '').reduce((n, x) => n + x.items.length, 0)).toBe(9);
  });
});
