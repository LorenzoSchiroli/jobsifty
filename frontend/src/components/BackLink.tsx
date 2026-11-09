import { useNavigate } from 'react-router-dom'

// Back to where the user came from (the search, with its results still there), or to the
// search when the page was opened directly.
export default function BackLink() {
  const navigate = useNavigate()
  const fromApp = (window.history.state?.idx ?? 0) > 0
  return (
    <button type="button" onClick={() => (fromApp ? navigate(-1) : navigate('/search'))}
            style={{ background: 'transparent', border: 'none', padding: 0, color: '#60a5fa', fontSize: '0.9rem', marginBottom: '1rem' }}>
      ← {fromApp ? 'Back' : 'Search'}
    </button>
  )
}
