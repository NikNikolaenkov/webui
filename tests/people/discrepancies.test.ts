/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addNotice,
  applyNotices,
  bulkItems,
  bulkSnapshot,
  decisions,
  describeDiscrepancy,
  openCount,
  type Discrepancy,
  type Translate,
} from '../../src/features/people/discrepancies.ts';

const t: Translate = (_key, text, opts = {}) => text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(opts[k]));

const item = (kind: string, payload: Record<string, unknown>, over: Partial<Discrepancy> = {}): Discrepancy => ({
  id: 7,
  kind,
  subject: 'pf:101',
  payload,
  state: 'open',
  createdAt: '2026-12-01T09:00:00.000Z',
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  remindedAt: null,
  effects: { apply: 'ДІЯ', reject: 'ВІДМОВА' },
  ...over,
});
const HASH = 'a'.repeat(64);
const list = [
  { pfId: 108, address: 'a@x.ua' },
  { pfId: 109, address: 'b@x.ua' },
];

const KINDS: Record<string, Record<string, unknown>> = {
  terminate: { pfId: 102, fullName: 'Хтось Інший', cardId: 'c-1', terminationOn: '2026-12-10' },
  rehire: { pfId: 103, fullName: 'Хтось Інший', cardId: 'c-1', terminationOn: '2026-10-01', hiredOn: '2026-12-01' },
  name_match: { pfId: 104, fullName: 'Хтось Інший', cardIds: ['c-1', 'c-2'] },
  missing_domain: { pfId: 105, fullName: 'Хтось Інший', cardId: 'c-1', domain: 'filia.example', divisionId: 3 },
  address_same_person: { pfId: 106, fullName: 'Хтось Інший', address: 'a@x.ua', cardIds: ['c-2'] },
  internal_email_without_account: { pfId: 107, fullName: 'Хтось Інший', address: 'a@x.ua' },
  department_gone: { deptId: 12, name: 'Старий відділ', unitId: 'u-1', people: 3, units: 1 },
  bulk_create: { count: 2, items: list },
  create_failed: { pfId: 113, reason: 'ім’я не транслітерується' },
  writeback_conflict: { pfId: 101, fullName: 'Хтось Інший', cardId: 'c-1', address: 'a@x.ua', fieldValue: 'z@x.ua' },
  writeback_failed: { pfId: 115, fullName: 'Хтось Інший', cardId: 'c-1', address: 'a@x.ua', reason: 'HTTP 422' },
};

test('every kind has its own title and explanation, and the decisive values are shown', () => {
  const titles = new Set<string>();
  const shown = (kind: string) => {
    const d = describeDiscrepancy(item(kind, KINDS[kind]!), t);
    return JSON.stringify(d);
  };
  for (const kind of Object.keys(KINDS)) {
    const d = describeDiscrepancy(item(kind, KINDS[kind]!), t);
    assert.ok(d.title && d.what, kind);
    assert.notEqual(d.title, kind);
    titles.add(d.title);
  }
  assert.equal(titles.size, Object.keys(KINDS).length);
  assert.match(shown('terminate'), /10\.12\.2026/);
  assert.match(shown('rehire'), /01\.10\.2026/);
  assert.match(shown('missing_domain'), /filia\.example/);
  assert.match(shown('department_gone'), /Старий відділ/);
  assert.match(shown('create_failed'), /транслітерується/);
  assert.match(shown('writeback_conflict'), /a@x\.ua.*z@x\.ua/);
  assert.match(shown('writeback_failed'), /HTTP 422/);
  assert.match(shown('bulk_create'), /2/);
});

test('cards of an item become links; without a full name the PeopleForce id is shown', () => {
  const cards = (kind: string) =>
    describeDiscrepancy(item(kind, KINDS[kind]!), t).facts.flatMap((f) => ('cards' in f ? f.cards : []));
  assert.deepEqual(cards('terminate'), ['c-1']);
  assert.deepEqual(cards('name_match'), ['c-1', 'c-2']);
  assert.equal(describeDiscrepancy(item('terminate', KINDS.terminate!), t).who, 'Хтось Інший');
  assert.equal(describeDiscrepancy(item('create_failed', { pfId: 113 }), t).who, 'PeopleForce No. 113');
  assert.equal(describeDiscrepancy(item('create_failed', {}), t).who, 'pf:101', 'neither: the subject');
});

test('internal_email_without_account: the two cases read differently', () => {
  const none = describeDiscrepancy(item('internal_email_without_account', { address: 'a@x.ua' }), t);
  const other = describeDiscrepancy(
    item('internal_email_without_account', { address: 'a@x.ua', accountAddress: 'own@x.ua' }),
    t,
  );
  assert.notEqual(none.what, other.what);
  assert.match(JSON.stringify(other.facts), /own@x\.ua/);
});

