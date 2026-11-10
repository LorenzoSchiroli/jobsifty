import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { markApplied, unmarkApplied } from '../api/applied'
import { getJob } from '../api/jobs'
import { useResource } from '../hooks/useResource'
import BackLink from '../components/BackLink'
import PageStatus from '../components/PageStatus'
import { postedAgo, safeUrl, sourceName } from '../utils/format'

const tag = { fontSize: '0.75rem', background: '#2a2a2a', padding: '0.15rem 0.5rem', borderRadius: 4 } as const

// A job: title, its company (a link to the company page), the parsed facts, the company's own
// posting and the job board's (both when known), and the whole description as plain text (React escapes it: no HTML is rendered).
export default function JobPage() {
  const { id } = useParams()
  const res = useResource(getJob, id)
  // Marked as applied: the button toggles it; the job leaves the next searches (not the results on screen).
  const [applied, setApplied] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (res.state === 'ok') setApplied(res.data.applied) }, [res])

  async function toggleApplied() {
    if (!id || saving) return
    const next = !applied
    setSaving(true)
    setApplied(next)
    try {
      await (next ? markApplied(id) : unmarkApplied(id))
    } catch {
      setApplied(!next)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ maxWidth: 760, margin: '4vh auto', padding: '2rem' }}>
      <BackLink />
      {res.state !== 'ok' ? <PageStatus res={res} what="job" /> : (() => {
        const job = res.data
        const own = safeUrl(job.company_posting_url)
        const board = safeUrl(job.url)
        const boardName = sourceName(job.source)
        const tags = [job.employment_type, job.location_type, job.seniority, ...job.languages_required]
          .filter(Boolean) as string[]
        const meta = [job.location, postedAgo(job.posted_at), sourceName(job.source) && `via ${sourceName(job.source)}`].filter(Boolean)

        return (
          <article>
            <h2 style={{ margin: '0 0 0.35rem' }}>{job.title}</h2>
            <div style={{ fontSize: '1.05rem' }}>
              <Link to={`/companies/${job.company_id}`} className="text-link">{job.company_name || 'Company'}</Link>
            </div>
            {meta.length > 0 && (
              <div style={{ fontSize: '0.9rem', opacity: 0.55, marginTop: '0.3rem' }}>{meta.join(' · ')}</div>
            )}
            {(tags.length > 0 || job.salary_range) && (
              <div style={{ marginTop: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '0.3rem', alignItems: 'center' }}>
                {tags.map(t => <span key={t} style={tag}>{t}</span>)}
                {job.salary_range && <span style={{ ...tag, background: '#16653440', color: '#4ade80' }}>{job.salary_range}</span>}
              </div>
            )}
            <div style={{ marginTop: '1.25rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {/* the company's own posting first; the board's page beside it (once, when they are the same page) */}
              {own && (
                <a href={own} target="_blank" rel="noopener noreferrer" className="primary-link">
                  Company's own posting ↗
                </a>
              )}
              {board && board !== own && (
                <a href={board} target="_blank" rel="noopener noreferrer" className={own ? 'secondary-link' : 'primary-link'}>
                  {own ? `Posting on ${boardName ?? 'the job board'} ↗` : 'Open the original posting ↗'}
                </a>
              )}
              <button type="button" className={`applied-btn${applied ? ' on' : ''}`} onClick={toggleApplied}
                      disabled={saving} aria-pressed={applied}
                      title={applied ? 'Click to unmark: the job shows up in your searches again' : 'Hide it from your next searches and list it under Applied'}>
                {applied ? '✓ Applied' : 'Mark as applied'}
              </button>
            </div>

            <h3 style={{ fontSize: '1rem', margin: '2rem 0 0.75rem', opacity: 0.8 }}>Description</h3>
            {job.description?.trim()
              ? <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.6, fontSize: '0.95rem' }}>
                  {job.description.trim()}
                </div>
              : <p style={{ opacity: 0.5 }}>No description stored for this job: the original posting has it.</p>}
          </article>
        )
      })()}
    </div>
  )
}
