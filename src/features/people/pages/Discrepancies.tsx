/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { usePeopleAccess } from '../access';
import { AddressList, BulkCreateButton, BulkProgress } from '../components/BulkCreate';
import { DecisionDialog, type Decision } from '../components/DecisionDialog';
import { Choice } from '../components/fields';
import { ErrorNote, KV, Loading, Notice, PageHeader } from '../components/parts';
import { PasswordDialog } from '../components/PasswordDialog';
import {
  applyNotices,
  bulkItems,
  decisions,
  describeDiscrepancy,
  DISCREPANCY_STATES,
  type ApplyResult,
  type Discrepancy,
  type DiscrepancyState,
  type Translate,
} from '../discrepancies';
import type { Person } from '../model';
import {
  personPath,
  useDiscrepancies,
  usePeople,
  useRefreshAfterSync,
  useRefreshPeople,
  useSyncStatus,
  useUnits,
} from '../queries';
import { formatDate } from '../styles';

/** What the PeopleForce sync leaves to a person: each item with what happened and the two decisions. */
export function DiscrepanciesPage() {
  const { t } = useTranslation();
  const tr: Translate = (key, text, opts) => t(key, text, opts ?? {});
  const role = usePeopleAccess((s) => s.role);
  const [state, setState] = useState<DiscrepancyState>('open');
  const list = useDiscrepancies(state);
  const people = usePeople();
  const units = useUnits();
  const status = useSyncStatus();
  const refresh = useRefreshPeople();
  useRefreshAfterSync();
  const [deciding, setDeciding] = useState<{ item: Discrepancy; decision: Decision } | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  // A rehire's new password: only here, shown once, dropped on close.
  const [password, setPassword] = useState<{ value: string; account: string | null } | null>(null);

  const byCard = new Map((people.data ?? []).map((p) => [p.cardId, p]));
  const unitName = new Map((units.data ?? []).map((u) => [u.id, u.name]));
  const items = list.data ?? [];

  const stateLabel: Record<DiscrepancyState, string> = {
    open: t('people.discrepancies.state.open', 'Open'),
    applied: t('people.discrepancies.state.applied', 'Applied'),
    rejected: t('people.discrepancies.state.rejected', 'Rejected'),
    superseded: t('people.discrepancies.state.superseded', 'Closed by the sync'),
  };

  const applied = (item: Discrepancy, result: ApplyResult) => {
    const value = result.result?.password;
    if (value) {
      const cardId = item.payload?.cardId;
      const person = typeof cardId === 'string' ? byCard.get(cardId) : undefined;
      setPassword({ value, account: person?.accountEmail ?? null });
    }
    setNotices(applyNotices(result, tr));
    toast({ variant: 'success', title: t('people.discrepancies.appliedToast', 'Applied') });
    void refresh();
  };

  return (
    <div className="space-y-3.5">
      <PageHeader
        title={t('people.menu.discrepancies', 'Discrepancies')}
        subtitle={t(
          'people.discrepancies.subtitle',
          'What the PeopleForce sync leaves for people to decide. The confirmation says exactly what each button does.',
        )}
        actions={
          <div className="w-52">
            <Choice
              variant="pill"
              value={state}
              onChange={(v) => v && setState(v as DiscrepancyState)}
              options={DISCREPANCY_STATES.map((s) => ({ value: s, label: stateLabel[s] }))}
              ariaLabel={t('people.discrepancies.stateFilter', 'State')}
            />
          </div>
        }
      />

      {notices.length > 0 && (
        <div role="alert" className="rounded-xl bg-warning-soft p-4 text-sm">
          <p className="font-medium">{t('people.discrepancies.warnings', 'Applied, but with warnings:')}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {notices.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setNotices([])}>
            {t('people.org.close', 'Close')}
          </Button>
        </div>
      )}
      {status.data && (status.data.bulkRequest || items.some((i) => i.kind === 'bulk_create')) && (
        <BulkProgress status={status.data} />
      )}
      {list.error && <ErrorNote error={list.error} onRetry={() => void list.refetch()} />}

      {list.isLoading ? (
        <Loading />
      ) : list.data && items.length === 0 ? (
        <Notice>
          {state === 'open'
            ? t('people.discrepancies.empty', 'Nothing to decide.')
            : t('people.discrepancies.emptyState', 'No such items.')}
        </Notice>
      ) : (
        <ul className="space-y-3.5">
          {items.map((item) => (
            <li key={item.id}>
              <Item
                item={item}
                people={byCard}
                unitName={unitName}
                stateLabel={stateLabel[item.state] ?? item.state}
                may={decisions(item, role)}
                onDecide={(decision) => setDeciding({ item, decision })}
              />
            </li>
          ))}
        </ul>
      )}

      {deciding && (
        <DecisionDialog
          item={deciding.item}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
          onApplied={(result) => applied(deciding.item, result)}
          onRejected={() => {
            setNotices([]);
            toast({ variant: 'success', title: t('people.discrepancies.rejectedToast', 'Rejected') });
            void refresh();
          }}
          onFailed={() => void refresh()}
        />
      )}
      <PasswordDialog
        password={password?.value ?? null}
        account={password?.account ?? null}
        onClose={() => setPassword(null)}
      />
    </div>
  );
}

