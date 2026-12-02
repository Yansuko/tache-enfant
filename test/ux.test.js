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

describe('pendingCount (provisoire)', () => {
  it('compte les éléments en attente de toutes les files', () => {
    const s = {
      taskRequests: [{ status: 'pending' }, { status: 'approved' }],
      gradeRequests: [{ status: 'pending' }, null],
      requests: [{ status: 'pending' }, { status: 'refused' }],
      proposals: [{ status: 'pending', type: 'quest' }, { status: 'pending', type: 'reward' }, { status: 'accepted' }],
    };
    expect(Ux.pendingCount(s)).toBe(5);
    expect(Ux.pendingCount({})).toBe(0);
    expect(Ux.pendingCount(null)).toBe(0);
  });
});
