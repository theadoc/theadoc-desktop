import { queue, schedule } from 'theadoc/srs/cards';

/**
 * What to practise now from the store's cards and their learning events,
 * with theadoc's shared FSRS replay, so a card is due at the same time in
 * every app. With `tag`, only that deck.
 */
export function practiceQueue({ cards, events }, tag, now = new Date()) {
  return queue(cards, schedule(events, new Set(cards.map((card) => card.id))), now, tag || undefined);
}

/** Decks are tags, in display order. */
export const decks = (cards) => [...new Set(cards.flatMap((card) => card.tags ?? []))].sort((a, b) => a.localeCompare(b));
