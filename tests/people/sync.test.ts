/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bulkFailure,
  bulkState,
  bulkVisible,
  divisionRows,
  domainChoices,
  domainSource,
  editDraft,
  mergeDomains,
  passState,
  settingsPatch,
  statusPollMs,
  STATUS_POLL_MS,
  type SyncSettings,
  type SyncStatus,
} from '../../src/features/people/sync.ts';

const settings: SyncSettings = {
  defaultDomain: 'x.ua',
  divisionDomains: { '1': 'one.ua', '9': 'gone.ua' },
  addressFieldInternalName: 'corp',
};
const draft = (over: object = {}) => ({ domainEdits: {} as Record<string, string | null>, ...over });

test('division map: edits over the whole stored map; entries of divisions no longer listed stay', () => {
  assert.deepEqual(mergeDomains(settings.divisionDomains, { '2': 'two.ua' }), {
    '1': 'one.ua',
    '2': 'two.ua',
    '9': 'gone.ua',
  });
  assert.deepEqual(mergeDomains(settings.divisionDomains, { '1': null }), { '9': 'gone.ua' });
  assert.deepEqual(mergeDomains(settings.divisionDomains, { '2': '  ', '1': ' New.UA ' }), {
    '1': 'new.ua',
    '9': 'gone.ua',
  });
  assert.deepEqual(settings.divisionDomains, { '1': 'one.ua', '9': 'gone.ua' }, 'not mutated');
});

test('rows: every listed division plus every rule; a failed list still shows the rules', () => {
  const rows = divisionRows(
    [
      { id: 1, name: 'Продажі' },
      { id: 2, name: 'Сервіс' },
    ],
    settings.divisionDomains,
  );
  assert.deepEqual(rows, [
    { id: '1', name: 'Продажі', gone: false },
    { id: '2', name: 'Сервіс', gone: false },
    { id: '9', name: null, gone: true },
  ]);
  assert.deepEqual(divisionRows(undefined, settings.divisionDomains), [
    { id: '1', name: null, gone: false },
    { id: '9', name: null, gone: false },
  ]);
});

test('the PATCH: only what changed, and the map always complete — also when divisions failed to load', () => {
  assert.equal(settingsPatch(settings, draft()), null);
  assert.deepEqual(settingsPatch(settings, draft({ domainEdits: { '1': 'one.ua' } })), null, 'same value');
  assert.deepEqual(settingsPatch(settings, draft({ domainEdits: { '1': 'new.ua' } })), {
    divisionDomains: { '1': 'new.ua', '9': 'gone.ua' },
  });
  assert.deepEqual(settingsPatch(settings, draft({ defaultDomain: ' Y.ua ' })), { defaultDomain: 'y.ua' });
  assert.deepEqual(settingsPatch(settings, draft({ addressField: '  ' })), { addressFieldInternalName: null });
  assert.deepEqual(settingsPatch(settings, draft({ addressField: ' other ' })), { addressFieldInternalName: 'other' });
});

test('domain choices: the known domains plus a value that is not among them, marked', () => {
  assert.deepEqual(domainChoices(['b.ua', 'a.ua'], 'a.ua'), [
    { value: 'a.ua', missing: false },
    { value: 'b.ua', missing: false },
  ]);
  assert.deepEqual(domainChoices(['a.ua'], 'zz.example'), [
    { value: 'a.ua', missing: false },
    { value: 'zz.example', missing: true },
  ]);
  assert.deepEqual(domainChoices(['a.ua'], null), [{ value: 'a.ua', missing: false }]);
});

const pass = (ok: boolean | null) => ({
  startedAt: '2026-12-10T01:10:00Z',
  finishedAt: ok === null ? null : '2026-12-10T01:20:00Z',
  mode: 'on',
  ok,
  counts: null,
  error: ok === false ? 'boom' : null,
});

test('last pass: ok null means running, never a failure', () => {
  assert.equal(passState(null), 'never');
  assert.equal(passState(pass(null)), 'running');
  assert.equal(passState(pass(true)), 'ok');
  assert.equal(passState(pass(false)), 'failed');
});

const status = (over: Partial<SyncStatus>): SyncStatus => ({
  mode: 'on',
  configured: true,
  running: false,
  lastPass: null,
  pendingEvents: 0,
  openDiscrepancies: 0,
  createdToday: 0,
  maxAutoAccounts: 20,
  writebackAvailable: null,
  webhookRefused: 0,
  webhookRefusedAt: null,
  bulkRequest: null,
  bulkFinishedAt: null,
  bulkResult: null,
  bulkError: null,
  ...over,
});
const result = { created: 2, linked: 0, planned: 0, notFound: 0, failed: 1, other: 0 };

