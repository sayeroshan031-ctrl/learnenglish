import Dexie, { Table } from 'dexie';
import type {
  User,
  Lesson,
  UserProgress,
  Mistake,
  Flashcard,
  FlashcardProgress,
  WritingCheck,
  SpeakingAttempt,
  ChatHistory,
  Gamification,
  ArchivedContent,
} from '@/types';
import { flashcardBaseKey, flashcardMeaningKey, stableFlashcardId } from '@/utils/flashcards';

export const DB_SCHEMA_VERSION = 2;

export interface StoredAutomaticBackup {
  id?: number;
  createdAt: string;
  reason: string;
  data: string;
}

export interface MigrationRecord {
  id?: number;
  fromVersion: number;
  toVersion: number;
  appliedAt: string;
}

function captureAppStorage(): Record<string, string> {
  const values: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && (key === 'zaban-yar-store' || key.startsWith('zabanyar-') || key.startsWith('zaban-yar-'))) {
        const value = localStorage.getItem(key);
        if (value !== null) values[key] = value;
      }
    }
  } catch {
    // IndexedDB migration must still complete if localStorage is unavailable.
  }
  return values;
}

class ZabanYarDatabase extends Dexie {
  users!: Table<User>;
  lessons!: Table<Lesson>;
  userProgress!: Table<UserProgress>;
  mistakes!: Table<Mistake>;
  flashcards!: Table<Flashcard>;
  flashcardProgress!: Table<FlashcardProgress, [string, string]>;
  writingChecks!: Table<WritingCheck>;
  speakingAttempts!: Table<SpeakingAttempt>;
  chatHistory!: Table<ChatHistory>;
  gamification!: Table<Gamification>;
  archivedContent!: Table<ArchivedContent, number>;
  backups!: Table<StoredAutomaticBackup, number>;
  migrationHistory!: Table<MigrationRecord, number>;

  constructor() {
    super('ZabanYarDB');

    this.version(1).stores({
      users: 'id, email',
      lessons: 'id, module, cefrLevel, order, *tags',
      userProgress: '[userId+lessonId], userId, lessonId, status',
      mistakes: 'id, userId, lessonId, type, subType, isResolved, weight',
      flashcards: 'id, userId, deck, [userId+deck]',
      writingChecks: 'id, userId, createdAt',
      speakingAttempts: 'id, userId, questionId',
      chatHistory: 'id, userId, scenario',
      gamification: 'userId',
    });

    this.version(2)
      .stores({
        users: 'id, email',
        lessons: 'id, module, cefrLevel, order, *tags',
        userProgress: '[userId+lessonId], userId, lessonId, status',
        mistakes: 'id, userId, lessonId, type, subType, isResolved, weight',
        flashcards: 'id, deck, word',
        flashcardProgress: '[userId+flashcardId], userId, flashcardId, nextReviewAt',
        writingChecks: 'id, userId, createdAt',
        speakingAttempts: 'id, userId, questionId',
        chatHistory: 'id, userId, scenario',
        gamification: 'userId',
        archivedContent: '++id, contentType, contentId, archivedAt, contentVersion, [contentType+contentId]',
        backups: '++id, createdAt, reason',
        migrationHistory: '++id, fromVersion, toVersion, appliedAt',
      })
      .upgrade(async (tx) => {
        const tableNames = [
          'users',
          'lessons',
          'userProgress',
          'mistakes',
          'flashcards',
          'writingChecks',
          'speakingAttempts',
          'chatHistory',
          'gamification',
        ];

        const legacyTables: Record<string, unknown[]> = {};
        for (const name of tableNames) {
          legacyTables[name] = await tx.table(name).toArray();
        }

        // Preserve a complete pre-migration snapshot before transforming any rows.
        const createdAt = new Date().toISOString();
        await tx.table('backups').add({
          createdAt,
          reason: 'before-db-schema-v2-migration',
          data: JSON.stringify({
            version: 1,
            dbSchemaVersion: 1,
            exportedAt: createdAt,
            tables: legacyTables,
            localStorage: captureAppStorage(),
          }),
        });

        const legacyCards = legacyTables.flashcards as Array<Record<string, unknown>>;
        const catalog = new Map<string, Record<string, unknown>>();
        const progress = new Map<string, Record<string, unknown>>();
        const baseCounts = new Map<string, number>();
        const occurrenceCounts = new Map<string, number>();

        for (const legacy of legacyCards) {
          const identity = {
            deck: typeof legacy.deck === 'string' ? legacy.deck : 'Legacy',
            word: typeof legacy.word === 'string' ? legacy.word : String(legacy.id ?? 'unknown'),
            pronunciation: typeof legacy.pronunciation === 'string' ? legacy.pronunciation : '',
            meaning: typeof legacy.meaning === 'string' ? legacy.meaning : '',
          };
          const baseKey = flashcardBaseKey(identity);
          baseCounts.set(baseKey, (baseCounts.get(baseKey) ?? 0) + 1);
        }

        for (const legacy of legacyCards) {
          const identity = {
            deck: typeof legacy.deck === 'string' ? legacy.deck : 'Legacy',
            word: typeof legacy.word === 'string' ? legacy.word : String(legacy.id ?? 'unknown'),
            pronunciation: typeof legacy.pronunciation === 'string' ? legacy.pronunciation : '',
            meaning: typeof legacy.meaning === 'string' ? legacy.meaning : '',
          };
          const baseKey = flashcardBaseKey(identity);
          const meaningKey = flashcardMeaningKey(identity);
          const occurrence = (occurrenceCounts.get(meaningKey) ?? 0) + 1;
          occurrenceCounts.set(meaningKey, occurrence);
          const flashcardId = stableFlashcardId(identity, occurrence, (baseCounts.get(baseKey) ?? 0) > 1);

          const content = { ...legacy };
          delete content.id;
          delete content.userId;
          delete content.sm2;
          catalog.set(flashcardId, { ...content, id: flashcardId });

          const userId = typeof legacy.userId === 'string' && legacy.userId ? legacy.userId : 'guest';
          const legacySchedule = legacy.sm2;
          const schedule = legacySchedule && typeof legacySchedule === 'object'
            ? legacySchedule as Record<string, unknown>
            : { easeFactor: 2.5, interval: 0, repetition: 0, nextReviewAt: createdAt };
          const key = `${userId}\\u0000${flashcardId}`;
          progress.set(key, {
            userId,
            flashcardId,
            sm2: schedule,
            updatedAt: createdAt,
          });
        }

        await tx.table('flashcards').clear();
        if (catalog.size) await tx.table('flashcards').bulkPut([...catalog.values()]);
        if (progress.size) await tx.table('flashcardProgress').bulkPut([...progress.values()]);

        await tx.table('migrationHistory').add({
          fromVersion: 1,
          toVersion: 2,
          appliedAt: createdAt,
        });
      });
  }
}

export const db = new ZabanYarDatabase();
