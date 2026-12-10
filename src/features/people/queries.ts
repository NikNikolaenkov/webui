/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { peopleApi, PeopleApiError } from './api';
import { openCount, type DiscrepancyState } from './discrepancies';
import { PEOPLE_SECTION, PEOPLE_VIEWS } from './menu';
import { statusPollMs, STATUS_POLL_MS } from './sync';

const ROOT = 'people-helper';

export const peopleKeys = {
  all: [ROOT] as const,
  people: [ROOT, 'people'] as const,
  person: (id: string) => [ROOT, 'person', id] as const,
  hr: (id: string) => [ROOT, 'hr', id] as const,
  units: [ROOT, 'units'] as const,
  fields: [ROOT, 'fields'] as const,
  lines: [ROOT, 'lines'] as const,
  audit: (id: string) => [ROOT, 'audit', id] as const,
  archive: [ROOT, 'archive'] as const,
  sheetsStatus: [ROOT, 'sheets-status'] as const,
  mirrors: [ROOT, 'mirrors'] as const,
  discrepancies: (state: DiscrepancyState) => [ROOT, 'discrepancies', state] as const,
  syncSettings: [ROOT, 'sync-settings'] as const,
  divisions: [ROOT, 'divisions'] as const,
  /** Outside `all` on purpose: a refresh after every change must not ask for the expensive status again. */
  syncStatus: ['people-helper-status'] as const,
};

/** Helper refusals (4xx) are answers, not glitches: no retries for them. */
const retry = (count: number, err: Error) =>
  count < 2 && !(err instanceof PeopleApiError && err.status >= 400 && err.status < 500);
const base = { retry, staleTime: 15_000 };

export const usePeople = () =>
  useQuery({ ...base, queryKey: peopleKeys.people, queryFn: ({ signal }) => peopleApi.listPeople(signal) });
export const usePerson = (id: string) =>
  useQuery({ ...base, queryKey: peopleKeys.person(id), queryFn: ({ signal }) => peopleApi.getPerson(id, signal) });
/** Only called for HR and admins (see shouldLoadHr); support never requests the HR card. */
export const useHrCard = (id: string, enabled: boolean) =>
  useQuery({
    ...base,
    queryKey: peopleKeys.hr(id),
    queryFn: ({ signal }) => peopleApi.getHr(id, signal),
    enabled,
    gcTime: 0,
  });
export const useUnits = () =>
  useQuery({ ...base, queryKey: peopleKeys.units, queryFn: ({ signal }) => peopleApi.listUnits(signal) });
/** All definitions the caller may see, archived too (a card labels archived fields that still hold a value). */
export const useFields = () =>
  useQuery({ ...base, queryKey: peopleKeys.fields, queryFn: ({ signal }) => peopleApi.listFields(signal) });
export const useLines = () =>
  useQuery({ ...base, queryKey: peopleKeys.lines, queryFn: ({ signal }) => peopleApi.listLines(signal) });
export const useAudit = (id: string) =>
  useQuery({ ...base, queryKey: peopleKeys.audit(id), queryFn: ({ signal }) => peopleApi.audit(id, signal) });
export const useArchive = (enabled: boolean) =>
  useQuery({
    ...base,
    queryKey: peopleKeys.archive,
    queryFn: ({ signal }) => peopleApi.archive(signal),
    enabled,
    gcTime: 0,
  });

export const useSheetsStatus = () =>
  useQuery({ ...base, queryKey: peopleKeys.sheetsStatus, queryFn: ({ signal }) => peopleApi.sheetsStatus(signal) });
export const useMirrors = () =>
  useQuery({ ...base, queryKey: peopleKeys.mirrors, queryFn: ({ signal }) => peopleApi.mirrors(signal) });

const discrepanciesQuery = (state: DiscrepancyState) =>
  queryOptions({
    ...base,
    queryKey: peopleKeys.discrepancies(state),
    queryFn: ({ signal }) => peopleApi.listDiscrepancies(state, signal),
  });
export const useDiscrepancies = (state: DiscrepancyState) => useQuery(discrepanciesQuery(state));

/**
 * The sync status: expensive on the server, so one shared query without retries, polled every STATUS_POLL_MS while
 * something shows it and the tab is visible (refetchInterval pauses in a hidden tab).
 */
export const useSyncStatus = () =>
  useQuery({
    queryKey: peopleKeys.syncStatus,
    queryFn: ({ signal }) => peopleApi.syncStatus(signal),
    retry: false,
    staleTime: STATUS_POLL_MS,
    refetchInterval: (query) => statusPollMs(query.state.error),
    refetchIntervalInBackground: false,
  });

/** Open «Розбіжності» this person may see, for the menu; null when unknown. */
export function useOpenDiscrepancyCount(): number | null {
  const status = useSyncStatus();
  // Only reads what the «Розбіжності» page has loaded (it is fresher right after a decision); never fetches itself.
  const list = useQuery({ ...discrepanciesQuery('open'), enabled: false });
  return openCount(
    status.data ? { count: status.data.openDiscrepancies, at: status.dataUpdatedAt } : null,
    list.data ? { count: list.data.length, at: list.dataUpdatedAt } : null,
  );
}

/** Administrators only. */
export const syncSettingsQuery = queryOptions({
  ...base,
  queryKey: peopleKeys.syncSettings,
  queryFn: ({ signal }) => peopleApi.syncSettings(signal),
});
export const useSyncSettings = () => useQuery(syncSettingsQuery);
/** PeopleForce itself answers here: 503 when it is down, shown with a retry button. */
export const useDivisions = () =>
  useQuery({
    queryKey: peopleKeys.divisions,
    queryFn: ({ signal }) => peopleApi.listDivisions(signal),
    retry: false,
    staleTime: 5 * 60_000,
  });

/** After any change: the registry is small, refetch what is on screen. */
export function useRefreshPeople() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: peopleKeys.all }), [client]);
}

export const personPath = (cardId: string) => `/${PEOPLE_SECTION}/${PEOPLE_VIEWS.people}/${encodeURIComponent(cardId)}`;
export const sectionPath = (view: string) => `/${PEOPLE_SECTION}/${view}`;

/** A finished pass or «Створити всі» changes people and items: reads them again when the status says one ended. */
export function useRefreshAfterSync(): void {
  const { data } = useSyncStatus();
  const refresh = useRefreshPeople();
  const finished = data ? `${data.lastPass?.finishedAt} ${data.bulkFinishedAt}` : null;
  const seen = useRef(finished);
  useEffect(() => {
    if (finished === null) return;
    if (seen.current !== null && seen.current !== finished) void refresh();
    seen.current = finished;
  }, [finished, refresh]);
}
