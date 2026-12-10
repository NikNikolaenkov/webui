/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// The PeopleForce sync for administrators: how it is doing, «Синхронізувати зараз», «Створити всі», and the domains
// of new mailboxes. The helper enforces the role; HR and support get a notice and request nothing.

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, RefreshCw } from 'lucide-react';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { objectOptionsQuery } from '@/data/objectOptions';
import { toast } from '@/hooks/use-toast';
import { useCanAccess } from '@/hooks/usePermissions';
import { useSchemaStore } from '@/stores/schemaStore';
import type { Schema } from '@/types/schema';
import { usePeopleAccess } from '../access';
import { peopleApi } from '../api';
import { describeError } from '../client';
import { BulkCreateButton, BulkCreateMessages, BulkProgress } from '../components/BulkCreate';
import { useBulkCreate } from '../components/useBulkCreate';
import { Choice, Field } from '../components/fields';
import { Dash, ErrorNote, KV, Loading, Notice, PageHeader, Section } from '../components/parts';
import { bulkSnapshot } from '../discrepancies';
import { PEOPLE_VIEWS } from '../menu';
import {
  peopleKeys,
  sectionPath,
  syncSettingsQuery,
  useDiscrepancies,
  useDivisions,
  useRefreshAfterSync,
  useSyncSettings,
  useSyncStatus,
} from '../queries';
import { formatDate } from '../styles';
import {
  bulkState,
  divisionRows,
  domainChoices,
  domainSource,
  editDraft,
  passState,
  settingsPatch,
  type SettingsDraft,
  type SyncStatus,
} from '../sync';

export function SyncSettingsPage() {
  const { t } = useTranslation();
  const role = usePeopleAccess((s) => s.role);
  const schema = useSchemaStore((s) => s.schema);
  if (role !== 'admin') {
    return <Notice>{t('people.sync.adminOnly', 'This page is for administrators only.')}</Notice>;
  }
  return (
    <div className="space-y-3.5">
      <PageHeader title={t('people.sync.title', 'PeopleForce sync')} />
      <div className="grid gap-3.5 lg:grid-cols-2">
        <div className="space-y-3.5">
          <StatusSection />
          <BulkSection />
        </div>
        <div>{schema && <SettingsSection schema={schema} />}</div>
      </div>
    </div>
  );
}

// ---------- status ----------

function StatusSection() {
  const { t } = useTranslation();
  const status = useSyncStatus();
  const s = status.data;
  return (
    <Section title={t('people.sync.status', 'Status')}>
      {status.isLoading && <Loading />}
      {status.error && <ErrorNote error={status.error} onRetry={() => void status.refetch()} />}
      {s && (
        <>
          <StatusRows s={s} />
          <p className="mt-2 text-xs text-muted-foreground">
            {t('people.sync.asOf', 'As of {{at}}; updated every minute while the page is open.', {
              at: formatDate(new Date(status.dataUpdatedAt).toISOString(), true),
            })}
          </p>
          <SyncNow s={s} />
        </>
      )}
    </Section>
  );
}

function useModeText(): Record<SyncStatus['mode'], string> {
  const { t } = useTranslation();
  return {
    off: t('people.sync.mode.off', 'off'),
    observe: t('people.sync.mode.observe', 'observe: reads and counts, changes nothing'),
    on: t('people.sync.mode.on', 'on'),
  };
}

