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
import { MailPlus } from 'lucide-react';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { bulkSnapshot, type BulkSnapshot, type Discrepancy } from '../discrepancies';
import { useSyncStatus } from '../queries';
import { formatDate } from '../styles';
import { bulkState, bulkVisible, type SyncStatus } from '../sync';
import { Attention } from './parts';
import type { BulkCreate } from './useBulkCreate';

export function BulkCreateButton({ item, bulk }: { item: Discrepancy; bulk: BulkCreate }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <Button size="sm" disabled={bulk.blocked !== null} onClick={() => bulk.setShown(bulkSnapshot(item))}>
        <MailPlus aria-hidden />
        {t('people.bulk.button', 'Create all…')}
      </Button>
      {bulk.blocked && <p className="text-xs text-muted-foreground">{bulk.blocked}</p>}
    </div>
  );
}

/** The refusal message (a row of its own) and the confirmation; rendered by the page that holds `bulk`. */
export function BulkCreateMessages({ bulk }: { bulk: BulkCreate }) {
  const { t } = useTranslation();
  const { shown, error } = bulk;
  return (
    <>
      {error && (
        <Attention key={error.at} onDismiss={() => bulk.setError(null)}>
          <p>{error.text}</p>
        </Attention>
      )}
      {shown && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && bulk.setShown(null)}
          title={t('people.bulk.title', 'Create mailboxes: {{n}}?', { n: shown.items.length })}
          description={t(
            'people.bulk.text',
            'Within a minute the sync re-reads everyone on this list from PeopleForce and creates a mailbox for each, regardless of the daily limit and without a password (it is issued later on the card). Whoever already has an account is linked to it.',
          )}
          confirmLabel={t('people.bulk.confirm', 'Create all: {{n}}', { n: shown.items.length })}
          onConfirm={() => bulk.create(shown)}
        >
          <AddressList items={shown.items} />
        </ConfirmDialog>
      )}
    </>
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

const DISMISSED_KEY = 'people-bulk-dismissed';

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

/** On «Розбіжності»: a request in work, then its outcome until dismissed (also after a reload, for a day). */
export function BulkOutcome() {
  const { t } = useTranslation();
  const status = useSyncStatus();
  // The finish time of the run whose outcome was closed (nothing personal), remembered for the next visit.
  const [dismissed, setDismissed] = useState(readDismissed);
  const s = status.data;
  if (!s || !bulkVisible(s, dismissed, status.dataUpdatedAt)) return null;
  const dismiss = () => {
    setDismissed(s.bulkFinishedAt);
    try {
      if (s.bulkFinishedAt) localStorage.setItem(DISMISSED_KEY, s.bulkFinishedAt);
    } catch {
      // Storage refused: closed until the next visit only.
    }
  };
  return (
    <div className="space-y-2">
      <BulkProgress status={s} />
      {!s.bulkRequest && (
        <Button size="sm" variant="outline" onClick={dismiss}>
          {t('people.bulk.hide', 'Hide the result')}
        </Button>
      )}
    </div>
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
