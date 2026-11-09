import { useParams } from 'react-router-dom'
import { CompanyDetail, getCompany } from '../api/jobs'
import { useResource } from '../hooks/useResource'
import BackLink from '../components/BackLink'
import PageStatus from '../components/PageStatus'
import { countryName, safeUrl } from '../utils/format'

// Old company enrichment stored its scraped evidence as the description, a JSON object
// ({"company_pages": […]}, {"glassdoor_reviews": […]}); that is no text to show.
function about(description: string | null): string | null {
  const text = description?.trim()
  if (!text) return null
  if (text.startsWith('{')) {
    try { JSON.parse(text); return null } catch { /* not JSON: a real description */ }
  }
  return text
}

const yesNo = (v: boolean | null) => (v === null ? null : v ? 'Yes' : 'No')

// The company's facts as table rows; an unknown one is left out rather than shown as "—".
function rows(c: CompanyDetail): [string, React.ReactNode][] {
  const review = c.review_score === null ? null
    : `${c.review_score.toFixed(1)} / 5${c.review_count ? ` (${c.review_count.toLocaleString('en')} reviews)` : ''}`
  // A financial health score is only shown with the evidence it was given for.
  const health = c.financial_health_score === null ? null : (
    <>
      {c.financial_health_score} / 5
      {c.financial_health_rationale && (
        <div style={{ fontSize: '0.85rem', opacity: 0.6, marginTop: '0.2rem' }}>{c.financial_health_rationale}</div>
      )}
    </>
  )
  const registration = c.registration_numbers && Object.keys(c.registration_numbers).length > 0
    ? Object.entries(c.registration_numbers).map(([k, v]) => `${k}: ${v}`).join(' · ')
    : null
  const all: [string, React.ReactNode][] = [
    ['Industry', c.industry],
    ['Focus', c.topic],
    ['Country', c.country && countryName(c.country)],
    ['Employees', c.employee_count],
    ['Founded', c.founded_year],
    ['Startup', yesNo(c.is_startup)],
    ['Consulting', yesNo(c.is_consulting)],
    ['Glassdoor rating', review],
    ['Financial health', health],
    ['Registration', registration],
  ]
  return all.filter(([, v]) => v !== null && v !== undefined && v !== '')
}

export default function CompanyPage() {
  const { id } = useParams()
  const res = useResource(getCompany, id)

  return (
    <div style={{ maxWidth: 760, margin: '4vh auto', padding: '2rem' }}>
      <BackLink />
      {res.state !== 'ok' ? <PageStatus res={res} what="company" /> : (() => {
        const c = res.data
        const website = safeUrl(c.website)
        const linkedin = safeUrl(c.linkedin_url)
        const facts = rows(c)
        const text = about(c.description)

        return (
          <article>
            <h2 style={{ margin: '0 0 0.75rem' }}>{c.name}</h2>
            {(website || linkedin) && (
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1.25rem' }}>
                {website && (
                  <a href={website} target="_blank" rel="noopener noreferrer" className="primary-link">
                    Website ↗
                  </a>
                )}
                {linkedin && (
                  <a href={linkedin} target="_blank" rel="noopener noreferrer" className="text-link">LinkedIn ↗</a>
                )}
              </div>
            )}

            {facts.length > 0
              ? <table className="info-table">
                  <tbody>
                    {facts.map(([label, value]) => (
                      <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>
                    ))}
                  </tbody>
                </table>
              : <p style={{ opacity: 0.5 }}>Nothing known about this company yet: it has not been enriched.</p>}

            {text && (
              <>
                <h3 style={{ fontSize: '1rem', margin: '2rem 0 0.75rem', opacity: 0.8 }}>About</h3>
                <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: '0.95rem', margin: 0 }}>{text}</p>
              </>
            )}

            {c.enriched_at && (
              <p style={{ fontSize: '0.8rem', opacity: 0.4, marginTop: '2rem' }}>
                Info gathered on {new Date(c.enriched_at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            )}
          </article>
        )
      })()}
    </div>
  )
}