function StatusRows({ s }: { s: SyncStatus }) {
  const { t } = useTranslation();
  const modeText = useModeText();
  const last = s.lastPass;
  const state = passState(last);
  const counts = last?.counts;
  const numbers: [string, number | undefined][] = [
    [t('people.sync.count.employees', 'Employees checked'), counts?.employees],
    [t('people.sync.count.cards', 'New cards'), counts?.cardsCreated],
    [t('people.sync.count.created', 'New mailboxes'), counts?.created],
    [t('people.sync.count.planned', 'Mailboxes waiting for a decision'), counts?.planned],
    [t('people.sync.count.written', 'Addresses written to PeopleForce'), counts?.writeback?.written],
    [t('people.sync.count.failed', 'Failed'), counts?.failed],
  ];
  return (
    <>
      <dl>
        <KV label={t('people.sync.modeLabel', 'Mode')}>{modeText[s.mode] ?? s.mode}</KV>
        <KV label={t('people.sync.key', 'PeopleForce key')}>
          {s.configured ? t('people.sync.keySet', 'configured') : t('people.sync.keyMissing', 'not configured')}
        </KV>
        <KV label={t('people.sync.lastPass', 'Last full pass')}>
          {state === 'never' && t('people.sync.never', 'not run yet')}
          {last && state === 'running' && (
            <Badge variant="secondary">
              {s.running
                ? t('people.sync.running', 'running since {{at}}', { at: formatDate(last.startedAt, true) })
                : t('people.sync.unfinished', 'not finished, started {{at}}', {
                    at: formatDate(last.startedAt, true),
                  })}
            </Badge>
          )}
          {last && state === 'ok' && formatDate(last.finishedAt, true)}
          {last && state === 'failed' && (
            <span className="text-destructive">
              {t('people.sync.failed', 'failed {{at}}', { at: formatDate(last.finishedAt, true) })}
            </span>
          )}
        </KV>
        {last?.error && (
          <KV label={t('people.sync.error', 'Error')}>
            <span className="text-destructive">{last.error}</span>
          </KV>
        )}
        {numbers.map(([label, n]) =>
          n === undefined ? null : (
            <KV key={label} label={label}>
              {n}
            </KV>
          ),
        )}
        <KV label={t('people.sync.today', 'Automatic mailboxes today')}>
          {t('people.sync.todayOf', '{{n}} of {{max}}', { n: s.createdToday, max: s.maxAutoAccounts })}
        </KV>
        <KV label={t('people.sync.pending', 'PeopleForce events waiting')}>{s.pendingEvents}</KV>
        <KV label={t('people.menu.discrepancies', 'Discrepancies')}>
          <Link className="hover:underline" to={sectionPath(PEOPLE_VIEWS.discrepancies)}>
            {t('people.discrepancies.openCount', 'Open: {{n}}', { n: s.openDiscrepancies })}
          </Link>
        </KV>
        <KV label={t('people.sync.writeback', 'Writing addresses to PeopleForce')}>
          {s.writebackAvailable === null ? (
            <Dash />
          ) : s.writebackAvailable ? (
            t('people.sync.writebackOk', 'works')
          ) : (
            <span className="text-destructive">{t('people.sync.writebackNo', 'unavailable')}</span>
          )}
        </KV>
        {s.webhookRefused > 0 && (
          <KV label={t('people.sync.webhookRefused', 'Webhooks refused')}>
            {s.webhookRefused}
            {s.webhookRefusedAt ? ` · ${formatDate(s.webhookRefusedAt, true)}` : ''}
          </KV>
        )}
      </dl>
      {counts && last?.mode === 'observe' && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('people.sync.observed', 'The last pass ran in observe mode: its numbers are what it would have done.')}
        </p>
      )}
    </>
  );
}

function SyncNow({ s }: { s: SyncStatus }) {
  const { t } = useTranslation();
  const modeText = useModeText();
  const [confirming, setConfirming] = useState(false);
  // Queued until a pass starts after the press: the status has no «requested» of its own.
  const [queued, setQueued] = useState<{ after: string | null } | null>(null);
  const waiting = queued !== null && queued.after === (s.lastPass?.startedAt ?? null);
  const why = !s.configured
    ? t('people.sync.noKey', 'the PeopleForce key is not configured')
    : s.mode === 'off'
      ? t('people.sync.modeIs', 'the sync mode is «{{mode}}»', { mode: modeText.off })
      : null;

  const run = async () => {
    try {
      await peopleApi.syncNow();
      setQueued({ after: s.lastPass?.startedAt ?? null });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('people.sync.now', 'Sync now'),
        description: describeError(err, t),
      });
    }
  };

  return (
    <div className="mt-4 space-y-2">
      <Button size="sm" disabled={why !== null || waiting} onClick={() => setConfirming(true)}>
        <RefreshCw aria-hidden />
        {t('people.sync.nowButton', 'Sync now…')}
      </Button>
      {why && (
        <p className="text-xs text-muted-foreground">{t('people.sync.nowBlocked', 'Unavailable: {{why}}.', { why })}</p>
      )}
      {waiting && (
        <p role="status" className="text-sm">
          {t('people.sync.queued', 'Queued: the pass starts within a minute, or right after the one running now.')}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('people.sync.nowTitle', 'Run a full sync with PeopleForce?')}
        description={
          s.mode === 'observe'
            ? t(
                'people.sync.nowObserve',
                'Observe mode: reads PeopleForce, counts and updates the «Discrepancies». Cards, mailboxes and PeopleForce are not changed.',
              )
            : t(
                'people.sync.nowOn',
                'Updates cards and units from PeopleForce, adds cards for new people, removes empty units of departments that are gone, and writes our addresses into PeopleForce if that is set up. New mailboxes (without a password) are created only if all of them fit into today’s limit (used: {{n}} of {{max}}); otherwise they wait for «Create all». Nobody is blocked.',
                { n: s.createdToday, max: s.maxAutoAccounts },
              )
        }
        confirmLabel={t('people.sync.now', 'Sync now')}
        onConfirm={run}
      />
    </div>
  );
}

