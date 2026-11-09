import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { me } from '../api/auth'
import { searchJobs, startAdvancedSearch, resumeAdvancedSearch } from '../api/search'
import { searchSession, useSearchSession } from '../state/searchSession'
import { useSearchMode } from '../hooks/useSearchMode'
import JobCard from '../components/JobCard'
import AgentRun from '../components/AgentRun'
import ActiveFilters from '../components/ActiveFilters'
import SearchHelp from '../components/SearchHelp'
import RecentQueries from '../components/RecentQueries'
import { clearSearchHistory, deleteSearchHistoryItem, getSearchHistory, HistoryItem } from '../api/history'
import type { SearchMode } from '../hooks/useSearchMode'

// A spinner and the step the search is on; each new step replaces the last.
function Progress({ status }: { status: string }) {
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', margin: '0.75rem 0', opacity: 0.75 }}>
      <span className="spinner" aria-hidden />
      <span style={{ fontSize: '0.9rem' }}>{status}…</span>
    </div>
  )
}

export default function Search() {
  const { mode, setMode } = useSearchMode()
  const navigate = useNavigate()
  const [cvPrompt, setCvPrompt] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  // The search lives outside the page (state/searchSession.ts), so it is still here after a visit elsewhere.
  const { query, results, filters, run, loading, status, error, searched } = useSearchSession()

  // The last searches, shown under the bar while it has focus; reloaded on each focus (the
  // searches save them on the server), filtered to what is typed.
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [recentOpen, setRecentOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const typed = query.trim().toLowerCase()
  const recent = history.filter(h => h.query.toLowerCase().includes(typed) && h.query.trim().toLowerCase() !== typed)
  const showRecent = recentOpen && recent.length > 0

  const loadHistory = () => getSearchHistory().then(setHistory).catch(() => {})

  // A recent query goes into the bar, not run: the user edits it or presses Search.
  function pick(q: string) {
    searchSession.setQuery(q)
    setRecentOpen(false)
    setActive(-1)
    inputRef.current?.focus()
  }

  async function removeRecent(id: string) {
    setHistory(h => h.filter(i => i.id !== id))
    setActive(-1)
    await deleteSearchHistoryItem(id).catch(loadHistory)
  }

  async function clearRecent() {
    setHistory([])
    setRecentOpen(false)
    await clearSearchHistory().catch(loadHistory)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showRecent) {
      if (e.key === 'ArrowDown' && recent.length > 0) { setRecentOpen(true); setActive(0); e.preventDefault() }
      return
    }
    if (e.key === 'ArrowDown') { setActive(a => (a + 1) % recent.length); e.preventDefault() }
    else if (e.key === 'ArrowUp') { setActive(a => (a <= 0 ? recent.length - 1 : a - 1)); e.preventDefault() }
    else if (e.key === 'Enter' && active >= 0) { pick(recent[active].query); e.preventDefault() }
    else if (e.key === 'Escape') { setRecentOpen(false); setActive(-1) }
  }

  const pending = run?.status === 'question'
  const closest = mode === 'agent' ? run?.closest ?? [] : []  // agent mode: jobs that miss a requirement, shown apart

  // Agent mode works without a CV, but matches better with one: say so, also for a stored "agent" choice.
  useEffect(() => {
    if (mode !== 'agent') return
    me().then(u => { if (!u.has_cv) setCvPrompt(true) }).catch(() => {})
  }, [])

  // Another mode clears the page: results of one mode are not shown under the other.
  const chooseMode = async (m: SearchMode) => {
    setCvPrompt(false)
    if (m !== mode) searchSession.stop()
    setMode(m)
    if (m === 'agent' && !(await me().then(u => u.has_cv).catch(() => true))) setCvPrompt(true)
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    setRecentOpen(false)
    setActive(-1)
    if (mode === 'basic') {
      await searchSession.start((signal, onStatus) => searchJobs(query, onStatus, signal),
                                r => searchSession.showResults(r.results, r.filters))
    }
    else await searchSession.start((signal, onStatus) => startAdvancedSearch(query, onStatus, signal), searchSession.showRun)
  }

  async function answer(a: string) {
    if (!run) return
    const threadId = run.thread_id
    await searchSession.continue((signal, onStatus) => resumeAdvancedSearch(threadId, a, onStatus, signal), searchSession.showRun)
  }

  return (
    <div style={{ maxWidth: 720, margin: '4vh auto', padding: '2rem' }}>
      <h2 style={{ marginBottom: '1rem' }}>Search Jobs</h2>

      <form onSubmit={handleSearch} className={`search-form${mode === 'agent' ? ' agent' : ''}`}
            style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <input ref={inputRef} className="search-input" value={query} placeholder="e.g. machine learning engineer remote" required
                 role="combobox" aria-expanded={showRecent} aria-controls="recent-searches" aria-autocomplete="list"
                 aria-activedescendant={showRecent && active >= 0 ? `recent-searches-${active}` : undefined}
                 onChange={e => { searchSession.setQuery(e.target.value); setRecentOpen(true); setActive(-1) }}
                 onFocus={() => { setRecentOpen(true); loadHistory() }}
                 onBlur={() => { setRecentOpen(false); setActive(-1) }}
                 onKeyDown={onKeyDown} />
          {showRecent && (
            <RecentQueries id="recent-searches" items={recent} active={active}
                           onPick={pick} onDelete={removeRecent} onClear={clearRecent} />
          )}
        </div>
        {/* Stop while a request runs: closing it stops the work on the server too. Two keys, so two
            elements: a reused one would be a submit button again by the end of the Stop click, and submit. */}
        {loading
          ? <button key="stop" type="button" className="search-btn stop-btn" onClick={searchSession.stop} style={{ whiteSpace: 'nowrap' }}>Stop</button>
          : <button key="search" type="submit" className="search-btn" style={{ whiteSpace: 'nowrap' }}>Search</button>}
      </form>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
        <div role="group" aria-label="Search mode" style={{ display: 'flex', border: '1px solid #333', borderRadius: 6, overflow: 'hidden' }}>
          {(['basic', 'agent'] as const).map(m => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              className={`mode-btn${mode === m && m === 'agent' ? ' agent-on' : ''}`}
              onClick={() => chooseMode(m)}
              style={{
                padding: '0.25rem 0.8rem', fontSize: '0.85rem', border: 'none', borderRadius: 0,
                background: mode === m ? '#3b82f6' : '#1a1a1a', color: '#fff', textTransform: 'capitalize',
              }}
            >
              {m === 'agent' ? '✦ agent' : m}
            </button>
          ))}
        </div>
        <button type="button" className="help-btn" aria-label="How to search" title="How to search"
                aria-haspopup="dialog" onClick={() => setHelpOpen(true)}>
          ?
        </button>
      </div>
      <SearchHelp open={helpOpen} onClose={() => setHelpOpen(false)} />

      {cvPrompt && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.75rem 1rem', marginBottom: '1rem', border: '1px solid #2a2a2a', borderRadius: 8, background: '#141414' }}>
          <span style={{ flex: 1, fontSize: '0.9rem' }}>No CV saved: the agent works from your request and past searches only. Add one to have jobs matched to your profile.</span>
          <button type="button" onClick={() => setCvPrompt(false)} style={{ fontSize: '0.85rem', padding: '0.3rem 0.8rem' }}>
            Not now
          </button>
          <button type="button" onClick={() => navigate('/cv')}
                  style={{ fontSize: '0.85rem', padding: '0.3rem 0.8rem', background: '#3b82f6', border: 'none', color: '#fff' }}>
            Add CV
          </button>
        </div>
      )}

      {error && <p style={{ color: '#f87171' }}>{error}</p>}
      {loading && <Progress status={status} />}

      {filters && !loading && <ActiveFilters filters={filters} />}

      {mode === 'agent' && (run || loading) && <AgentRun part="top" run={run} running={loading} onAnswer={answer} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {results.map(job => <JobCard key={job.id} job={job} />)}
        {searched && !pending && results.length === 0 && !closest.length && !loading && !error && (
          <p style={{ opacity: 0.4 }}>No results found.</p>
        )}
      </div>

      {closest.length > 0 && !loading && (
        <div style={{ marginTop: '1.5rem' }}>
          <h3 style={{ fontSize: '1rem', marginBottom: '0.25rem' }}>Closest jobs</h3>
          <p style={{ fontSize: '0.85rem', opacity: 0.6, marginTop: 0, marginBottom: '0.75rem' }}>
            {results.length === 0
              ? 'No job meets all your requirements. These come closest; each says what it misses.'
              : `Only ${results.length} job${results.length === 1 ? ' meets' : 's meet'} all your requirements. These come closest; each says what it misses.`}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {closest.map(job => <JobCard key={job.id} job={job} />)}
          </div>
        </div>
      )}

      {mode === 'agent' && run && <AgentRun part="searches" run={run} running={loading} onAnswer={answer} />}

    </div>
  )
}
