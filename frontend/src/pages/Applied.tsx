import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppliedJob, getApplied, unmarkAllApplied, unmarkApplied } from '../api/applied'
import ConfirmDialog from '../components/ConfirmDialog'
import { postingLink } from '../utils/format'

const DATE = { day: 'numeric', month: 'short', year: 'numeric' } as const

// The jobs the user marked as applied, most recent first; each can be un-marked (it shows up in
// searches again), or all at once after a confirmation.
export default function Applied() {
  const [jobs, setJobs] = useState<AppliedJob[] | null>(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  const load = () => getApplied().then(setJobs).catch(() => setError('Could not load your applied jobs.'))
  useEffect(() => { load() }, [])

  async function unapply(jobId: string) {
    setJobs(js => js?.filter(j => j.job_id !== jobId) ?? null)
    await unmarkApplied(jobId).catch(() => { setError('Could not unapply that job.'); load() })
  }

  async function unapplyAll() {
    setConfirming(false)
    setJobs([])
    await unmarkAllApplied().catch(() => { setError('Could not unapply the jobs.'); load() })
  }

  const count = jobs?.length ?? 0

  return (
    <div style={{ maxWidth: 760, margin: '4vh auto', padding: '2rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '0.4rem' }}>
        <h2 style={{ margin: 0 }}>Applied</h2>
        {count > 0 && (
          <button type="button" onClick={() => setConfirming(true)} style={{ fontSize: '0.85rem', padding: '0.35rem 0.8rem' }}>
            Unapply all
          </button>
        )}
      </div>
      <p style={{ margin: '0 0 1.25rem', fontSize: '0.9rem', opacity: 0.55 }}>
        Jobs you marked as applied. They are left out of your searches; unapply one to see it there again.
      </p>

      {error && <p style={{ color: '#f87171' }}>{error}</p>}
      {jobs === null && !error && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', opacity: 0.75 }}>
          <span className="spinner" aria-hidden /> Loading…
        </div>
      )}
      {jobs?.length === 0 && (
        <p style={{ opacity: 0.5 }}>No applied jobs yet. Mark one with "Mark as applied" on its page.</p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
        {jobs?.map(job => {
          const posting = postingLink(job)
          const postingLabel = posting?.own ? "Open the company's own posting" : 'Open the original posting'
          return (
            <div key={job.job_id} className="applied-row">
              <div className="applied-row-main">
                <Link to={`/jobs/${job.job_id}`} className="text-link" style={{ fontWeight: 600, color: '#e5e5e5' }}>
                  {job.title}
                </Link>
                <div style={{ fontSize: '0.88rem', marginTop: '0.15rem' }}>
                  <Link to={`/companies/${job.company_id}`} className="text-link">{job.company_name}</Link>
                  {job.location && <span style={{ opacity: 0.55 }}> · {job.location}</span>}
                </div>
                <div style={{ fontSize: '0.8rem', opacity: 0.45, marginTop: '0.15rem' }}>
                  Applied {new Date(job.applied_at).toLocaleDateString('en', DATE)}
                </div>
              </div>
              <div className="applied-row-actions">
                {posting && (
                  <a href={posting.href} target="_blank" rel="noopener noreferrer" className="icon-link"
                     aria-label={`${postingLabel} of ${job.title}`} title={postingLabel}>↗</a>
                )}
                <button type="button" onClick={() => unapply(job.job_id)} style={{ fontSize: '0.85rem', padding: '0.35rem 0.8rem' }}>
                  Unapply
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <ConfirmDialog
        open={confirming}
        title="Unapply all jobs?"
        message={`${count === 1 ? 'The job' : `All ${count} jobs`} will leave this list and show up in your searches again. This cannot be undone.`}
        confirmLabel="Unapply all"
        onConfirm={unapplyAll}
        onCancel={() => setConfirming(false)}
      />
    </div>
  )
}
