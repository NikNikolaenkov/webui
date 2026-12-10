/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// «Розбіжності»: what the PeopleForce sync does not do by itself and leaves to a person. What happened is worded here
// per kind; what the two buttons REALLY do comes from the helper with each item (`effects`) and is shown as it is.
// Payload values come from PeopleForce: plain text only. Pure module, tested with node --test.

import type { PeopleRole } from './menu';
import { formatDate } from './styles.ts';

export type Translate = (key: string, text: string, opts?: Record<string, unknown>) => string;

export const DISCREPANCY_STATES = ['open', 'applied', 'rejected', 'superseded'] as const;
export type DiscrepancyState = (typeof DISCREPANCY_STATES)[number];

export interface Discrepancy {
  id: number;
  /** One of the helper's kinds; a newer helper may have kinds this page does not know. */
  kind: string;
  subject: string;
  payload: Record<string, unknown>;
  state: DiscrepancyState;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  remindedAt: string | null;
  /** bulk_create only: what «Створити всі» confirms. */
  listHash?: string;
  effects?: { apply?: string; reject?: string };
}

/** POST /discrepancies/:id/apply. `result.password` (rehire) is returned once. */
export interface ApplyResult {
  discrepancy: Discrepancy;
  result?: { password?: string; warnings?: string[]; retry?: boolean };
  warnings?: string[];
}

// ---------- the bulk_create list ----------

export interface BulkItem {
  pfId: number;
  address: string;
}

/** The list exactly as the helper reads it (and hashes it): malformed rows do not count. */
export function bulkItems(payload: Record<string, unknown> | null | undefined): BulkItem[] {
  const rows: unknown[] = Array.isArray(payload?.items) ? payload.items : [];
  return rows.flatMap((row) => {
    const { pfId, address } = (row ?? {}) as { pfId?: unknown; address?: unknown };
    return typeof pfId === 'number' && Number.isSafeInteger(pfId) && pfId > 0 && typeof address === 'string'
      ? [{ pfId, address }]
      : [];
  });
}

export interface BulkSnapshot {
  itemId: number;
  listHash: string;
  items: BulkItem[];
}

/** What the administrator is shown and confirms: a copy, so a refetch meanwhile cannot change what is sent. */
export function bulkSnapshot(d: Discrepancy): BulkSnapshot | null {
  if (d.kind !== 'bulk_create' || d.state !== 'open' || !d.listHash) return null;
  const items = bulkItems(d.payload);
  return items.length ? { itemId: d.id, listHash: d.listHash, items } : null;
}

// ---------- what may be pressed ----------

export interface Decisions {
  apply: boolean;
  reject: boolean;
  /** «Створити всі» instead of «Застосувати». */
  bulk: boolean;
}

/** The helper decides in the end; a button whose effect the helper does not describe is not offered. */
export function decisions(d: Discrepancy, role: PeopleRole | null): Decisions {
  if (!role || d.state !== 'open') return { apply: false, reject: false, bulk: false };
  const bulk = d.kind === 'bulk_create';
  const rejectable = Boolean(d.effects?.reject?.trim());
  if (bulk)
    return { apply: false, reject: role === 'admin' && rejectable, bulk: role === 'admin' && !!bulkSnapshot(d) };
  return { apply: Boolean(d.effects?.apply?.trim()), reject: rejectable, bulk: false };
}

// ---------- what happened ----------

export type Fact = { label: string; value: string } | { label: string; cards: string[] };

export interface Description {
  title: string;
  /** Who or what it is about: the full name, else the PeopleForce id. */
  who: string;
  what: string;
  facts: Fact[];
}

const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const date = (v: unknown): string => (typeof v === 'string' ? formatDate(v) : '');
const plain = (v: unknown): string => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));

