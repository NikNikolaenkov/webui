/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// /admin and /account share one origin, so one sessionStorage per tab: each must see only its own sign-in (issue #9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith('@/') ? new URL(`../../src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier,
      context,
    ),
});

const tab = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => tab.get(key) ?? null,
    setItem: (key: string, value: string) => void tab.set(key, value),
    removeItem: (key: string) => void tab.delete(key),
  },
});

let load = 0;
/** Loads the page of a portal in the tab: fresh modules, same sessionStorage. */
async function open(portal: string) {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { querySelector: () => ({ getAttribute: () => `${portal}/` }) },
  });
  const hooks = registerHooks({
    resolve: (specifier, context, next) => {
      const found = next(specifier, context);
      return /\/src\/(stores\/authStore|lib\/basePath)\.ts$/.test(found.url)
        ? { ...found, url: `${found.url}?load=${load}` }
        : found;
    },
  });
  load += 1;
  try {
    const { useAuthStore } = await import(new URL('../../src/stores/authStore.ts', import.meta.url).href);
    return useAuthStore;
  } finally {
    hooks.deregister();
  }
}

const clientOf = (portal: string) => `https://mail.example${portal}/oauth-client.json`;

function signIn(store: Awaited<ReturnType<typeof open>>, portal: string) {
  store
    .getState()
    .setTokens(`token${portal}`, 'refresh', 3600, 'https://mail.example/auth/token', null, clientOf(portal));
}

for (const [first, second] of [
  ['/account', '/admin'],
  ['/admin', '/account'],
]) {
  test(`a sign-in at ${first} is not used by ${second} in the same tab`, async () => {
    tab.clear();
    signIn(await open(first), first);

    const other = await open(second);
    assert.equal(other.getState().accessToken, null);
    assert.equal(other.getState().isAuthenticated(), false);

    signIn(other, second);
    assert.equal((await open(first)).getState().clientId, clientOf(first));
    assert.equal((await open(second)).getState().clientId, clientOf(second));
  });
}

test('signing out of one portal keeps the other signed in; a reload keeps the sign-in', async () => {
  tab.clear();
  signIn(await open('/account'), '/account');
  const admin = await open('/admin');
  signIn(admin, '/admin');
  admin.getState().logout();
  assert.equal((await open('/admin')).getState().isAuthenticated(), false);
  assert.equal((await open('/account')).getState().accessToken, 'token/account');
});