// ---------- «Створити всі» ----------

function BulkSection() {
  const { t } = useTranslation();
  const list = useDiscrepancies('open');
  const status = useSyncStatus();
  useRefreshAfterSync();
  const bulk = useBulkCreate();
  const item = list.data?.find((d) => bulkSnapshot(d));
  const snapshot = item && bulkSnapshot(item);
  const state = status.data ? bulkState(status.data) : null;
  return (
    <Section title={t('people.bulk.section', 'Mass mailbox creation')}>
      <div className="space-y-3">
        <BulkCreateMessages bulk={bulk} />
        {status.data && <BulkProgress status={status.data} />}
        {list.error && <ErrorNote error={list.error} onRetry={() => void list.refetch()} />}
        {item && snapshot ? (
          <>
            <p className="text-sm">
              {t('people.bulk.waiting', 'Mailboxes waiting for your decision: {{n}}.', { n: snapshot.items.length })}
            </p>
            <BulkCreateButton item={item} bulk={bulk} />
          </>
        ) : (
          list.data &&
          !state && <p className="text-sm text-muted-foreground">{t('people.bulk.nothing', 'Nothing is waiting.')}</p>
        )}
      </div>
    </Section>
  );
}

// ---------- settings ----------

const NO_EDITS: SettingsDraft = { domainEdits: {} };

interface MailDomains {
  source: 'loading' | 'list' | 'text';
  names: string[];
}

/** The mail domains of the server, from the admin UI's own object list. */
function useMailDomains(schema: Schema): MailDomains {
  const canGet = useCanAccess('x:Domain', 'Get');
  const canQuery = useCanAccess('x:Domain', 'Query');
  const allowed = canGet && canQuery;
  const query = useQuery({ ...objectOptionsQuery(schema, 'x:Domain'), enabled: allowed });
  const names = query.data?.map((d) => d.label.toLowerCase());
  return { source: domainSource(allowed, names, query.error), names: names ?? [] };
}

