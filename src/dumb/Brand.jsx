import wordmark from './brand/theadoc-desktop.svg?raw';

/** The theadoc wordmark with its laptop mark, stroked in the text colour. */
export function Brand({ className = '' }) {
  return <span className={`block [&_svg]:h-6 [&_svg]:w-auto ${className}`} dangerouslySetInnerHTML={{ __html: wordmark }} />;
}
