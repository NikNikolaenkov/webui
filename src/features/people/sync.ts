/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// The PeopleForce sync as the settings page and the menu see it: status, settings, the division → domain rules.
// Pure module, tested with node --test.

export interface PassCounts {
  departments: { created: number; updated: number; removed: number };
  employees: number;
  notFound: number;
  cardsCreated: number;
  created: number;
  linked: number;
  planned: number;
  skipped: number;
  failed: number;
  /** Administrators only. */
  discrepancies?: number;
  writeback: { written: number; same: number; conflict: number; failed: number; deferred: number };
}

export interface LastPass {
  startedAt: string;
  finishedAt: string | null;
  mode: string | null;
  /** null: the pass has not finished. */
  ok: boolean | null;
  counts: Partial<PassCounts> | null;
  error: string | null;
}

export interface BulkResult {
  created: number;
  linked: number;
  planned: number;
  notFound: number;
  failed: number;
  other: number;
}

/** GET /peopleforce/status */
export interface SyncStatus {
  mode: 'off' | 'observe' | 'on';
  configured: boolean;
  running: boolean;
  lastPass: LastPass | null;
  pendingEvents: number;
  openDiscrepancies: number;
  createdToday: number;
  maxAutoAccounts: number;
  writebackAvailable: boolean | null;
  webhookRefused: number;
  webhookRefusedAt: string | null;
  bulkRequest: { itemId: number; count: number; requestedAt: string | null } | null;
  bulkFinishedAt: string | null;
  bulkResult: BulkResult | null;
  bulkError: string | null;
}

/** GET /peopleforce/settings */
export interface SyncSettings {
  defaultDomain: string;
  divisionDomains: Record<string, string>;
  addressFieldInternalName: string | null;
}

export interface Division {
  id: number;
  name: string;
}

// ---------- status ----------

/** Each status call is expensive on the server: one shared query, polled at this pace and only while visible. */
export const STATUS_POLL_MS = 60_000;

/** The polling pace after an answer; a refusal (4xx: an older helper, no role) will not change by asking again. */
export function statusPollMs(error: unknown): number | false {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 ? false : STATUS_POLL_MS;
}

export type PassState = 'never' | 'running' | 'ok' | 'failed';

export function passState(last: LastPass | null): PassState {
  if (!last) return 'never';
  if (last.ok === null) return 'running';
  return last.ok ? 'ok' : 'failed';
}

export type BulkState =
  | { kind: 'queued'; count: number; at: string | null; error: string | null }
  | { kind: 'done'; at: string; result: BulkResult; error: string | null }
  | { kind: 'failed'; at: string; error: string | null };

/** «Створити всі»: waiting for (or with) the worker, or how the last run ended. A new request hides the old result. */
export function bulkState(s: SyncStatus): BulkState | null {
  if (s.bulkRequest) {
    return { kind: 'queued', count: s.bulkRequest.count, at: s.bulkRequest.requestedAt, error: s.bulkError };
  }
  if (!s.bulkFinishedAt) return null;
  return s.bulkResult
    ? { kind: 'done', at: s.bulkFinishedAt, result: s.bulkResult, error: s.bulkError }
    : { kind: 'failed', at: s.bulkFinishedAt, error: s.bulkError };
}

const DAY_MS = 24 * 60 * 60_000;

/** Whether «Розбіжності» shows bulkState: a request in work, or a run of the last day whose outcome is not dismissed. */
export function bulkVisible(s: SyncStatus, dismissed: string | null, now: number): boolean {
  if (s.bulkRequest) return true;
  if (!s.bulkFinishedAt || s.bulkFinishedAt === dismissed) return false;
  return now - Date.parse(s.bulkFinishedAt) < DAY_MS;
}

/**
 * Why «Створити всі» was not accepted: `refused` — by the helper, nothing is created; `gone` — it has no such open
 * list any more, nothing is created; `unknown` — no clear answer, the request may have been queued.
 */
