import { useSyncExternalStore } from 'react'
import axios from 'axios'
import { AdvancedResponse, Job, ActiveFilters } from '../api/search'

// The last search and its results, kept in memory outside the Search page: leaving it (a job,
// the CV page) and coming back shows them again, and a search still running goes on and lands
// here. A new search, Stop, a mode switch, logout or a page reload clears it; nothing is saved.
export interface SearchSession {
  query: string
  results: Job[]
  filters: ActiveFilters | null  // what the last answer filtered on
  run: AdvancedResponse | null   // agent mode: the run (brief, question, searches, closest jobs)
  loading: boolean
  status: string                 // the step the running request is on
  error: string
  searched: boolean
}

const EMPTY: SearchSession = {
  query: '', results: [], filters: null, run: null, loading: false, status: '', error: '', searched: false,
}

let state = EMPTY
let abort: AbortController | null = null
const listeners = new Set<() => void>()

function set(patch: Partial<SearchSession>) {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

// Runs one request; a newer one (or Stop) aborts it, and a response or error from a request
// that is no longer current is dropped.
async function track<T>(fetch: (signal: AbortSignal, onStatus: (s: string) => void) => Promise<T>,
                        apply: (data: T) => void) {
  abort?.abort()
  const ctrl = new AbortController()
  abort = ctrl
  set({ error: '', status: 'Starting', loading: true })
  try {
    const data = await fetch(ctrl.signal, s => { if (abort === ctrl) set({ status: s }) })
    if (abort === ctrl) apply(data)
  } catch (err: any) {
    if (abort !== ctrl || ctrl.signal.aborted || axios.isCancel(err)) return
    set({ error: err.response?.data?.detail || 'Search failed' })
  } finally {
    if (abort === ctrl) set({ loading: false })
  }
}

export const searchSession = {
  setQuery: (query: string) => set({ query }),

  // A new search: the previous results go at once.
  start<T>(fetch: (signal: AbortSignal, onStatus: (s: string) => void) => Promise<T>, apply: (data: T) => void) {
    set({ results: [], filters: null, run: null, searched: true })
    return track(fetch, apply)
  },

  // Answering an agent question: the run's results stay until the answer's arrive.
  continue: track,

  showResults: (results: Job[], filters: ActiveFilters | null) => set({ results, filters }),
  showRun: (run: AdvancedResponse) => set({ run, results: run.results, filters: run.filters }),

  // Aborts the running request and clears the results, as before the search (the query stays);
  // the server stops the work, and an agent run deletes its thread.
  stop() {
    abort?.abort()
    abort = null
    set({ ...EMPTY, query: state.query })
  },

  // Logout or login: nothing of the previous account's search stays.
  reset() {
    abort?.abort()
    abort = null
    set(EMPTY)
  },
}

export function useSearchSession(): SearchSession {
  return useSyncExternalStore(subscribe, () => state)
}
