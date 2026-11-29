import type { FlashcardProgress, FlashcardSchedule } from '@/types';

function normalize(value: string): string {
  return value.trim().normalize('NFKC').toLocaleLowerCase('en-US');
}

export function flashcardBaseKey(card: {
  deck: string;
  word: string;
  pronunciation?: string;
}): string {
  return [
    normalize(card.deck),
    normalize(card.word),
    normalize(card.pronunciation ?? ''),
  ].join('\\u0000');
}

export function flashcardMeaningKey(card: {
  deck: string;
  word: string;
  pronunciation?: string;
  meaning?: string;
}): string {
  return `${flashcardBaseKey(card)}\\u0000${normalize(card.meaning ?? '')}`;
}

/** Stable across content edits; disambiguates same-word cards only when needed. */
export function stableFlashcardId(
  card: { deck: string; word: string; pronunciation?: string; meaning?: string },
  occurrence = 1,
  disambiguate = false
): string {
  const base = [
    encodeURIComponent(card.deck.trim().normalize('NFKC')),
    encodeURIComponent(card.word.trim().normalize('NFKC').toLocaleLowerCase('en-US')),
    encodeURIComponent((card.pronunciation ?? '').trim().normalize('NFKC').toLocaleLowerCase('en-US')),
  ].join(':');
  if (!disambiguate) return `fc:${base}`;
  const meaning = encodeURIComponent(normalize(card.meaning ?? ''));
  return `fc:${base}:meaning:${meaning}:copy:${occurrence}`;
}

export function defaultFlashcardSchedule(now = new Date()): FlashcardSchedule {
  return {
    easeFactor: 2.5,
    interval: 0,
    repetition: 0,
    nextReviewAt: now.toISOString(),
  };
}

export function makeFlashcardProgress(
  userId: string,
  flashcardId: string,
  schedule: FlashcardSchedule = defaultFlashcardSchedule(),
  updatedAt = new Date().toISOString()
): FlashcardProgress {
  return { userId, flashcardId, sm2: schedule, updatedAt };
}
