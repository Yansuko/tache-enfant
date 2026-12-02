import { describe, it, expect } from 'vitest';
import { api, newParent } from './helpers.js';
import { dedupPendingTasks } from '../src/core.mjs';

const req = (id, taskIndex, status = 'pending', submittedAt = 1, over = {}) =>
  ({ id, child: 'Emma', taskIndex, taskName: `Q${taskIndex}`, xp: 10, gold: 5, status, submittedAt, ...over });

describe('demandes de validation de quête: au plus une en attente par (enfant, quête)', () => {
  it('garde la plus ancienne en attente, jamais ne retire une demande approuvée/refusée/annulée', () => {
    const list = [req('b', 0, 'pending', 20), req('a', 0, 'pending', 10), req('ok', 0, 'approved', 5), req('no', 0, 'rejected', 6),
      req('c', 0, 'cancelled', 7), req('x', 1, 'pending', 30), req('l', 0, 'pending', 15, { child: 'Lucas' })];
    expect(dedupPendingTasks(list).map(r => r.id)).toEqual(['a', 'ok', 'no', 'c', 'x', 'l']);
  });

  it('saveFamily: une seconde demande en attente pour la même quête (appareil périmé) est écartée', async () => {
    const p = await newParent('dupreq');
    const fam = { ...p.family, children: [{ id: 'k1', name: 'Emma', xp: 0, gold: 0, pin: '1234', tasks: [{ id: 't0', name: 'Q0', xp: 10, gold: 5, done: true }] }] };
    const s1 = await p.save({ ...fam, taskRequests: [req('first', 0, 'pending', 10)] });
    // copie périmée qui ne connaît pas la première demande, puis copie qui contient les deux
    await p.save({ ...s1, taskRequests: [req('second', 0, 'pending', 20)] });
    const s3 = await p.save({ ...s1, taskRequests: [req('first', 0, 'pending', 10), req('third', 0, 'pending', 30)] });
    expect(s3.taskRequests.filter(r => r.status === 'pending').map(r => r.id)).toEqual(['first']);
    expect((await p.me())[0].taskRequests.map(r => r.id)).toEqual(['first']);
  });

  it('une quête validée puis recochée peut avoir une nouvelle demande', async () => {
    const p = await newParent('dupreq');
    const s = await p.save({ ...p.family, taskRequests: [req('old', 0, 'approved', 10), req('new', 0, 'pending', 20)] });
    expect(s.taskRequests.map(r => r.id)).toEqual(['old', 'new']);
  });
});