test('unknown kinds and malformed payloads still render', () => {
  const d = describeDiscrepancy(item('brand_new', { pfId: 5, note: '<b>x</b>', deep: { a: 1 }, list: [1] }), t);
  assert.match(d.title, /brand_new/);
  assert.match(JSON.stringify(d.facts), /<b>x<\/b>/);
  assert.match(JSON.stringify(d.facts), /deep/);
  for (const kind of Object.keys(KINDS)) {
    for (const payload of [
      {},
      null,
      { cardIds: 'x', items: 'y', pfId: 'z', terminationOn: 5, people: {}, cardId: 3 },
    ]) {
      assert.doesNotThrow(() => describeDiscrepancy(item(kind, payload as never), t), kind);
    }
  }
  assert.doesNotThrow(() => describeDiscrepancy(item('terminate', { terminationOn: 'не дата' }), t));
});

test('what may be pressed: bulk_create never applies; admin only creates and rejects it', () => {
  const bulk = item('bulk_create', KINDS.bulk_create!, { listHash: HASH });
  assert.deepEqual(decisions(bulk, 'admin'), { apply: false, reject: true, bulk: true });
  for (const role of ['hr', 'support'] as const) {
    assert.deepEqual(decisions(bulk, role), { apply: false, reject: false, bulk: false }, role);
  }
  for (const role of ['hr', 'support', 'admin'] as const) {
    assert.deepEqual(decisions(item('terminate', {}), role), { apply: true, reject: true, bulk: false }, role);
    assert.deepEqual(decisions(item('brand_new', {}), role), { apply: true, reject: true, bulk: false }, role);
  }
  assert.deepEqual(decisions(item('terminate', {}), null), { apply: false, reject: false, bulk: false });
  for (const state of ['applied', 'rejected', 'superseded'] as const) {
    assert.deepEqual(decisions(item('terminate', {}, { state }), 'admin'), {
      apply: false,
      reject: false,
      bulk: false,
    });
    assert.equal(decisions({ ...bulk, state }, 'admin').bulk, false);
  }
});

test('without the helper’s text of what a button does, the button is not offered', () => {
  assert.deepEqual(decisions(item('brand_new', {}, { effects: undefined }), 'admin'), {
    apply: false,
    reject: false,
    bulk: false,
  });
  assert.equal(decisions(item('terminate', {}, { effects: { apply: ' ', reject: 'x' } }), 'admin').apply, false);
});

test('the bulk list is read exactly as the helper hashes it; the snapshot does not follow later data', () => {
  assert.deepEqual(
    bulkItems({ items: [...list, null, { pfId: 0, address: 'q@x' }, { pfId: 1.5, address: 'q' }, { pfId: 3 }, 'x'] }),
    list,
  );
  assert.deepEqual(bulkItems({}), []);
  const d = item('bulk_create', { items: [...list] }, { listHash: HASH });
  const snap = bulkSnapshot(d)!;
  d.listHash = 'b'.repeat(64);
  (d.payload.items as unknown[]).push({ pfId: 110, address: 'c@x.ua' });
  assert.deepEqual(snap, { itemId: 7, listHash: HASH, items: list });
  assert.equal(bulkSnapshot(item('bulk_create', { items: list })), null, 'no hash');
  assert.equal(bulkSnapshot(item('bulk_create', { items: [] }, { listHash: HASH })), null, 'empty list');
  assert.equal(bulkSnapshot(item('terminate', {}, { listHash: HASH })), null);
});

test('warnings after «apply»: the item’s, the action’s, and a write-back that has nothing to retry', () => {
  const d = item('terminate', {});
  assert.deepEqual(applyNotices({ discrepancy: d, warnings: ['a'], result: { warnings: ['b', 'a'] } }, t), ['a', 'b']);
  assert.deepEqual(applyNotices({ discrepancy: d, result: { password: 'secret' } }, t), []);
  assert.deepEqual(applyNotices({ discrepancy: d }, t), []);
  const wb = item('writeback_failed', {});
  assert.equal(applyNotices({ discrepancy: wb, result: { retry: false } }, t).length, 1);
  assert.equal(applyNotices({ discrepancy: wb, result: { retry: true } }, t).length, 0);
  assert.doesNotMatch(
    JSON.stringify(applyNotices({ discrepancy: d, result: { password: 'secret', warnings: ['w'] } }, t)),
    /secret/,
  );
});

test('menu count: whichever of the status and the open list was read last', () => {
  assert.equal(openCount({ count: 5, at: 10 }, { count: 3, at: 20 }), 3);
  assert.equal(openCount({ count: 5, at: 30 }, { count: 3, at: 20 }), 5);
  assert.equal(openCount({ count: 5, at: 30 }, null), 5);
  assert.equal(openCount(null, { count: 3, at: 20 }), 3);
  assert.equal(openCount(null, null), null);
});

test('warnings pile up with whose they are, until dismissed', () => {
  const one = addNotice([], item('terminate', KINDS.terminate!), ['w1'], t);
  const two = addNotice(one, item('create_failed', { pfId: 113 }, { id: 8 }), ['w2', 'w3'], t);
  assert.equal(two.length, 2);
  assert.match(two[0]!.who, /Хтось Інший/);
  assert.match(two[1]!.who, /113/);
  assert.deepEqual(two[1]!.texts, ['w2', 'w3']);
  assert.equal(addNotice(two, item('terminate', {}), [], t), two, 'no warnings: nothing changes');
});
