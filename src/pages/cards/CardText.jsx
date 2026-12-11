import Markdown from 'react-markdown';

/** A card side's Markdown, as a block. */
export function CardText({ children, className = '' }) {
  return <div className={`card-text min-w-0 wrap-anywhere ${className}`}>
    <Markdown skipHtml>{children}</Markdown>
  </div>;
}
