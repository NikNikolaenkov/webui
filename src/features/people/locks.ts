/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Which fields of a card or unit PeopleForce owns (people-helper lib/peopleforce/locks.ts, PEOPLEFORCE_OWNED): the
// UI shows them read-only and never sends them, the helper refuses a change anyway. Pure module, tested with node --test.

/** Work card: PATCH /people/:id and «move». */
export const WORK_LOCKED = ['fullName', 'title', 'emails', 'phones', 'unitId', 'managerCardId'] as const;
/** HR card: PUT /people/:id/hr. */
export const HR_LOCKED = ['birthday', 'personalEmails', 'personalPhones'] as const;

/** The card follows a PeopleForce employee. */
export const isLinked = (p: { peopleforceId?: number | null } | null | undefined): boolean => p?.peopleforceId != null;

/** The unit mirrors a PeopleForce department: its name and parent come from there. */
export const isLinkedUnit = (u: { peopleforceDepartmentId?: number | null } | null | undefined): boolean =>
  u?.peopleforceDepartmentId != null;

function without<T extends object>(value: T, keys: readonly string[]): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k))) as Partial<T>;
}

/** The work card patch without the fields PeopleForce owns: an omitted field is left as it is. */
export const unlockedWork = <T extends object>(p: { peopleforceId?: number | null }, patch: T): Partial<T> =>
  isLinked(p) ? without(patch, WORK_LOCKED) : patch;

/** The same for the HR card. */
export const unlockedHr = <T extends object>(linked: boolean, hr: T): Partial<T> =>
  linked ? without(hr, HR_LOCKED) : hr;
