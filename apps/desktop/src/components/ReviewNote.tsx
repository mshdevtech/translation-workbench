// What marking rows reviewed does to their QA findings, said before a bulk action.
import { reviewSummary, type Unit } from '@tw/core';
import { useMemo } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { useStore } from '../store.ts';

export function ReviewNote({ rows }: { rows: readonly Unit[] }) {
  const { t } = useI18n();
  const qa = useStore((s) => s.qa?.ctx);
  const sum = useMemo(() => (qa ? reviewSummary(rows, qa) : undefined), [rows, qa]);
  if (!sum || sum.warnings + sum.errorRows === 0) return null;
  return (
    <ul className="mt-2 list-disc space-y-1 pl-5" data-testid="review-note">
      {sum.warnings > 0 && <li>{t('review.warnings', { count: sum.warnings })}</li>}
      {sum.language > 0 && <li className="font-medium text-amber-800">{t('review.language', { count: sum.language })}</li>}
      {sum.errorRows > 0 && <li className="text-rose-800">{t('review.errors', { count: sum.errorRows })}</li>}
    </ul>
  );
}
