/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Textarea } from '@/components/ui/textarea';
import { peopleApi } from '../api';
import { describeError } from '../client';
import { describeDiscrepancy, type ApplyResult, type Discrepancy, type Translate } from '../discrepancies';
import { Field } from './fields';

export type Decision = 'apply' | 'reject';

/** The longest comment the helper accepts. */
const NOTE_MAX = 1000;

/**
 * Confirms «Застосувати» / «Відхилити» with the helper's own words about what the button does. A failure keeps the
 * dialog (and the typed comment) with the helper's message.
 */
export function DecisionDialog({
  item,
  decision,
  onClose,
  onApplied,
  onRejected,
  onFailed,
}: {
  item: Discrepancy;
  decision: Decision;
  onClose: () => void;
  onApplied: (result: ApplyResult) => void;
  onRejected: () => void;
  onFailed: () => void;
}) {
  const { t } = useTranslation();
  const tr: Translate = (key, text, opts) => t(key, text, opts ?? {});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { title, who } = describeDiscrepancy(item, tr);
  const rejecting = decision === 'reject';

  const confirm = async () => {
    setError(null);
    try {
      if (rejecting) {
        await peopleApi.rejectDiscrepancy(item.id, note.trim());
        onRejected();
      } else {
        onApplied(await peopleApi.applyDiscrepancy(item.id));
      }
    } catch (err) {
      setError(describeError(err, t));
      onFailed();
      throw err;
    }
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={
        rejecting
          ? t('people.discrepancies.rejectTitle', 'Reject: {{title}} — {{who}}?', { title, who })
          : t('people.discrepancies.applyTitle', 'Apply: {{title}} — {{who}}?', { title, who })
      }
      description={item.effects?.[decision]}
      confirmLabel={rejecting ? t('people.discrepancies.reject', 'Reject') : t('people.discrepancies.apply', 'Apply')}
      variant={!rejecting && item.kind === 'terminate' ? 'destructive' : 'default'}
      confirmDisabled={rejecting && !note.trim()}
      onConfirm={confirm}
    >
      {rejecting && (
        <Field
          label={t('people.discrepancies.note', 'Comment')}
          hint={t('people.discrepancies.noteHint', 'Required: why the item is rejected')}
        >
          {(id) => (
            <Textarea id={id} required maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
