import { HistoryItem } from '../api/history'

interface Props {
  id: string                          // the listbox id, for the input's aria-controls
  items: HistoryItem[]                // already filtered to what the user is typing
  active: number                      // the option the arrow keys are on, -1 for none
  onPick: (query: string) => void     // writes the query in the bar; the user runs it with Search
  onDelete: (id: string) => void
  onClear: () => void
}

// The last searches, under the search bar while it has focus. mousedown is prevented everywhere,
// so a click does not blur the input (which would close the list before the click lands).
export default function RecentQueries({ id, items, active, onPick, onDelete, onClear }: Props) {
  return (
    <div className="recent-queries" onMouseDown={e => e.preventDefault()}>
      <div className="recent-queries-head">
        <span>Recent searches</span>
        <button type="button" className="recent-queries-clear" onClick={onClear}>Clear history</button>
      </div>
      <ul id={id} role="listbox" aria-label="Recent searches" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {items.map((item, i) => (
          <li key={item.id} id={`${id}-${i}`} role="option" aria-selected={i === active}
              className={`recent-query${i === active ? ' active' : ''}`} onClick={() => onPick(item.query)}>
            <span className="recent-query-text" title={item.query}>{item.query}</span>
            <button type="button" className="recent-query-del" aria-label={`Remove "${item.query}" from recent searches`}
                    title="Remove" onClick={e => { e.stopPropagation(); onDelete(item.id) }}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
