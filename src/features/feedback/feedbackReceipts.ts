import type { FeedbackKind, FeedbackSubmission } from './feedback';
import {
  isFeedbackKind,
  isFeedbackStatus,
} from './feedback';
import type {
  FeedbackStatus,
  FeedbackStatusResult,
  FeedbackSubmitResult,
} from './feedback';

export const FEEDBACK_MINUTE_MS = 60_000;
export const FEEDBACK_INITIAL_REFRESH_DELAY_MS = 30 * FEEDBACK_MINUTE_MS;
export const FEEDBACK_RECEIVED_REFRESH_DELAY_MS = 6 * 60 * FEEDBACK_MINUTE_MS;
export const FEEDBACK_ANSWERED_REFRESH_DELAY_MS = 24 * 60 * FEEDBACK_MINUTE_MS;
export const FEEDBACK_FAILURE_BASE_DELAY_MS = 15 * FEEDBACK_MINUTE_MS;
export const FEEDBACK_MAX_FAILURE_DELAY_MS = 60 * FEEDBACK_MINUTE_MS;

export interface FeedbackReceiptRecord {
  reportId: string;
  receiptToken: string;
  kind: FeedbackKind;
  summary: string;
  submittedAt: string;
  status: FeedbackStatus;
  updatedAt: string;
  officialResponse?: { text: string; updatedAt: string };
  readResponseUpdatedAt?: string;
  lastSyncedAt?: string;
  nextCheckAt?: string;
  failureCount?: number;
}

export interface FeedbackReceiptsDocument {
  schemaVersion: 1;
  records: FeedbackReceiptRecord[];
}

/** Host-owned persistence for the receipts receiptFile (key-value or file). */
export interface FeedbackReceiptPersistence {
  load(): Promise<unknown>;
  save(receiptFile: FeedbackReceiptsDocument): Promise<void>;
}

function cloneJson<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export class MemoryFeedbackReceiptPersistence implements FeedbackReceiptPersistence {
  private value: unknown;

  constructor(initial: unknown = null) {
    this.value = initial;
  }

  async load(): Promise<unknown> {
    return cloneJson(this.value);
  }

  async save(receiptFile: FeedbackReceiptsDocument): Promise<void> {
    this.value = cloneJson(receiptFile);
  }
}

export function feedbackSummary(message: string): string {
  const firstLine = message.split('\n').find(line => line.trim())?.trim();
  return (firstLine || message.trim()).slice(0, 160);
}

/** Next refresh instant: base + jittered delay, capped at the maximum delay. */
export function scheduleFeedbackCheck(
  baseTime: string,
  delayMs: number,
  random: () => number = Math.random,
  maximumDelayMs = Number.POSITIVE_INFINITY,
): string {
  const baseTimestamp = Date.parse(baseTime);
  const jitteredDelay = Math.min(delayMs * (0.8 + random() * 0.4), maximumDelayMs);
  const base = Number.isNaN(baseTimestamp) ? Date.now() : baseTimestamp;
  return new Date(base + jitteredDelay).toISOString();
}

export function createReceiptRecord(
  submission: FeedbackSubmission,
  result: FeedbackSubmitResult,
  random: () => number = Math.random,
): FeedbackReceiptRecord {
  return {
    reportId: result.reportId,
    receiptToken: result.receiptToken,
    kind: submission.kind,
    summary: feedbackSummary(submission.message),
    submittedAt: result.submittedAt,
    status: result.status,
    updatedAt: result.submittedAt,
    nextCheckAt: scheduleFeedbackCheck(
      result.submittedAt,
      FEEDBACK_INITIAL_REFRESH_DELAY_MS,
      random,
    ),
  };
}