export function describeDiscrepancy(d: Discrepancy, t: Translate): Description {
  const p: Record<string, unknown> = d.payload ?? {};
  const cards = [
    ...new Set([p.cardId, ...(Array.isArray(p.cardIds) ? p.cardIds : [])].filter((c) => typeof c === 'string' && c)),
  ] as string[];
  const pf = text(p.pfId);
  const who =
    text(p.fullName) ||
    (pf ? t('people.discrepancies.pfPerson', 'PeopleForce No. {{id}}', { id: pf }) : text(p.name) || d.subject);

  const value = (label: string, v: string): Fact[] => (v ? [{ label, value: v }] : []);
  const card: Fact[] = cards.length ? [{ label: t('people.discrepancies.fact.card', 'Card'), cards }] : [];
  const address = value(t('people.discrepancies.fact.address', 'Mailbox address'), text(p.address));
  const reason = value(t('people.discrepancies.fact.reason', 'Reason'), text(p.reason));
  const pfAddress = t('people.discrepancies.fact.pfAddress', 'Address in PeopleForce');
  const ownAddress = t('people.discrepancies.fact.ownAddress', 'The person’s mailbox');
  const terminated = value(t('people.discrepancies.fact.terminated', 'Dismissed on'), date(p.terminationOn));
  const id = text(p.fullName) && pf ? value(t('people.discrepancies.fact.pfId', 'PeopleForce No.'), pf) : [];
  const about = (title: string, what: string, ...facts: Fact[][]): Description => ({
    title,
    who,
    what,
    facts: [...facts.flat(), ...id],
  });

  switch (d.kind) {
    case 'terminate':
      return about(
        t('people.discrepancies.terminate.title', 'Dismissed in PeopleForce'),
        t(
          'people.discrepancies.terminate.what',
          'PeopleForce says the person is dismissed; the sync has not blocked the account and asks you.',
        ),
        terminated,
        card,
      );
    case 'rehire':
      return about(
        t('people.discrepancies.rehire.title', 'Hired again'),
        t(
          'people.discrepancies.rehire.what',
          'The person works again according to PeopleForce, but the account is blocked.',
        ),
        terminated,
        value(t('people.discrepancies.fact.hired', 'Hired on'), date(p.hiredOn)),
        card,
      );
    case 'name_match':
      return about(
        t('people.discrepancies.name_match.title', 'Same name only'),
        t(
          'people.discrepancies.name_match.what',
          'An employee in PeopleForce has the same full name as a card in «Personnel» and nothing else confirms it is the same person.',
        ),
        cards.length ? [{ label: t('people.discrepancies.fact.candidates', 'Cards with this name'), cards }] : [],
        value(pfAddress, text(p.address)),
      );
    case 'missing_domain':
      return about(
        t('people.discrepancies.missing_domain.title', 'No such mail domain'),
        t(
          'people.discrepancies.missing_domain.what',
          'The mailbox is not created: the domain the rules give for this person does not exist in Stalwart.',
        ),
        value(t('people.discrepancies.fact.domain', 'Domain'), text(p.domain)),
        value(t('people.discrepancies.fact.division', 'PeopleForce division'), text(p.divisionId)),
        card,
      );
    case 'address_same_person':
      return about(
        t('people.discrepancies.address_same_person.title', 'Address already taken'),
        t(
          'people.discrepancies.address_same_person.what',
          'The address belongs to another account — perhaps of the same person. No second mailbox is created.',
        ),
        value(t('people.discrepancies.fact.takenAddress', 'Taken address'), text(p.address)),
        card,
      );
    case 'internal_email_without_account': {
      const own = text(p.accountAddress);
      return about(
        t('people.discrepancies.internal_email_without_account.title', 'Address of our domain without an account'),
        own
          ? t(
              'people.discrepancies.internal_email_without_account.whatOther',
              'PeopleForce has an address of ours that does not exist, while the person’s mailbox has another address.',
            )
          : t(
              'people.discrepancies.internal_email_without_account.what',
              'PeopleForce has an address of ours, but there is no such account.',
            ),
        value(pfAddress, text(p.address)),
        value(ownAddress, own),
        card,
      );
    }
    case 'department_gone':
      return about(
        t('people.discrepancies.department_gone.title', 'Department gone from PeopleForce'),
        t(
          'people.discrepancies.department_gone.what',
          'The department is no longer in PeopleForce, but its unit still has people or nested units.',
        ),
        value(t('people.discrepancies.fact.people', 'People in the unit'), text(p.people)),
        value(t('people.discrepancies.fact.units', 'Nested units'), text(p.units)),
      );
    case 'bulk_create':
      return {
        title: t('people.discrepancies.bulk_create.title', 'Mass mailbox creation stopped'),
        who: t('people.discrepancies.bulk_create.who', 'Mailboxes waiting: {{n}}', { n: bulkItems(p).length }),
        what: t(
          'people.discrepancies.bulk_create.what',
          'More new mailboxes than the daily limit allows: none of them is created until an administrator confirms the list.',
        ),
        facts: [],
      };
    case 'create_failed':
      return about(
        t('people.discrepancies.create_failed.title', 'Mailbox not created'),
        t('people.discrepancies.create_failed.what', 'The sync could not process the person or create their mailbox.'),
        reason,
        address,
        card,
      );
    case 'writeback_conflict':
      return about(
        t('people.discrepancies.writeback_conflict.title', 'Another address in PeopleForce'),
        t(
          'people.discrepancies.writeback_conflict.what',
          'The corporate account field in PeopleForce already has another value; the sync does not overwrite it.',
        ),
        value(ownAddress, text(p.address)),
        value(pfAddress, text(p.fieldValue)),
        card,
      );
    case 'writeback_failed':
      return about(
        t('people.discrepancies.writeback_failed.title', 'Address not written to PeopleForce'),
        t(
          'people.discrepancies.writeback_failed.what',
          'After several attempts the person’s address could not be written into PeopleForce.',
        ),
        value(ownAddress, text(p.address)),
        reason,
        card,
      );
    default:
      return {
        title: t('people.discrepancies.unknown.title', 'Other: {{kind}}', { kind: d.kind }),
        who,
        what: t(
          'people.discrepancies.unknown.what',
          'This version of the page does not know this kind; here is what the helper recorded.',
        ),
        facts: Object.entries(p).map(([label, v]) => ({ label, value: plain(v) })),
      };
  }
}

// ---------- after a decision ----------

/** What the person must know after «Застосувати»: never the password, only warnings. */
export function applyNotices(r: ApplyResult, t: Translate): string[] {
  const notices = [...(r.warnings ?? []), ...(r.result?.warnings ?? [])];
  if (r.discrepancy.kind === 'writeback_failed' && r.result?.retry === false) {
    notices.push(
      t('people.discrepancies.nothingToRetry', 'Nothing to retry: there is no pending write to PeopleForce any more.'),
    );
  }
  return [...new Set(notices)];
}

/** Warnings kept on the page, with whose item they are about. */
export interface ItemNotice {
  id: number;
  who: string;
  texts: string[];
}

/** One more item's warnings after the earlier ones; none → the same list. */
export function addNotice(notices: ItemNotice[], d: Discrepancy, texts: string[], t: Translate): ItemNotice[] {
  if (!texts.length) return notices;
  const { title, who } = describeDiscrepancy(d, t);
  return [...notices, { id: d.id, who: `${who} — ${title}`, texts }];
}

/** Open items for the menu: the status and the list count the same things; whichever was read last. */
export function openCount(
  status: { count: number; at: number } | null,
  list: { count: number; at: number } | null,
): number | null {
  if (status && list) return list.at > status.at ? list.count : status.count;
  return (status ?? list)?.count ?? null;
}
