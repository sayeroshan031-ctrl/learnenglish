import type { FlashcardProgress, FlashcardSchedule } from '@/types';

export function stableFlashcardId(card: {
  deck: string;
  word: string;
  pronunciation?: string;
}): string {
  const deck = card.deck.trim().normalize('NFKC');
  const word = card.word.trim().normalize('NFKC').toLocaleLowerCase('en-US');
  const pronunciation = (card.pronunciation ?? '').trim().normalize('NFKC').toLocaleLowerCase('en-US');
  return `fc:${encodeURIComponent(deck)}:${encodeURIComponent(word)}:${encodeURIComponent(pronunciation)}`;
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
