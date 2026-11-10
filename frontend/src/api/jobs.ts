import client from './client'

// A job for its page (GET /jobs/{id}): the stored job and its company's id and name.
export interface JobDetail {
  id: string
  url: string                         // the job board's page
  company_posting_url: string | null  // the job on the employer's own site or ATS, when known
  title: string
  company_id: string
  company_name: string
  location: string | null
  source: string | null
  posted_at: string | null
  description: string | null
  employment_type: string | null
  location_type: string | null
  seniority: string | null
  salary_range: string | null
  languages_required: string[]
  applied: boolean  // the user marked it as applied: left out of their searches
}

// A company for its page (GET /companies/{id}); every fact but the name may be unknown.
export interface CompanyDetail {
  id: string
  name: string
  website: string | null
  linkedin_url: string | null
  topic: string | null
  country: string | null
  founded_year: number | null
  employee_count: string | null
  industry: string | null
  is_consulting: boolean | null
  is_startup: boolean | null
  review_score: number | null
  review_count: number | null
  description: string | null
  financial_health_score: number | null
  financial_health_rationale: string | null
  registration_numbers: Record<string, string> | null
  enriched_at: string | null
}

export const getJob = (id: string) => client.get<JobDetail>(`/jobs/${id}`).then(r => r.data)

export const getCompany = (id: string) => client.get<CompanyDetail>(`/companies/${id}`).then(r => r.data)
