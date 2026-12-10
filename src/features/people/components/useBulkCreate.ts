/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/hooks/use-toast';
import { peopleApi } from '../api';
import { describeError } from '../client';
import type { BulkSnapshot } from '../discrepancies';
import { peopleKeys, useRefreshPeople, useSyncStatus } from '../queries';
import { bulkFailure, type SyncStatus } from '../sync';

interface BulkError {
  /** Changes with each failure, so that the message comes into view again. */
  at: number;
  text: string;
}

/**
 * The state of «Створити всі», held by the page, not by the item: the helper may replace the item (a new id) or
 * close it at any refetch, and neither the open dialog nor the message of a refusal may disappear with it.
 */
export function useBulkCreate() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const refresh = useRefreshPeople();
  const status = useSyncStatus();
  // The list being confirmed, as it was when the dialog opened: a refetch behind it changes neither what is shown
  // nor what is sent.
  const [shown, setShown] = useState<BulkSnapshot | null>(null);
  const [error, setError] = useState<BulkError | null>(null);

  const mode = status.data?.mode;
  const queued = Boolean(status.data?.bulkRequest);
  const blocked =
    mode && mode !== 'on'
      ? t('people.bulk.modeOff', 'Available only while the sync mode is «on» (now: {{mode}}).', { mode })
      : queued
        ? t('people.bulk.alreadyQueued', 'Already queued: wait for the result.')
        : null;

  const failure = (err: unknown): string => {
    const why = bulkFailure(err);
    if (why === 'gone') {
      return t(
        'people.bulk.gone',
        'Nothing was created: this list is no longer open — it has been decided already, or the sync closed it. If a new list is below, look at it and confirm it.',
      );
    }
    const text = describeError(err, t);
    return why === 'refused'
      ? t('people.bulk.refused', 'Nothing was created: {{why}}', { why: text })
      : t('people.bulk.unknown', '{{why}} Whether the request was accepted is not known: wait for the status below.', {
          why: text,
        });
  };

  const create = async (list: BulkSnapshot) => {
    setError(null);
    try {
      const { itemId, count } = await peopleApi.bulkCreate(list);
      const requestedAt = new Date().toISOString();
      // An answer asked for before the request would bring the old status back.
      await client.cancelQueries({ queryKey: peopleKeys.syncStatus });
      // The status as it was read, plus the request just accepted (its age stays: the rest of it is not newer).
      client.setQueryData<SyncStatus>(
        peopleKeys.syncStatus,
        (s) => s && { ...s, bulkRequest: { itemId, count, requestedAt }, bulkError: null },
        { updatedAt: client.getQueryState(peopleKeys.syncStatus)?.dataUpdatedAt },
      );
      toast({ variant: 'success', title: t('people.bulk.accepted', 'Queued: {{n}} mailboxes', { n: count }) });
    } catch (err) {
      setError({ at: Date.now(), text: failure(err) });
      void refresh();
    }
  };

  return { shown, setShown, error, setError, blocked, create };
}

export type BulkCreate = ReturnType<typeof useBulkCreate>;
