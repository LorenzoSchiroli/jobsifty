const HOUR = 3_600_000
const DAY = 24 * HOUR

// "3 hours ago" under a day, "2 days ago" after. Some boards give only the day
// (stored as midnight UTC): those read "today" / "N days ago".
export function postedAgo(postedAt: string | null): string | null {
  if (!postedAt) return null
  const posted = new Date(postedAt)
  if (Number.isNaN(posted.getTime())) return null
  const now = new Date()
  if (posted.getTime() % DAY === 0) {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const days = Math.round((today - posted.getTime()) / DAY)
    return days <= 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`
  }
  const elapsed = Math.max(0, now.getTime() - posted.getTime())
  if (elapsed < HOUR) return 'under 1 hour ago'
  if (elapsed < DAY) {
    const hours = Math.floor(elapsed / HOUR)
    return `${hours} hour${hours === 1 ? '' : 's'} ago`
  }
  const days = Math.floor(elapsed / DAY)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

const REGIONS = new Intl.DisplayNames(['en'], { type: 'region' })

// A two-letter region code as its English name ("DE" → "Germany"); anything else as it is.
export function countryName(value: string): string {
  const text = value.trim()
  if (!/^[A-Za-z]{2}$/.test(text)) return text
  try {
    return REGIONS.of(text.toUpperCase()) ?? text
  } catch {
    return text
  }
}

// A scraped URL as a link target: http(s) only ("javascript:" and the like are dropped),
// a bare domain ("acme.com") gets https://.
export function safeUrl(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text)) return text
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text)) return `https://${text}`
  return null
}

const BOARDS: Record<string, string> = {
  linkedin: 'LinkedIn', indeed: 'Indeed', glassdoor: 'Glassdoor', adzuna: 'Adzuna', arbeitnow: 'Arbeitnow', freehire: 'freehire',
}

// The board a job came from, as people know it ("jobspy:linkedin" → "LinkedIn").
export function sourceName(source: string | null): string | null {
  const board = source?.split(':').pop()?.trim().toLowerCase()
  if (!board) return null
  return BOARDS[board] ?? board
}

// Where a job's ↗ goes: the employer's own posting when known (harder to find than the board's),
// else the job board's page; `own` says which, for the link's label.
export function postingLink(job: { url: string; company_posting_url: string | null }): { href: string; own: boolean } | null {
  const own = safeUrl(job.company_posting_url)
  if (own) return { href: own, own: true }
  const board = safeUrl(job.url)
  return board ? { href: board, own: false } : null
}
