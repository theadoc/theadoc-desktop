import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useRead } from '../../entities/workspace/useRead';
import { CardEditor } from './CardEditor';
import { CardText } from './CardText';
import { Practice } from './Practice';
import { decks, practiceQueue } from './schedule';

/** Flashcards: a deck filter and list beside the open card, its editor, or practice. */
export function Cards() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { revision, changed } = useOutletContext();
  const { value: data, error } = useRead('listCards', undefined, revision);
  const [deck, setDeck] = useState('');
  const cards = data?.cards ?? [];
  const shown = cards.filter((card) => !deck || card.tags?.includes(deck)).sort((a, b) => a.front.localeCompare(b.front));
  const { due, fresh } = data ? practiceQueue(data, deck) : { due: [], fresh: [] };
  const open = cards.find((card) => card.id === id);
  const back = () => navigate('/cards');

  return <main className="flex min-h-0 flex-1 bg-base-100">
    <aside className={`w-full flex-col border-base-300 md:flex md:w-80 md:shrink-0 md:border-e ${id ? 'hidden' : 'flex'}`} aria-label="Cards">
      <div className="flex flex-wrap items-center gap-2 border-b border-base-300 p-2">
        <select className="select select-sm min-w-0 flex-1" aria-label="Deck" value={deck} onChange={(event) => setDeck(event.target.value)}>
          <option value="">All cards</option>
          {decks(cards).map((tag) => <option key={tag} value={tag}>{tag}</option>)}
        </select>
        <Link to="/cards/new" className="btn btn-sm btn-square" title="New card" aria-label="New card"><Plus size={16} /></Link>
        <Link to="/cards/practice" className={`btn btn-primary btn-sm ${due.length + fresh.length ? '' : 'btn-disabled'}`}
          aria-disabled={!(due.length + fresh.length)}>Practise</Link>
        <p className="w-full text-xs text-base-content/65">{due.length} due · {fresh.length} new</p>
      </div>
      {error && <p role="alert">{error}</p>}
      {data && !shown.length && <p className="px-2 py-3 text-sm text-base-content/65">No cards yet.</p>}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.map((card) => <li key={card.id}><Link aria-current={card.id === id ? 'page' : undefined} to={`/cards/${card.id}`}
          className={`block px-3 py-2 text-sm hover:bg-base-200 ${card.id === id ? 'bg-base-300' : ''} ${card.suspended ? 'text-base-content/50' : ''}`}>
          <span className="block truncate font-medium">{card.front.replace(/^#+\s*/u, '').split('\n')[0]}</span>
          <span className="block truncate text-base-content/65">{card.back.split('\n')[0]}</span>
        </Link></li>)}
      </ul>
    </aside>
    {id && data && <div className="min-w-0 flex-1 overflow-y-auto">
      {id === 'practice' && <Practice data={data} deck={deck} onReviewed={changed} onDone={back} />}
      {id === 'new' && <CardEditor deck={deck} onSaved={(card) => { changed(); navigate(`/cards/${card.id}`); }} onCancel={back} />}
      {open && <CardEditor key={open.id} card={open} onSaved={changed} onDeleted={() => { changed(); back(); }} onCancel={back} />}
      {!open && id !== 'practice' && id !== 'new' && <p className="p-4 text-sm">This card no longer exists.</p>}
    </div>}
  </main>;
}
