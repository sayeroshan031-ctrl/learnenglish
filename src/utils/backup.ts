import { db, DB_SCHEMA_VERSION } from '@/db/db';
import type { Table } from 'dexie';
import type { Flashcard, FlashcardProgress } from '@/types';
import { flashcardBaseKey, flashcardMeaningKey, stableFlashcardId, defaultFlashcardSchedule } from '@/utils/flashcards';

const BACKUP_VERSION = 2;
const APP_STORAGE_PREFIXES = ['zabanyar-', 'zaban-yar-'];
const APP_STORAGE_EXACT = new Set(['zaban-yar-store']);
const RETAIN_AUTOMATIC_BACKUPS = 5;
const PERIODIC_BACKUP_INTERVAL = 7 * 24 * 60 * 60 * 1000;

type BackupTables = {
  users: unknown[];
  lessons: unknown[];
  userProgress: unknown[];
  mistakes: unknown[];
  flashcards: unknown[];
  flashcardProgress: unknown[];
  writingChecks: unknown[];
  speakingAttempts: unknown[];
  chatHistory: unknown[];
  gamification: unknown[];
  archivedContent: unknown[];
  migrationHistory: unknown[];
};

export interface BackupData {
  version: number;
  dbSchemaVersion: number;
  contentVersion: number;
  exportedAt: string;
  tables: BackupTables;
  localStorage?: Record<string, string>;
}

export interface BackupPreview {
  version: number;
  exportedAt: string;
  legacy: boolean;
  counts: Record<string, number>;
}

function isAppStorageKey(key: string): boolean {
  return APP_STORAGE_EXACT.has(key) || APP_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function collectLocalStorage(): Record<string, string> {
  const values: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && isAppStorageKey(key)) {
        const value = localStorage.getItem(key);
        if (value !== null) values[key] = value;
      }
    }
  } catch {
    // Backup of IndexedDB remains available when localStorage is disabled.
  }
  return values;
}

async function collectBackupData(): Promise<BackupData> {
  const tables: BackupTables = {
    users: await db.users.toArray(),
    lessons: await db.lessons.toArray(),
    userProgress: await db.userProgress.toArray(),
    mistakes: await db.mistakes.toArray(),
    flashcards: await db.flashcards.toArray(),
    flashcardProgress: await db.flashcardProgress.toArray(),
    writingChecks: await db.writingChecks.toArray(),
    speakingAttempts: await db.speakingAttempts.toArray(),
    chatHistory: await db.chatHistory.toArray(),
    gamification: await db.gamification.toArray(),
    archivedContent: await db.archivedContent.toArray(),
    migrationHistory: await db.migrationHistory.toArray(),
  };

  let contentVersion = 0;
  try {
    contentVersion = Number(localStorage.getItem('zabanyar-content-version') ?? '0') || 0;
  } catch {
    // Keep the explicit unknown/zero version if localStorage is unavailable.
  }

  return {
    version: BACKUP_VERSION,
    dbSchemaVersion: DB_SCHEMA_VERSION,
    contentVersion,
    exportedAt: new Date().toISOString(),
    tables,
    localStorage: collectLocalStorage(),
  };
}

/** Keep an internal, local snapshot before risky changes and once per week. */
export async function createAutomaticBackup(reason: string): Promise<void> {
  const backup = await collectBackupData();
  await db.backups.add({
    createdAt: backup.exportedAt,
    reason,
    data: JSON.stringify(backup),
  });

  const saved = await db.backups.orderBy('createdAt').reverse().toArray();
  const expired = saved.slice(RETAIN_AUTOMATIC_BACKUPS);
  if (expired.length) {
    await db.backups.bulkDelete(expired.flatMap((item) => item.id === undefined ? [] : [item.id]));
  }
}

export async function ensurePeriodicAutomaticBackup(): Promise<void> {
  const latest = await db.backups.orderBy('createdAt').reverse().first();
  if (!latest || Date.now() - new Date(latest.createdAt).getTime() >= PERIODIC_BACKUP_INTERVAL) {
    await createAutomaticBackup('weekly-safety-snapshot');
  }
}

async function replaceTable<T>(table: Table<T, any>, rows: unknown[]): Promise<void> {
  await table.clear();
  if (rows.length) await table.bulkPut(rows as T[]);
}

function assertRecordArray(value: unknown, name: string): asserts value is Record<string, unknown>[] {
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    throw new Error(`Invalid backup: "${name}" must be an array of records.`);
  }
}

