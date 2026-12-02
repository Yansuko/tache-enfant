// Helpers purs de l'interface (UX v2). Script classique: expose globalThis.Ux.
(function (g) {
  // ancien id d'onglet (session, lien ?tab=, raccourci du manifest) → onglet actuel du rôle; inconnu → onglet d'accueil
  const TABS = {
    parent: { inbox: 'inbox', taches: 'taches', sanctions: 'sanctions', stats: 'stats', reglages: 'reglages',
      grades: 'inbox', enfants: 'reglages', famille: 'reglages', quetes: 'taches', boutique: 'sanctions' },
    enfant: { accueil: 'accueil', notes: 'notes', recompenses: 'recompenses',
      quetes: 'accueil', taches: 'accueil', grades: 'notes', boutique: 'recompenses', sanctions: 'recompenses' },
  };
  const HOME = { parent: 'taches', enfant: 'accueil' };
  function migrateTab(id, role) {
    const r = role === 'parent' ? 'parent' : 'enfant';
    return typeof id === 'string' && Object.hasOwn(TABS[r], id) ? TABS[r][id] : HOME[r];
  }

  // ponytail: provisoire (tâche 2): tout élément « pending » des files de validation
  function pendingCount(s) {
    if (!s) return 0;
    return ['taskRequests', 'gradeRequests', 'requests', 'proposals']
      .reduce((n, k) => n + (Array.isArray(s[k]) ? s[k].filter(x => x && x.status === 'pending').length : 0), 0);
  }

  g.Ux = { migrateTab, pendingCount };
})(globalThis);