function Item({
  item,
  people,
  unitName,
  stateLabel,
  may,
  onDecide,
}: {
  item: Discrepancy;
  people: Map<string, Person>;
  unitName: Map<string, string>;
  stateLabel: string;
  may: ReturnType<typeof decisions>;
  onDecide: (decision: Decision) => void;
}) {
  const { t } = useTranslation();
  const tr: Translate = (key, text, opts) => t(key, text, opts ?? {});
  const { title, who, what, facts } = describeDiscrepancy(item, tr);
  const addresses = item.kind === 'bulk_create' ? bulkItems(item.payload) : [];

  return (
    <article className="tile p-5" data-discrepancy={item.kind} aria-labelledby={`discrepancy-${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-dim">{title}</p>
          <h2 id={`discrepancy-${item.id}`} className="mt-0.5 break-words text-base font-semibold text-foreground">
            {who}
          </h2>
        </div>
        <p className="shrink-0 text-xs text-muted-foreground">
          {t('people.discrepancies.number', 'No. {{id}}', { id: item.id })} · {formatDate(item.createdAt, true)}
        </p>
      </div>
      {/* Worded for an item still waiting: untrue of a decided one. */}
      {item.state === 'open' && <p className="mt-2 text-sm">{what}</p>}
      {facts.length > 0 && (
        <dl className="mt-2 max-w-xl">
          {facts.map((f, i) => (
            <KV key={i} label={f.label}>
              {'cards' in f
                ? f.cards.map((id) => (
                    <div key={id}>
                      <Link className="hover:underline" to={personPath(id)}>
                        {people.get(id)?.fullName ?? id}
                      </Link>
                      {/* Namesakes are told apart by their unit. */}
                      {f.cards.length > 1 && (
                        <span className="text-muted-foreground">
                          {' '}
                          · {unitName.get(people.get(id)?.unitId ?? '') ?? t('people.org.noUnit', 'No unit')}
                        </span>
                      )}
                    </div>
                  ))
                : f.value}
            </KV>
          ))}
        </dl>
      )}
      {addresses.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {t('people.bulk.show', 'Show addresses: {{n}}', { n: addresses.length })}
          </summary>
          <div className="mt-2 max-w-xl">
            <AddressList items={addresses} />
          </div>
        </details>
      )}

      {item.state === 'open' ? (
        <div className="mt-4 flex flex-wrap items-start gap-2">
          {may.bulk && <BulkCreateButton item={item} />}
          {may.apply && (
            <Button size="sm" onClick={() => onDecide('apply')}>
              <Check aria-hidden />
              {t('people.discrepancies.applyButton', 'Apply…')}
            </Button>
          )}
          {may.reject && (
            <Button size="sm" variant="outline" onClick={() => onDecide('reject')}>
              <X aria-hidden />
              {t('people.discrepancies.rejectButton', 'Reject…')}
            </Button>
          )}
          {!may.bulk && !may.apply && !may.reject && (
            <p className="text-sm text-muted-foreground">
              {item.kind === 'bulk_create'
                ? t('people.discrepancies.adminOnly', 'Only an administrator decides here.')
                : t(
                    'people.discrepancies.noEffect',
                    'The helper did not say what the buttons do for this item, so they are not offered.',
                  )}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-1 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{stateLabel}</Badge>
            {[item.decidedAt && formatDate(item.decidedAt, true), item.state !== 'superseded' && item.decidedBy]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {item.decisionNote && <p className="whitespace-pre-wrap break-words">{item.decisionNote}</p>}
        </div>
      )}
    </article>
  );
}