export function applyFeedbackStatus(
  record: FeedbackReceiptRecord,
  result: FeedbackStatusResult,
  syncedAt: string,
  random: () => number = Math.random,
): FeedbackReceiptRecord {
  const next: FeedbackReceiptRecord = {
    ...record,
    status: result.status,
    updatedAt: result.updatedAt,
    lastSyncedAt: syncedAt,
    failureCount: 0,
  };
  if (result.status === 'closed') {
    delete next.nextCheckAt;
  } else {
    const delay = result.status === 'answered'
      ? FEEDBACK_ANSWERED_REFRESH_DELAY_MS
      : FEEDBACK_RECEIVED_REFRESH_DELAY_MS;
    next.nextCheckAt = scheduleFeedbackCheck(syncedAt, delay, random);
  }
  if (result.officialResponse) next.officialResponse = { ...result.officialResponse };
  else delete next.officialResponse;
  return next;
}

export function applyFeedbackRefreshFailure(
  record: FeedbackReceiptRecord,
  failedAt: string,
  random: () => number = Math.random,
): FeedbackReceiptRecord {
  if (record.status === 'closed') return record;
  const failureCount = (record.failureCount ?? 0) + 1;
  const delay = Math.min(
    FEEDBACK_FAILURE_BASE_DELAY_MS * 2 ** (failureCount - 1),
    FEEDBACK_MAX_FAILURE_DELAY_MS,
  );
  return {
    ...record,
    failureCount,
    nextCheckAt: scheduleFeedbackCheck(failedAt, delay, random, FEEDBACK_MAX_FAILURE_DELAY_MS),
  };
}

export function markFeedbackResponseRead(
  record: FeedbackReceiptRecord,
  responseUpdatedAt: string,
): FeedbackReceiptRecord {
  if (record.officialResponse?.updatedAt !== responseUpdatedAt) return record;
  return { ...record, readResponseUpdatedAt: responseUpdatedAt };
}

export function isReceiptUnread(record: FeedbackReceiptRecord): boolean {
  return Boolean(record.officialResponse)
    && record.readResponseUpdatedAt !== record.officialResponse?.updatedAt;
}

export function countUnreadReceipts(records: readonly FeedbackReceiptRecord[]): number {
  return records.filter(isReceiptUnread).length;
}

