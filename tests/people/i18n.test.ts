/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Every literal t('people.…') key of the section has a Ukrainian text.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../../src');
const uk = JSON.parse(readFileSync(join(root, 'i18n/uk.json'), 'utf8'));
const dir = join(root, 'features/people');

test('every people.* key used in the section is in uk.json', () => {
  const missing: string[] = [];
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(join(dir, file), 'utf8');
    for (const [, key] of source.matchAll(/\b(?:t|tr)\(\s*'(people\.[\w.]+)'/g)) {
      const value = key!.split('.').reduce((o, k) => o?.[k], uk);
      if (typeof value !== 'string') missing.push(`${file}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});
