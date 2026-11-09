// AG Grid's own texts (filter popup, overlays, row checkboxes, the hidden pager), translated
// through the catalogs under ag.<key>. The keys are AG Grid's locale keys.
export const AG_KEYS = [
  'applyFilter', 'clearFilter', 'resetFilter', 'cancelFilter', 'filterOoo', 'empty', 'equals', 'notEqual', 'contains', 'notContains',
  'startsWith', 'endsWith', 'blank', 'notBlank', 'andCondition', 'orCondition', 'noRowsToShow', 'loadingOoo',
  'ariaFilterInput', 'ariaFilteringOperator', 'ariaFilterValue', 'ariaRowSelect', 'ariaRowDeselect', 'ariaRowSelectAll', 'ariaChecked', 'ariaUnchecked',
  'ariaHeaderSelection', 'pageSizeSelectorLabel', 'ariaPageSizeSelectorLabel', 'page', 'of', 'to', 'firstPage', 'previousPage', 'nextPage', 'lastPage',
] as const;

export function agLocaleText(t: (key: string) => string): Record<string, string> {
  return Object.fromEntries(AG_KEYS.map((k) => [k, t(`ag.${k}`)]));
}