function SettingsSection({ schema }: { schema: Schema }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const settings = useSyncSettings();
  const divisions = useDivisions();
  const domains = useMailDomains(schema);
  const [draft, setDraft] = useState<SettingsDraft>(NO_EDITS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stored = settings.data;
  if (!stored) {
    return (
      <Section title={t('people.sync.settings', 'Settings')}>
        {settings.isLoading ? (
          <Loading />
        ) : (
          <ErrorNote error={settings.error} onRetry={() => void settings.refetch()} />
        )}
      </Section>
    );
  }

  const edit = (change: Partial<SettingsDraft>) => setDraft((d) => editDraft(d, stored, change));
  const rows = divisionRows(divisions.data, stored.divisionDomains);
  const patch = settingsPatch(stored, draft);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!patch) return;
    setBusy(true);
    setError(null);
    try {
      // The edits go onto the settings as they are now: the division map is sent whole, so it must not be an old one.
      const now = settingsPatch(await client.fetchQuery({ ...syncSettingsQuery, staleTime: 0 }), draft);
      if (now) client.setQueryData(peopleKeys.syncSettings, await peopleApi.updateSyncSettings(now));
      setDraft(NO_EDITS);
      toast({ variant: 'success', title: t('people.sync.saved', 'Settings saved') });
    } catch (err) {
      setError(describeError(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t('people.sync.settings', 'Settings')}>
      <form className="space-y-5" onSubmit={(e) => void save(e)}>
        {domains.source === 'loading' && (
          <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            {t('people.sync.domainsLoading', 'Loading the domains of the server…')}
          </p>
        )}
        {domains.source === 'text' && (
          <p className="rounded-lg bg-warning-soft p-3 text-sm">
            {t(
              'people.sync.domainsUnknown',
              'The list of the server’s domains is not available to you: type the domain, the helper checks that it exists.',
            )}
          </p>
        )}
        <Field
          label={t('people.sync.defaultDomain', 'Default domain')}
          hint={t('people.sync.defaultDomainHint', 'For new mailboxes of people whose division has no rule below.')}
        >
          {(id) => (
            <DomainInput
              id={id}
              required
              domains={domains}
              value={draft.defaultDomain ?? stored.defaultDomain}
              onChange={(v) => edit({ defaultDomain: v ?? '' })}
            />
          )}
        </Field>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t('people.sync.divisions', 'PeopleForce division → domain')}</p>
          {divisions.isLoading && <Loading />}
          {divisions.error && (
            <>
              <ErrorNote error={divisions.error} onRetry={() => void divisions.refetch()} />
              <p className="text-xs text-muted-foreground">
                {t(
                  'people.sync.divisionsFailed',
                  'Only the divisions that already have a rule are listed. Saving keeps every rule you do not change.',
                )}
              </p>
            </>
          )}
          {rows.length > 0 && (
            <table className="w-full text-sm">
              <caption className="sr-only">{t('people.sync.divisions', 'PeopleForce division → domain')}</caption>
              <tbody>
                {rows.map((row) => {
                  const name = row.name ?? t('people.sync.divisionId', 'Division No. {{id}}', { id: row.id });
                  const edited = draft.domainEdits[row.id];
                  return (
                    <tr key={row.id} className="border-t border-border first:border-t-0">
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                        {name}
                        {row.gone && (
                          <span className="block text-xs text-muted-foreground">
                            {t('people.sync.divisionGone', 'no longer in PeopleForce')}
                          </span>
                        )}
                      </th>
                      <td className="w-1/2 py-1.5">
                        <DomainInput
                          ariaLabel={t('people.sync.domainOf', 'Domain: {{name}}', { name })}
                          domains={domains}
                          noneLabel={t('people.sync.byDefault', '— default —')}
                          value={edited !== undefined ? edited : (stored.divisionDomains[row.id] ?? null)}
                          onChange={(v) => edit({ domainEdits: { [row.id]: v } })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {divisions.data && rows.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t('people.sync.noDivisions', 'PeopleForce has no divisions.')}
            </p>
          )}
        </div>

        <Field
          label={t('people.sync.addressField', 'Address field in PeopleForce (internal_name)')}
          hint={t(
            'people.sync.addressFieldHint',
            'Our address is written into this field if it is empty there. Leave blank to write nothing.',
          )}
        >
          {(id) => (
            <Input
              id={id}
              maxLength={200}
              value={draft.addressField ?? stored.addressFieldInternalName ?? ''}
              onChange={(e) => edit({ addressField: e.target.value })}
            />
          )}
        </Field>

        {error && (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !patch}>
            {busy && <Loader2 className="animate-spin" />}
            {t('common.save', 'Save')}
          </Button>
          {patch && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setDraft(NO_EDITS);
                setError(null);
              }}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
          )}
        </div>
      </form>
    </Section>
  );
}

/** A choice among the server's domains; a text field only when they cannot be listed. */
function DomainInput({
  id,
  ariaLabel,
  domains,
  value,
  noneLabel,
  required,
  onChange,
}: {
  id?: string;
  ariaLabel?: string;
  domains: MailDomains;
  value: string | null;
  noneLabel?: string;
  required?: boolean;
  onChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  if (domains.source === 'text') {
    return (
      <Input
        id={id}
        aria-label={ariaLabel}
        required={required}
        value={value ?? ''}
        placeholder={noneLabel}
        onChange={(e) => onChange(e.target.value || null)}
      />
    );
  }
  return (
    <Choice
      id={id}
      ariaLabel={ariaLabel}
      value={value}
      disabled={domains.source === 'loading'}
      noneLabel={noneLabel}
      // '' is the select itself losing its value, never a choice: it must not remove a rule.
      onChange={(v) => v !== '' && onChange(v)}
      options={domainChoices(domains.names, value).map((d) => ({
        value: d.value,
        label:
          d.missing && domains.source === 'list'
            ? t('people.sync.domainMissing', '{{domain}} (not on the server)', { domain: d.value })
            : d.value,
      }))}
    />
  );
}