async function parseBackupFile(file: File): Promise<BackupData> {
  let parsed: any;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('فایل پشتیبان JSON معتبر نیست.');
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.tables || typeof parsed.tables !== 'object') {
    throw new Error('ساختار فایل پشتیبان معتبر نیست.');
  }
  if (![1, BACKUP_VERSION].includes(parsed.version)) {
    throw new Error('نسخهٔ این فایل پشتیبان پشتیبانی نمی‌شود.');
  }

  const rawTables = parsed.tables;
  const required = [
    'users', 'lessons', 'userProgress', 'mistakes', 'flashcards',
    'writingChecks', 'speakingAttempts', 'chatHistory', 'gamification',
  ];
  for (const name of required) assertRecordArray(rawTables[name], name);

  const legacy = parsed.version === 1 || !Array.isArray(rawTables.flashcardProgress);
  const flashcardRows = rawTables.flashcards as Record<string, unknown>[];
  let flashcards: Record<string, unknown>[];
  let flashcardProgress: Record<string, unknown>[];

  if (legacy) {
    const catalog = new Map<string, Record<string, unknown>>();
    const schedules = new Map<string, FlashcardProgress>();
    const identities = flashcardRows.map((row) => ({
      deck: typeof row.deck === 'string' ? row.deck : 'Legacy',
      word: typeof row.word === 'string' ? row.word : String(row.id ?? 'unknown'),
      pronunciation: typeof row.pronunciation === 'string' ? row.pronunciation : '',
      meaning: typeof row.meaning === 'string' ? row.meaning : '',
    }));
    const baseCounts = new Map<string, number>();
    const occurrenceCounts = new Map<string, number>();
    for (const identity of identities) {
      const key = flashcardBaseKey(identity);
      baseCounts.set(key, (baseCounts.get(key) ?? 0) + 1);
    }
    for (let index = 0; index < flashcardRows.length; index += 1) {
      const row = flashcardRows[index];
      const identity = identities[index];
      const baseKey = flashcardBaseKey(identity);
      const meaningKey = flashcardMeaningKey(identity);
      const occurrence = (occurrenceCounts.get(meaningKey) ?? 0) + 1;
      occurrenceCounts.set(meaningKey, occurrence);
      const id = stableFlashcardId(identity, occurrence, (baseCounts.get(baseKey) ?? 0) > 1);
      const content = { ...row };
      delete content.id;
      const oldUserId = content.userId;
      const oldSchedule = content.sm2;
      delete content.userId;
      delete content.sm2;
      catalog.set(id, { ...content, id });
      const userId = typeof oldUserId === 'string' && oldUserId ? oldUserId : 'guest';
      const schedule = oldSchedule && typeof oldSchedule === 'object'
        ? oldSchedule as Flashcard['sm2']
        : defaultFlashcardSchedule();
      schedules.set(`${userId}\\u0000${id}`, {
        userId,
        flashcardId: id,
        sm2: schedule ?? defaultFlashcardSchedule(),
        updatedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
      });
    }
    flashcards = [...catalog.values()];
    flashcardProgress = [...schedules.values()] as unknown as Record<string, unknown>[];
  } else {
    assertRecordArray(rawTables.flashcardProgress, 'flashcardProgress');
    flashcards = flashcardRows;
    flashcardProgress = rawTables.flashcardProgress;
  }

  const optionalTables = ['archivedContent', 'migrationHistory'];
  for (const name of optionalTables) {
    if (rawTables[name] === undefined) rawTables[name] = [];
    assertRecordArray(rawTables[name], name);
  }

  const tables: BackupTables = {
    users: rawTables.users,
    lessons: rawTables.lessons,
    userProgress: rawTables.userProgress,
    mistakes: rawTables.mistakes,
    flashcards,
    flashcardProgress,
    writingChecks: rawTables.writingChecks,
    speakingAttempts: rawTables.speakingAttempts,
    chatHistory: rawTables.chatHistory,
    gamification: rawTables.gamification,
    archivedContent: rawTables.archivedContent,
    migrationHistory: rawTables.migrationHistory,
  };

  for (const row of tables.users as Record<string, unknown>[]) {
    if (typeof row.id !== 'string') throw new Error('Invalid backup: a user record has no id.');
  }
  for (const row of tables.lessons as Record<string, unknown>[]) {
    if (typeof row.id !== 'string') throw new Error('Invalid backup: a lesson record has no id.');
  }
  for (const row of tables.userProgress as Record<string, unknown>[]) {
    if (typeof row.userId !== 'string' || typeof row.lessonId !== 'string') {
      throw new Error('Invalid backup: a lesson-progress record is incomplete.');
    }
  }
  for (const row of tables.flashcards as Record<string, unknown>[]) {
    if (typeof row.id !== 'string' || typeof row.word !== 'string' || typeof row.deck !== 'string') {
      throw new Error('Invalid backup: a flashcard record is incomplete.');
    }
  }
  for (const row of tables.flashcardProgress as Record<string, unknown>[]) {
    if (typeof row.userId !== 'string' || typeof row.flashcardId !== 'string') {
      throw new Error('Invalid backup: a flashcard-progress record is incomplete.');
    }
  }

  let localStorageData: Record<string, string> | undefined;
  if (parsed.localStorage !== undefined) {
    if (!parsed.localStorage || typeof parsed.localStorage !== 'object' || Array.isArray(parsed.localStorage)) {
      throw new Error('Invalid backup: localStorage data is malformed.');
    }
    localStorageData = {};
    for (const [key, value] of Object.entries(parsed.localStorage)) {
      if (isAppStorageKey(key) && typeof value === 'string') localStorageData[key] = value;
    }
  }

  return {
    version: BACKUP_VERSION,
    dbSchemaVersion: Number(parsed.dbSchemaVersion) || 1,
    contentVersion: Number(parsed.contentVersion) || 0,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    tables,
    localStorage: localStorageData,
  };
}