test('«create all»: queued hides an earlier result; then the result or the error', () => {
  assert.equal(bulkState(status({})), null);
  const req = { itemId: 1, count: 3, requestedAt: '2026-12-10T09:00:00Z' };
  assert.deepEqual(bulkState(status({ bulkRequest: req, bulkResult: result, bulkFinishedAt: 'x' })), {
    kind: 'queued',
    count: 3,
    at: '2026-12-10T09:00:00Z',
    error: null,
  });
  assert.equal(bulkState(status({ bulkRequest: req, bulkError: 'PF down' }))?.error, 'PF down');
  assert.deepEqual(bulkState(status({ bulkFinishedAt: 'x', bulkResult: result, bulkError: 'w' })), {
    kind: 'done',
    at: 'x',
    result,
    error: 'w',
  });
  assert.deepEqual(bulkState(status({ bulkFinishedAt: 'x', bulkError: 'changed' })), {
    kind: 'failed',
    at: 'x',
    error: 'changed',
  });
});

test('status polling: never under 30 s; stops when the helper refuses (older helper, no role)', () => {
  assert.ok(STATUS_POLL_MS >= 30_000);
  assert.equal(statusPollMs(null), STATUS_POLL_MS);
  assert.equal(statusPollMs({ status: 502 }), STATUS_POLL_MS);
  assert.equal(statusPollMs({ status: 0 }), STATUS_POLL_MS);
  assert.equal(statusPollMs({ status: 404 }), false);
  assert.equal(statusPollMs({ status: 403 }), false);
});

test('only edited fields are changes: another admin’s newer values are not reverted', () => {
  // Opened on `settings`, edited one rule; meanwhile someone changed everything else.
  const d = editDraft(draft(), settings, { domainEdits: { '1': 'new.ua' } });
  const newer: SyncSettings = {
    defaultDomain: 'other.ua',
    divisionDomains: { '1': 'one.ua', '5': 'five.ua' },
    addressFieldInternalName: 'other_field',
  };
  assert.deepEqual(settingsPatch(newer, d), { divisionDomains: { '1': 'new.ua', '5': 'five.ua' } });
  assert.deepEqual(settingsPatch(newer, editDraft(draft(), settings, { addressField: 'mine' })), {
    addressFieldInternalName: 'mine',
  });
});

test('an edit put back to the stored value is no edit any more', () => {
  let d = editDraft(draft(), settings, { defaultDomain: 'y.ua', domainEdits: { '1': null }, addressField: '' });
  assert.deepEqual(d, { defaultDomain: 'y.ua', domainEdits: { '1': null }, addressField: '' });
  d = editDraft(d, settings, {
    defaultDomain: 'x.ua',
    domainEdits: { '1': 'one.ua', '7': null },
    addressField: 'corp',
  });
  assert.deepEqual(d, { domainEdits: {} });
  assert.deepEqual(editDraft(draft(), { ...settings, addressFieldInternalName: null }, { addressField: '' }), {
    domainEdits: {},
  });
});

test('where a domain is chosen from: loading is not «refused»', () => {
  assert.equal(domainSource(true, undefined, null), 'loading');
  assert.equal(domainSource(true, ['a.ua'], null), 'list');
  assert.equal(domainSource(true, ['a.ua'], new Error('refetch')), 'list');
  assert.equal(domainSource(true, undefined, new Error('x')), 'text');
  assert.equal(domainSource(false, undefined, null), 'text');
});

test('«create all» refused: what is known about the request', () => {
  assert.equal(bulkFailure({ status: 409 }), 'refused');
  assert.equal(bulkFailure({ status: 400 }), 'refused');
  assert.equal(bulkFailure({ status: 503 }), 'refused');
  assert.equal(bulkFailure({ status: 404 }), 'gone');
  assert.equal(bulkFailure({ status: 0 }), 'unknown');
  assert.equal(bulkFailure({ status: 502 }), 'unknown');
  assert.equal(bulkFailure(new Error('x')), 'unknown');
});

test('the outcome of «create all» stays visible: queued, or finished in the last day and not dismissed', () => {
  const at = '2026-12-10T09:00:00.000Z';
  const now = Date.parse(at);
  const done = status({ bulkFinishedAt: at, bulkResult: result });
  const hour = 3_600_000;
  assert.equal(bulkVisible(status({}), null, now), false);
  assert.equal(bulkVisible(done, null, now + hour), true);
  assert.equal(bulkVisible(done, null, now - 60_000), true, 'server clock ahead');
  assert.equal(bulkVisible(done, at, now + hour), false, 'dismissed');
  assert.equal(bulkVisible(done, '2026-12-09T09:00:00.000Z', now + hour), true, 'an earlier one was dismissed');
  assert.equal(bulkVisible(done, null, now + 25 * hour), false);
  assert.equal(bulkVisible(status({ bulkFinishedAt: at, bulkError: 'x' }), null, now), true);
  const req = { itemId: 1, count: 3, requestedAt: at };
  assert.equal(bulkVisible(status({ bulkRequest: req, bulkFinishedAt: at }), at, now + 25 * hour), true);
});
