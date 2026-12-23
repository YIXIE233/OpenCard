import { publishAppOutput } from './appOutput';

export type CatalogWarning = {
  path: string;
  reason: string;
};

export type CatalogWarningTranslate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

export interface CatalogWarningReportOptions {
  warnings: readonly CatalogWarning[];
  /** Immediate summary copy key; receives {count}. */
  summaryKey: string;
  /** Per-entry output copy key; receives {name}. */
  itemKey: string;
  translate: CatalogWarningTranslate;
  /** Host notification sink (titlebar notice in the shell). */
  onNotify?: (message: string) => void;
  /** Host output sink; defaults to the shared app output buffer. */
  publish?: (entry: { severity: 'warning'; message: string; detail: string }) => void;
}

const reportedWarningKeys = new Set<string>();

function entryNameFromPath(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * Reports unusable catalog entries to two user-visible channels: a summary
 * notification plus one output entry per fresh warning. Each distinct
 * warning is reported only once for the lifetime of the app.
 */
export function reportCatalogWarnings(options: CatalogWarningReportOptions): number {
  const { warnings, summaryKey, itemKey, translate, onNotify, publish } = options;
  const fresh = warnings.filter(w => !reportedWarningKeys.has(w.path + '\u0000' + w.reason));
  if (fresh.length === 0) return 0;
  const emit = publish ?? publishAppOutput;
  for (const warning of fresh) {
    reportedWarningKeys.add(warning.path + '\u0000' + warning.reason);
    emit({
      severity: 'warning',
      message: translate(itemKey, { name: entryNameFromPath(warning.path) }),
      detail: warning.path + ': ' + warning.reason,
    });
  }
  onNotify?.(translate(summaryKey, { count: fresh.length }));
  return fresh.length;
}

/** Test/maintenance hook: forget which warnings were already reported. */
export function resetCatalogWarningReporter(): void {
  reportedWarningKeys.clear();
}