export async function previewBackup(file: File): Promise<BackupPreview> {
  const backup = await parseBackupFile(file);
  const counts: Record<string, number> = {};
  for (const [name, rows] of Object.entries(backup.tables)) counts[name] = rows.length;
  return {
    version: backup.version,
    exportedAt: backup.exportedAt,
    legacy: backup.dbSchemaVersion < DB_SCHEMA_VERSION,
    counts,
  };
}

/** Export all user and content data, including app preferences, as a portable JSON file. */
export async function exportBackup(): Promise<BackupData> {
  const backup = await collectBackupData();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `zaban-yar-backup-${backup.exportedAt.slice(0, 10)}.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return backup;
}

/** Validate first, snapshot current data, then atomically replace IndexedDB tables. */
export async function importBackup(file: File): Promise<void> {
  const backup = await parseBackupFile(file);
  await createAutomaticBackup('before-manual-restore');

  await db.transaction(
    'rw',
    [
      db.users,
      db.lessons,
      db.userProgress,
      db.mistakes,
      db.flashcards,
      db.flashcardProgress,
      db.writingChecks,
      db.speakingAttempts,
      db.chatHistory,
      db.gamification,
      db.archivedContent,
      db.migrationHistory,
    ],
    async () => {
      await replaceTable(db.users, backup.tables.users);
      await replaceTable(db.lessons, backup.tables.lessons);
      await replaceTable(db.userProgress, backup.tables.userProgress);
      await replaceTable(db.mistakes, backup.tables.mistakes);
      await replaceTable(db.flashcards, backup.tables.flashcards);
      await replaceTable(db.flashcardProgress, backup.tables.flashcardProgress);
      await replaceTable(db.writingChecks, backup.tables.writingChecks);
      await replaceTable(db.speakingAttempts, backup.tables.speakingAttempts);
      await replaceTable(db.chatHistory, backup.tables.chatHistory);
      await replaceTable(db.gamification, backup.tables.gamification);
      await replaceTable(db.archivedContent, backup.tables.archivedContent);
      await replaceTable(db.migrationHistory, backup.tables.migrationHistory);
    }
  );

  if (backup.localStorage) {
    const previous = collectLocalStorage();
    const restoredStorage = backup.localStorage;
    try {
      for (const key of Object.keys(previous)) localStorage.removeItem(key);
      for (const [key, value] of Object.entries(restoredStorage)) localStorage.setItem(key, value);
      if (!Object.prototype.hasOwnProperty.call(restoredStorage, 'zabanyar-content-version')) {
        localStorage.setItem('zabanyar-content-version', String(backup.contentVersion));
      }
    } catch {
      try {
        for (const key of Object.keys(restoredStorage)) localStorage.removeItem(key);
        for (const [key, value] of Object.entries(previous)) localStorage.setItem(key, value);
      } catch {
        // Best effort rollback of browser preferences if storage quota/permissions block writes.
      }
      throw new Error('داده‌های اصلی بازیابی شدند، اما تنظیمات محلی مرورگر بازیابی نشدند؛ صفحه را دوباره بارگذاری نکنید و فایل پشتیبان را نگه دارید.');
    }
  } else {
    // Older v1 exports did not contain localStorage; do not erase the current profile/settings.
    try {
      localStorage.setItem('zabanyar-content-version', String(backup.contentVersion));
    } catch {
      // Keep the existing browser state if localStorage is unavailable.
    }
  }
}