/** Records due for a status refresh at `nowIso`, earliest check first. */
export function dueReceipts(
  records: readonly FeedbackReceiptRecord[],
  nowIso: string,
): FeedbackReceiptRecord[] {
  return records
    .filter(record => record.status !== 'closed'
      && record.nextCheckAt !== undefined
      && record.nextCheckAt <= nowIso)
    .sort((a, b) => (a.nextCheckAt ?? '').localeCompare(b.nextCheckAt ?? ''));
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseReceiptRecord(value: unknown): FeedbackReceiptRecord | null {
  if (!isRecordValue(value) || !isFeedbackKind(value.kind) || !isFeedbackStatus(value.status)) {
    return null;
  }
  const required = ['reportId', 'receiptToken', 'summary', 'submittedAt', 'updatedAt'] as const;
  if (required.some(field => typeof value[field] !== 'string')) return null;
  let officialResponse: FeedbackReceiptRecord['officialResponse'];
  if (value.officialResponse !== undefined) {
    if (
      !isRecordValue(value.officialResponse)
      || typeof value.officialResponse.text !== 'string'
      || typeof value.officialResponse.updatedAt !== 'string'
    ) {
      return null;
    }
    officialResponse = {
      text: value.officialResponse.text,
      updatedAt: value.officialResponse.updatedAt,
    };
  }
  return {
    reportId: value.reportId as string,
    receiptToken: value.receiptToken as string,
    kind: value.kind,
    summary: value.summary as string,
    submittedAt: value.submittedAt as string,
    status: value.status,
    updatedAt: value.updatedAt as string,
    ...(officialResponse ? { officialResponse } : {}),
    ...(typeof value.readResponseUpdatedAt === 'string'
      ? { readResponseUpdatedAt: value.readResponseUpdatedAt }
      : {}),
    ...(typeof value.lastSyncedAt === 'string' ? { lastSyncedAt: value.lastSyncedAt } : {}),
    ...(typeof value.nextCheckAt === 'string' ? { nextCheckAt: value.nextCheckAt } : {}),
    ...(typeof value.failureCount === 'number'
      && Number.isInteger(value.failureCount)
      && value.failureCount >= 0
      ? { failureCount: value.failureCount }
      : {}),
  };
}

export function parseFeedbackReceiptsDocument(value: unknown): FeedbackReceiptsDocument {
  if (!isRecordValue(value) || value.schemaVersion !== 1 || !Array.isArray(value.records)) {
    return { schemaVersion: 1, records: [] };
  }
  return {
    schemaVersion: 1,
    records: value.records
      .map(parseReceiptRecord)
      .filter((record): record is FeedbackReceiptRecord => record !== null),
  };
}

/**
 * Serialized receipt store over host persistence. Writes are enqueued so
 * concurrent add/refresh/remove calls cannot interleave. No timers: the
 * shell polls using nextCheckAt / dueReceipts.
 */
export class FeedbackReceiptStore {
  private documentPromise: Promise<FeedbackReceiptsDocument> | null = null;
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly persistence: FeedbackReceiptPersistence) {}

  async list(): Promise<FeedbackReceiptRecord[]> {
    return cloneJson((await this.getDocument()).records);
  }

  async add(submission: FeedbackSubmission, result: FeedbackSubmitResult): Promise<void> {
    await this.enqueue(receiptFile => {
      const record = createReceiptRecord(submission, result);
      const existingIndex = receiptFile.records.findIndex(item => item.reportId === record.reportId);
      if (existingIndex >= 0) receiptFile.records.splice(existingIndex, 1);
      receiptFile.records.unshift(record);
    });
  }

  async applyStatus(result: FeedbackStatusResult, syncedAt?: string): Promise<void> {
    await this.applyStatuses([result], syncedAt);
  }

  async applyStatuses(
    results: FeedbackStatusResult[],
    syncedAt: string = new Date().toISOString(),
    random: () => number = Math.random,
  ): Promise<void> {
    await this.enqueue(receiptFile => {
      for (const result of results) {
        const index = receiptFile.records.findIndex(item => item.reportId === result.reportId);
        if (index < 0) continue;
        const current = receiptFile.records[index];
        if (current) receiptFile.records[index] = applyFeedbackStatus(current, result, syncedAt, random);
      }
    });
  }

  async markRefreshFailed(
    reportIds: readonly string[],
    failedAt: string = new Date().toISOString(),
    random: () => number = Math.random,
  ): Promise<void> {
    const reportIdSet = new Set(reportIds);
    await this.enqueue(receiptFile => {
      receiptFile.records = receiptFile.records.map(record =>
        reportIdSet.has(record.reportId)
          ? applyFeedbackRefreshFailure(record, failedAt, random)
          : record);
    });
  }

  async markResponseRead(reportId: string, responseUpdatedAt: string): Promise<void> {
    await this.enqueue(receiptFile => {
      const index = receiptFile.records.findIndex(item => item.reportId === reportId);
      const current = receiptFile.records[index];
      if (index >= 0 && current) {
        receiptFile.records[index] = markFeedbackResponseRead(current, responseUpdatedAt);
      }
    });
  }

  async remove(reportId: string): Promise<void> {
    await this.enqueue(receiptFile => {
      receiptFile.records = receiptFile.records.filter(item => item.reportId !== reportId);
    });
  }

  private getDocument(): Promise<FeedbackReceiptsDocument> {
    this.documentPromise ??= this.persistence.load().then(parseFeedbackReceiptsDocument);
    return this.documentPromise;
  }

  private async enqueue(
    update: (receiptFile: FeedbackReceiptsDocument) => void,
  ): Promise<void> {
    const write = this.pendingWrite.then(async () => {
      const receiptFile = await this.getDocument();
      update(receiptFile);
      await this.persistence.save(receiptFile);
    });
    this.pendingWrite = write.catch(() => undefined);
    await write;
  }
}

export function createFeedbackReceiptStore(
  persistence: FeedbackReceiptPersistence,
): FeedbackReceiptStore {
  return new FeedbackReceiptStore(persistence);
}
