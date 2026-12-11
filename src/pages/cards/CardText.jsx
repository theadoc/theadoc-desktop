import { Image } from 'lucide-react';
import Markdown from 'react-markdown';

/** A card side's Markdown, as a block. */
export function CardText({ children, className = '' }) {
  return <div className={`card-text min-w-0 wrap-anywhere ${className}`}>
    <Markdown skipHtml>{children}</Markdown>
  </div>;
}

/**
 * One side of a card: its image, then its Markdown. This app doesn't hold
 * card image bytes yet, so an image shows as a marker.
 */
export function CardSide({ card, side, className = '' }) {
  return <div className={`flex flex-col gap-2 ${className}`}>
    {card[`${side}Image`] && <ImageMarker />}
    {card[side] && <CardText>{card[side]}</CardText>}
  </div>;
}

export function ImageMarker() {
  return <span className="inline-flex items-center gap-1 text-sm text-base-content/65"><Image size={16} aria-hidden="true" /> Image (not shown in this app yet)</span>;
}

/** A side's first line, for lists. */
export const sideLine = (card, side) => (card[side] ?? '').replace(/^#+\s*/u, '').split('\n')[0] || (card[`${side}Image`] ? '🖼 Image' : '');
