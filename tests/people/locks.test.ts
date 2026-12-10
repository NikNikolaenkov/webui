/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HR_LOCKED, isLinked, unlockedHr, unlockedWork, WORK_LOCKED } from '../../src/features/people/locks.ts';
import { formToPatch, personToForm, type Person } from '../../src/features/people/model.ts';

const person = (peopleforceId: number | null): Person => ({
  cardId: 'c',
  fullName: ' Менеджер  Перший ',
  title: 'Менеджер',
  emails: [{ address: 'a@x.ua', label: ' робоча ' }],
  phones: [{ number: ' 123 ' }],
  online: [{ service: 'Telegram', user: 'me' }],
  unitId: 'u',
  managerCardId: 'm',
  systems: { creatio: 'me' },
  status: 'active',
  statusDates: {},
  accountId: 'a',
  accountEmail: 'a@x.ua',
  managed: true,
  passwordIssued: true,
  peopleforceId,
  custom: {},
});

test('the locked fields are exactly PEOPLEFORCE_OWNED of the helper', () => {
  assert.deepEqual([...WORK_LOCKED].sort(), ['emails', 'fullName', 'managerCardId', 'phones', 'title', 'unitId']);
  assert.deepEqual([...HR_LOCKED].sort(), ['birthday', 'personalEmails', 'personalPhones']);
});

test('linked = a PeopleForce id; an older helper without the property locks nothing', () => {
  assert.equal(isLinked({ peopleforceId: 101 }), true);
  assert.equal(isLinked({ peopleforceId: null }), false);
  assert.equal(isLinked({}), false);
  assert.equal(isLinked(undefined), false);
});

test('a linked card’s save carries no PeopleForce field at all; own fields and custom values stay', () => {
  const p = person(101);
  const patch = { ...formToPatch(personToForm(p)), custom: { f1: 'L' } };
  assert.deepEqual(unlockedWork(p, patch), {
    online: [{ service: 'Telegram', user: 'me' }],
    systems: { creatio: 'me' },
    custom: { f1: 'L' },
  });
  const free = person(null);
  assert.deepEqual(unlockedWork(free, patch), patch);
});

test('a linked person’s HR save carries notes and custom values only', () => {
  const hr = { birthday: '1990-01-01', personalEmails: ['p@x'], personalPhones: [], notes: 'n', custom: { h: 1 } };
  assert.deepEqual(unlockedHr(true, hr), { notes: 'n', custom: { h: 1 } });
  assert.deepEqual(unlockedHr(false, hr), hr);
});
