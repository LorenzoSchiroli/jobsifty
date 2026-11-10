import { Link } from 'react-router-dom'
import { Job } from '../api/search'
import { countryName, postedAgo, postingLink } from '../utils/format'

// The company's country, labelled so it does not read as a second job location; left out when
// unknown or the same as the job's country, the last part of its location ("Madrid, Spain", "Berlin, BE, DE").
function companyCountry(job: Job): string | null {
  if (!job.company.country?.trim()) return null
  const country = countryName(job.company.country)
  const jobCountry = job.location ? countryName(job.location.split(',').pop() ?? '') : ''
  return jobCountry.toLowerCase() === country.toLowerCase() ? null : `company in ${country}`
}

export default function JobCard({ job }: { job: Job }) {
  const tags = [
    job.employment_type,
    job.location_type,
    job.seniority,
    ...job.languages_required,
  ].filter(Boolean) as string[]

  const posting = postingLink(job)
  const postingLabel = posting?.own ? "Open the company's own posting" : 'Open the original posting'

  // Two links side by side, not one inside the other: the card opens the job page, the ↗ the posting
  // (the company's own one when known, else the job board's).
  return (
    <div className="job-card">
      <Link to={`/jobs/${job.id}`} className="job-card-main">
        <div style={{ fontWeight: 600 }}>{job.title} — {job.company.name}</div>
        {(job.misses?.length ?? 0) > 0 && (
          <div style={{ fontSize: '0.8rem', color: '#f87171', marginTop: '0.3rem' }}>Misses: {job.misses!.join(', ')}</div>
        )}
        {(typeof job.fit_score === 'number' || job.fit_rationale || job.fit_gaps || (job.trade_offs?.length ?? 0) > 0) && (
          <div style={{ marginTop: '0.4rem' }}>
            {typeof job.fit_score === 'number' && (
              <span style={{
                fontSize: '0.75rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: 4,
                background: job.fit_score >= 70 ? '#16653440' : job.fit_score >= 40 ? '#78350f40' : '#7f1d1d40',
                color: job.fit_score >= 70 ? '#4ade80' : job.fit_score >= 40 ? '#fbbf24' : '#f87171',
              }}>
                Fit {job.fit_score}
              </span>
            )}
            {job.fit_rationale && (
              <div style={{ fontSize: '0.8rem', opacity: 0.75, marginTop: '0.3rem' }}>{job.fit_rationale}</div>
            )}
            {job.fit_gaps && (
              <div style={{ fontSize: '0.78rem', opacity: 0.55, marginTop: '0.2rem' }}>Gaps: {job.fit_gaps}</div>
            )}
            {job.trade_offs && job.trade_offs.length > 0 && (
              <div style={{ fontSize: '0.78rem', opacity: 0.55, marginTop: '0.2rem' }}>Trade-offs: {job.trade_offs.join('; ')}</div>
            )}
          </div>
        )}
        <div style={{ fontSize: '0.875rem', opacity: 0.5, marginTop: '0.2rem' }}>
          {[job.location, companyCountry(job), postedAgo(job.posted_at)].filter(Boolean).join(' · ')}
        </div>
        {tags.length > 0 && (
          <div style={{ marginTop: '0.5rem', display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
            {tags.map(tag => (
              <span key={tag} style={{ fontSize: '0.75rem', background: '#2a2a2a', padding: '0.15rem 0.5rem', borderRadius: 4 }}>
                {tag}
              </span>
            ))}
          </div>
        )}
      </Link>
      {posting && (
        <a href={posting.href} target="_blank" rel="noopener noreferrer" className="job-card-ext"
           aria-label={`${postingLabel} of ${job.title}`} title={postingLabel}>
          ↗
        </a>
      )}
    </div>
  )
}
