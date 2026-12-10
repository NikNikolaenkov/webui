/*
 * SPDX-FileCopyrightText: 2026 NikNikolaenkov/webui fork contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { useTranslation } from 'react-i18next';
import { PEOPLE_VIEWS } from '../menu';
import { useOpenDiscrepancyCount } from '../queries';

function OpenCount() {
  const { t } = useTranslation();
  const count = useOpenDiscrepancyCount();
  if (!count) return null;
  return (
    <span
      className="ml-auto rounded-full bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-destructive"
      title={t('people.discrepancies.openCount', 'Open: {{n}}', { n: count })}
    >
      {count}
    </span>
  );
}

/** The sidebar link of «Розбіжності» carries the number of open items this person may see. */
export function PeopleMenuBadge({ viewName }: { viewName: string }) {
  return viewName === PEOPLE_VIEWS.discrepancies ? <OpenCount /> : null;
}