export function bulkFailure(error: unknown): 'refused' | 'gone' | 'unknown' {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 404) return 'gone';
  return typeof status === 'number' && ((status >= 400 && status < 500) || status === 503) ? 'refused' : 'unknown';
}

// ---------- settings ----------

const domain = (s: string) => s.trim().toLowerCase();

/** Edits (division id → domain; null or empty removes the rule) over the WHOLE stored map. */
export function mergeDomains(
  stored: Record<string, string>,
  edits: Record<string, string | null>,
): Record<string, string> {
  const out = { ...stored };
  for (const [id, value] of Object.entries(edits)) {
    if (value === null || !domain(value)) delete out[id];
    else out[id] = domain(value);
  }
  return out;
}

export interface DivisionRow {
  id: string;
  name: string | null;
  /** The divisions are known and this one is not among them. */
  gone: boolean;
}

/** PeopleForce's divisions (undefined: not loaded), then the rules of divisions that are not listed. */
export function divisionRows(divisions: readonly Division[] | undefined, rules: Record<string, string>): DivisionRow[] {
  const listed = (divisions ?? []).map((d) => ({ id: String(d.id), name: d.name, gone: false }));
  const ids = new Set(listed.map((r) => r.id));
  const rest = Object.keys(rules)
    .filter((id) => !ids.has(id))
    .map((id) => ({ id, name: null, gone: divisions !== undefined }));
  return [...listed, ...rest];
}

/** Only what the administrator has edited: the rest follows the stored settings, also when those change meanwhile. */
export interface SettingsDraft {
  defaultDomain?: string;
  domainEdits: Record<string, string | null>;
  addressField?: string;
}

/** The draft with one more edit; a value put back to the stored one is no edit any more. */
export function editDraft(draft: SettingsDraft, stored: SyncSettings, change: Partial<SettingsDraft>): SettingsDraft {
  const next: SettingsDraft = { ...draft, ...change, domainEdits: { ...draft.domainEdits } };
  for (const [id, value] of Object.entries({ ...draft.domainEdits, ...change.domainEdits })) {
    if ((domain(value ?? '') || null) === (stored.divisionDomains[id] ?? null)) delete next.domainEdits[id];
    else next.domainEdits[id] = value;
  }
  if (next.defaultDomain !== undefined && domain(next.defaultDomain) === stored.defaultDomain)
    delete next.defaultDomain;
  if (next.addressField !== undefined && next.addressField.trim() === (stored.addressFieldInternalName ?? '')) {
    delete next.addressField;
  }
  return next;
}

const sameMap = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

/**
 * PATCH /peopleforce/settings: only what changed (the helper checks every domain it is sent). The helper REPLACES
 * divisionDomains, so it is always the complete map. null: nothing changed.
 */
export function settingsPatch(stored: SyncSettings, draft: SettingsDraft): Partial<SyncSettings> | null {
  const patch: Partial<SyncSettings> = {};
  if (draft.defaultDomain !== undefined && domain(draft.defaultDomain) !== stored.defaultDomain) {
    patch.defaultDomain = domain(draft.defaultDomain);
  }
  const domains = mergeDomains(stored.divisionDomains, draft.domainEdits);
  if (!sameMap(domains, stored.divisionDomains)) patch.divisionDomains = domains;
  if (draft.addressField !== undefined) {
    const field = draft.addressField.trim() || null;
    if (field !== stored.addressFieldInternalName) patch.addressFieldInternalName = field;
  }
  return Object.keys(patch).length ? patch : null;
}

/** Domains are chosen from the server's list; typed only when this admin cannot have it (no permission, an error). */
export function domainSource(
  allowed: boolean,
  list: readonly string[] | undefined,
  error: unknown,
): 'loading' | 'list' | 'text' {
  if (list) return 'list';
  return allowed && !error ? 'loading' : 'text';
}

/** The domains to choose from, with the current value even if the server does not have it. */
export function domainChoices(known: readonly string[], value: string | null): { value: string; missing: boolean }[] {
  const out = [...known].sort().map((d) => ({ value: d, missing: false }));
  return value && !known.includes(value) ? [...out, { value, missing: true }] : out;
}
