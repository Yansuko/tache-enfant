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

describe('enfant supprimé', () => {
  const withKids = names => ({ ...sample(), children: names.map(name => ({ name })) });
  it('pendingCount et inboxGroups ignorent les éléments d\'un enfant qui n\'existe plus', () => {
    expect(Ux.pendingCount(withKids(['Emma', 'Lucas']))).toBe(9);
    expect(Ux.pendingCount(withKids(['Emma']))).toBe(5);          // les 4 demandes de Lucas disparaissent
    const g = Ux.inboxGroups(withKids(['Emma']));
    expect(g.flatMap(x => x.items.map(y => y.item.child))).not.toContain('Lucas');
    expect(g[0].items.map(x => x.i)).toEqual([2]);                // index d'origine conservés
    expect(Ux.pendingCount(withKids([]))).toBe(0);
  });
  it('sans liste d\'enfants (état partiel): rien n\'est écarté', () => {
    expect(Ux.pendingCount(sample())).toBe(9);
  });
});

describe('groupByFrequency', () => {
  const T = (name, frequency, done = false) => ({ name, frequency, done });
  const tasks = [T('a', 'weekly'), T('b'), T('c', 'unique', true), T('d', 'monthly'), T('e', 'daily', true), T('f', 'unique'), T('g', 'bizarre'), null];
  it('4 sections dans l\'ordre, fréquence absente ou inconnue = quotidienne, index d\'origine', () => {
    const { groups } = Ux.groupByFrequency(tasks);
    expect(groups.map(g => g.freq)).toEqual(['daily', 'weekly', 'monthly', 'unique']);
    expect(groups.map(g => g.items.map(x => x.i))).toEqual([[1, 6], [0], [3], [5]]);
    expect(groups[0].items[0].task.name).toBe('b');
  });
  it('terminées à part (index d\'origine), compteurs fait/total par fréquence', () => {
    const { groups, done } = Ux.groupByFrequency(tasks);
    expect(done.map(x => x.i)).toEqual([2, 4]);
    expect(groups.map(g => [g.doneCount, g.total])).toEqual([[1, 3], [0, 1], [0, 1], [1, 2]]);
  });
  it('vide, null ou non-tableau: 4 sections vides', () => {
    for (const v of [[], null, undefined, {}]) {
      const r = Ux.groupByFrequency(v);
      expect(r.groups.every(g => g.items.length === 0 && g.total === 0)).toBe(true);
      expect(r.done).toEqual([]);
    }
  });
});

describe('filterQuests', () => {
  const tasks = [{ name: 'Ranger la Chambre' }, { name: 'Débarrasser' }, { name: 'Lire' }, null, { name: 'Élan' }];
  it('insensible à la casse et aux accents', () => {
    expect(Ux.filterQuests(tasks, 'chambre').map(x => x.name)).toEqual(['Ranger la Chambre']);
    expect(Ux.filterQuests(tasks, 'DEBARR').map(x => x.name)).toEqual(['Débarrasser']);
    expect(Ux.filterQuests(tasks, 'elan').map(x => x.name)).toEqual(['Élan']);
    expect(Ux.filterQuests(tasks, 'DÉBÂ').map(x => x.name)).toEqual(['Débarrasser']);
  });
  it('requête vide ou blanche: tout (sans null); garde les mêmes objets', () => {
    expect(Ux.filterQuests(tasks, '  ')).toHaveLength(4);
    expect(Ux.filterQuests(tasks, undefined)[0]).toBe(tasks[0]);
    expect(Ux.filterQuests(null, 'x')).toEqual([]);
  });
});

describe('parseObject (valeurs localStorage)', () => {
  it('ne garde qu\'un objet simple, sinon null (corrompu, autre type, tableau)', () => {
    expect(Ux.parseObject('{"a:daily":false}')).toEqual({ 'a:daily': false });
    for (const raw of ['true', '5', '"x"', 'null', '[1]', '{', '', null, undefined]) expect(Ux.parseObject(raw), String(raw)).toBe(null);
  });
});
