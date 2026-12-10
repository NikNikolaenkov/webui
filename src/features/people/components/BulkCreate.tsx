/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// «Створити всі» (administrators): the full list of addresses → the helper queues exactly that list for the sync
// worker (202) → the outcome comes with the sync status. If the list changed meanwhile (409), nothing is created
// and the administrator looks at the new list and confirms again.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { MailPlus } from 'lucide-react';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { peopleApi } from '../api';
import { describeError } from '../client';
import { bulkSnapshot, type BulkSnapshot, type Discrepancy } from '../discrepancies';
import { peopleKeys, useRefreshPeople, useSyncStatus } from '../queries';
import { formatDate } from '../styles';
import { bulkState, type SyncStatus } from '../sync';

export function BulkCreateButton({ item }: { item: Discrepancy }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const refresh = useRefreshPeople();
  const status = useSyncStatus();
  // The list being confirmed, as it was when the dialog opened: a refetch behind it changes neither what is shown
  // nor what is sent.
  const [shown, setShown] = useState<BulkSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mode = status.data?.mode;
  const queued = Boolean(status.data?.bulkRequest);
  const blocked =
    mode && mode !== 'on'
      ? t('people.bulk.modeOff', 'Available only while the sync mode is «on» (now: {{mode}}).', { mode })
      : queued
        ? t('people.bulk.alreadyQueued', 'Already queued: wait for the result.')
        : null;

  const create = async (list: BulkSnapshot) => {
    setError(null);
    try {
      const { itemId, count } = await peopleApi.bulkCreate(list);
      const requestedAt = new Date().toISOString();
      // The status as it was read, plus the request just accepted (its age stays: the rest of it is not newer).
      client.setQueryData<SyncStatus>(
        peopleKeys.syncStatus,
        (s) => s && { ...s, bulkRequest: { itemId, count, requestedAt }, bulkError: null },
        { updatedAt: client.getQueryState(peopleKeys.syncStatus)?.dataUpdatedAt },
      );
      toast({ variant: 'success', title: t('people.bulk.accepted', 'Queued: {{n}} mailboxes', { n: count }) });
    } catch (err) {
      setError(describeError(err, t));
      void refresh();
    }
  };

  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button size="sm" disabled={blocked !== null} onClick={() => setShown(bulkSnapshot(item))}>
        <MailPlus aria-hidden />
        {t('people.bulk.button', 'Create all…')}
      </Button>
      {blocked && <p className="text-xs text-muted-foreground">{blocked}</p>}
      {shown && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setShown(null)}
          title={t('people.bulk.title', 'Create mailboxes: {{n}}?', { n: shown.items.length })}
          description={t(
            'people.bulk.text',
            'Within a minute the sync re-reads everyone on this list from PeopleForce and creates a mailbox for each, regardless of the daily limit and without a password (it is issued later on the card). Whoever already has an account is linked to it.',
          )}
          confirmLabel={t('people.bulk.confirm', 'Create all: {{n}}', { n: shown.items.length })}
          onConfirm={() => create(shown)}
        >
          <AddressList items={shown.items} />
        </ConfirmDialog>
      )}
    </div>
  );
}

export function AddressList({ items }: { items: BulkSnapshot['items'] }) {
  const { t } = useTranslation();
  return (
    <ol
      tabIndex={0}
      aria-label={t('people.bulk.list', 'Addresses')}
      className="max-h-72 list-decimal space-y-1 overflow-y-auto rounded-lg border border-border py-2 pl-12 pr-3 text-sm marker:text-muted-foreground"
    >
      {items.map((it) => (
        <li key={it.pfId} className="break-all">
          {it.address}{' '}
          <span className="whitespace-nowrap text-xs text-muted-foreground">
            {t('people.discrepancies.pfPerson', 'PeopleForce No. {{id}}', { id: it.pfId })}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Queued / how the last «Створити всі» ended. */
export function BulkProgress({ status }: { status: SyncStatus }) {
  const { t } = useTranslation();
  const state = bulkState(status);
  if (!state) return null;
  if (state.kind === 'queued') {
    return (
      <div role="status" className="rounded-xl bg-warning-soft p-3 text-sm">
        <p>
          {t(
            'people.bulk.queued',
            '«Create all» is queued or running: {{n}} mailboxes, since {{at}}. The result appears here.',
            { n: state.count, at: formatDate(state.at, true) },
          )}
        </p>
        {state.error && (
          <p className="mt-1">{t('people.bulk.lastTry', 'Last attempt: {{error}}', { error: state.error })}</p>
        )}
      </div>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div role="status" className="rounded-xl bg-destructive-soft p-3 text-sm text-destructive">
        {t('people.bulk.failed', '«Create all» did not run ({{at}}): {{error}}', {
          at: formatDate(state.at, true),
          error: state.error ?? t('people.error.http', 'The people helper answered with an error.'),
        })}
      </div>
    );
  }
  return (
    <div role="status" className="rounded-xl bg-muted p-3 text-sm">
      <p>
        {t(
          'people.bulk.done',
          '«Create all» finished {{at}}: created {{created}}, linked to an existing account {{linked}}, failed {{failed}}, not in PeopleForce any more {{notFound}}, still waiting {{planned}}, other {{other}}.',
          { at: formatDate(state.at, true), ...state.result },
        )}
      </p>
      {state.error && <p className="mt-1 text-destructive">{state.error}</p>}
    </div>
  );
}
