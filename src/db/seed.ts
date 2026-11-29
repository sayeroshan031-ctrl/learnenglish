import { db } from './db';
import { createAutomaticBackup, ensurePeriodicAutomaticBackup } from '@/utils/backup';
import { flashcardBaseKey, flashcardMeaningKey, stableFlashcardId } from '@/utils/flashcards';
import type { ArchivedContent, Flashcard } from '@/types';
import { zeroLessons } from '@/data/zeroLessons';
import { a1Lessons } from '@/data/a1Lessons';
import { a1Lessons2 } from '@/data/a1Lessons2';
import { a1Lessons3 } from '@/data/a1Lessons3';
import { a1Lessons4 } from '@/data/a1Lessons4';
import { a2LessonsA } from '@/data/a2LessonsA';
import { a2LessonsB } from '@/data/a2LessonsB';
import { b1LessonsA } from '@/data/b1LessonsA';
import { b1LessonsB } from '@/data/b1LessonsB';
import { b2LessonsA } from '@/data/b2LessonsA';
import { b2LessonsB } from '@/data/b2LessonsB';
import { zeroFlashcards } from '@/data/zeroFlashcards';
import { a1Flashcards } from '@/data/a1Flashcards';
import { a1Flashcards2 } from '@/data/a1Flashcards2';
import { a1Flashcards3 } from '@/data/a1Flashcards3';
import { a1Flashcards4 } from '@/data/a1Flashcards4';
import { a2FlashcardsA } from '@/data/a2FlashcardsA';
import { a2FlashcardsB } from '@/data/a2FlashcardsB';
import { b1FlashcardsA } from '@/data/b1FlashcardsA';
import { b1FlashcardsB } from '@/data/b1FlashcardsB';
import { b2FlashcardsA } from '@/data/b2FlashcardsA';
import { b2FlashcardsB } from '@/data/b2FlashcardsB';

/** Content pack version is independent from the Dexie schema version. */
export const CONTENT_VERSION = 9;
const VERSION_KEY = 'zabanyar-content-version';

function storedVersion(): number {
  try {
    return Number(localStorage.getItem(VERSION_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

let seedTask: Promise<void> | null = null;

async function seedOnce(): Promise<void> {
  const lessons = [
    ...zeroLessons,
    ...a1Lessons,
    ...a1Lessons2,
    ...a1Lessons3,
    ...a1Lessons4,
    ...a2LessonsA,
    ...a2LessonsB,
    ...b1LessonsA,
    ...b1LessonsB,
    ...b2LessonsA,
    ...b2LessonsB,
  ];

  const cardPacks = [
    ...zeroFlashcards,
    ...a1Flashcards,
    ...a1Flashcards2,
    ...a1Flashcards3,
    ...a1Flashcards4,
    ...a2FlashcardsA,
    ...a2FlashcardsB,
    ...b1FlashcardsA,
    ...b1FlashcardsB,
    ...b2FlashcardsA,
    ...b2FlashcardsB,
  ];

  const baseCounts = new Map<string, number>();
  const occurrenceCounts = new Map<string, number>();
  for (const card of cardPacks) {
    const baseKey = flashcardBaseKey(card);
    baseCounts.set(baseKey, (baseCounts.get(baseKey) ?? 0) + 1);
  }

  const flashcards: Flashcard[] = cardPacks.map((card) => {
    const baseKey = flashcardBaseKey(card);
    const meaningKey = flashcardMeaningKey(card);
    const occurrence = (occurrenceCounts.get(meaningKey) ?? 0) + 1;
    occurrenceCounts.set(meaningKey, occurrence);
    const content: Record<string, unknown> = { ...card };
    delete content.id;
    delete content.userId;
    delete content.sm2;
    const identity = content as { deck: string; word: string; pronunciation?: string; meaning?: string };
    return {
      ...content,
      id: stableFlashcardId(identity, occurrence, (baseCounts.get(baseKey) ?? 0) > 1),
    } as Flashcard;
  });

  const [lessonCount, cardCount] = await Promise.all([
    db.lessons.count(),
    db.flashcards.count(),
  ]);
  const currentVersion = storedVersion();
  const needsSeed = currentVersion < CONTENT_VERSION || lessonCount === 0 || cardCount === 0;

  if (needsSeed && (lessonCount > 0 || cardCount > 0)) {
    await createAutomaticBackup('before-content-update');
  }

  if (needsSeed) {
    const [oldLessons, oldCards] = await Promise.all([
      db.lessons.toArray(),
      db.flashcards.toArray(),
    ]);
    const nextLessonById = new Map(lessons.map((item) => [item.id, item]));
    const nextCardById = new Map(flashcards.map((item) => [item.id, item]));

    const archived: ArchivedContent[] = [];
    const archivedAt = new Date().toISOString();

    for (const old of oldLessons) {
      const next = nextLessonById.get(old.id);
      if (!next || JSON.stringify(old) !== JSON.stringify(next)) {
        archived.push({
          contentType: 'lesson',
          contentId: old.id,
          content: old,
          archivedAt,
          contentVersion: CONTENT_VERSION,
          reason: next ? 'lesson-content-revised' : 'lesson-removed-from-current-pack',
        });
      }
    }

    for (const old of oldCards) {
      const next = nextCardById.get(old.id);
      const oldContent: Record<string, unknown> = { ...old };
      delete oldContent.id;
      delete oldContent.userId;
      delete oldContent.sm2;
      const nextContent: Record<string, unknown> | undefined = next ? { ...next } : undefined;
      if (nextContent) {
        delete nextContent.id;
        delete nextContent.userId;
        delete nextContent.sm2;
      }
      if (!next || JSON.stringify(oldContent) !== JSON.stringify(nextContent)) {
        archived.push({
          contentType: 'flashcard',
          contentId: old.id,
          content: old,
          archivedAt,
          contentVersion: CONTENT_VERSION,
          reason: next ? 'flashcard-content-revised' : 'flashcard-removed-from-current-pack',
        });
      }
    }

    const nextLessonIds = new Set(lessons.map((item) => item.id));
    const nextCardIds = new Set(flashcards.map((item) => item.id));

    await db.transaction('rw', db.lessons, db.flashcards, db.archivedContent, async () => {
      if (archived.length) await db.archivedContent.bulkAdd(archived);
      await db.lessons.bulkPut(lessons);
      await db.flashcards.bulkPut(flashcards);
      const removedLessons = oldLessons.filter((item) => !nextLessonIds.has(item.id)).map((item) => item.id);
      const removedCards = oldCards.filter((item) => !nextCardIds.has(item.id)).map((item) => item.id);
      if (removedLessons.length) await db.lessons.bulkDelete(removedLessons);
      if (removedCards.length) await db.flashcards.bulkDelete(removedCards);
    });

    try {
      localStorage.setItem(VERSION_KEY, String(CONTENT_VERSION));
    } catch {
      // If localStorage is unavailable, the next launch safely repeats idempotent upserts.
    }
  }

  await ensurePeriodicAutomaticBackup();
}

/** Idempotent and serialized; React StrictMode cannot start overlapping seed runs. */
export function seedDatabase(): Promise<void> {
  if (!seedTask) {
    seedTask = seedOnce().catch((error) => {
      seedTask = null;
      throw error;
    });
  }
  return seedTask;
}
