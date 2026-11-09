import { useEffect, useRef } from 'react'

// What the search bar understands, in a popup the ? next to the Basic/Agent switch opens. Every
// example below is a phrase backend/search/query_parsing.py turns into a filter.
const TIPS: [string, string[]][] = [
  ['Level', ['junior', 'mid-level', 'senior', 'lead']],
  ['Work mode', ['remote', 'hybrid', 'on-site']],
  ['Contract', ['full-time', 'part-time', 'internship', 'freelance']],
  ['Place', ['in Munich', 'in Germany', 'in Austria or Switzerland']],
  ['Language', ['German-speaking', 'fluent in French']],
  ['Company', ['startup', 'no consulting', 'company based in Germany']],
  ['Posted', ['today', 'last 24 hours', 'this week', 'last 2 weeks']],
]

const chip: React.CSSProperties = {
  display: 'inline-block',
  padding: '0.1rem 0.5rem',
  margin: '0 0.35rem 0.35rem 0',
  border: '1px solid #333',
  borderRadius: 999,
  fontSize: '0.8rem',
  background: '#1a1a1a',
}

// A modal <dialog>: Esc, the close button or a click outside it closes it.
export default function SearchHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog ref={ref} className="help-dialog" aria-labelledby="search-help-title" onClose={onClose}
            onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      {/* the padding is on this wrapper, so a click on the dialog itself is a click outside */}
      <div style={{ padding: '1.25rem 1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
        <h3 id="search-help-title" style={{ margin: 0, fontSize: '1.05rem' }}>How to search</h3>
        <button type="button" onClick={onClose} aria-label="Close"
                style={{ background: 'transparent', border: 'none', fontSize: '1.2rem', padding: '0 0.3rem', color: '#aaa' }}>
          ×
        </button>
      </div>
    <div style={{ fontSize: '0.9rem' }}>
      <p style={{ margin: '0 0 0.75rem', opacity: 0.8 }}>
        Describe the job in plain words, then add any of these to narrow it down:
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: '1rem', alignItems: 'baseline' }}>
        {TIPS.map(([label, examples]) => (
          <div key={label} style={{ display: 'contents' }}>
            <span style={{ opacity: 0.5 }}>{label}</span>
            <div>{examples.map(e => <span key={e} style={chip}>{e}</span>)}</div>
          </div>
        ))}
      </div>

      <p style={{ margin: '0.75rem 0 0.25rem', opacity: 0.5 }}>For example</p>
      <code style={{ display: 'block', padding: '0.5rem 0.75rem', background: '#1a1a1a', borderRadius: 6 }}>
        senior remote machine learning engineer in Germany, this week
      </code>

      <ul style={{ margin: '0.75rem 0 0', paddingLeft: '1.1rem', opacity: 0.6 }}>
        <li>You see jobs posted in the last 3 days unless you say otherwise.</li>
        <li>Matching jobs come first, but close ones still show up. Add <b>strictly</b> to see only exact matches.</li>
      </ul>

      <p style={{ margin: '1rem 0 0', padding: '0.5rem 0.75rem', border: '1px solid #78350f', borderRadius: 6, background: '#78350f26', color: '#fbbf24' }}>
        Please don't write personal information (your name, contacts, health, …) in a search: your last 5 searches
        are saved to your account, and Agent mode sends what you write to external AI providers.
      </p>

      <p style={{ margin: '1rem 0 0.25rem', fontWeight: 600 }}>✦ Agent mode</p>
      <ul style={{ margin: 0, paddingLeft: '1.1rem', opacity: 0.6 }}>
        <li>Ask as you would ask a person: the agent reads your request, your CV and your preferences.</li>
        <li>It may ask you a question before it searches further, and it takes up to a few minutes.</li>
        <li>Jobs meeting everything you asked for come first, then the closest ones, each saying what it misses.</li>
      </ul>
    </div>
      </div>
    </dialog>
  )
}
