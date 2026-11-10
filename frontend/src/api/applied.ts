import client from './client'

// A job the user marked as applied (GET /me/applied); marked jobs are left out of their searches.
export interface AppliedJob {
  job_id: string
  title: string
  url: string
  company_posting_url: string | null
  location: string | null
  posted_at: string | null
  company_id: string
  company_name: string
  applied_at: string
}

export const getApplied = () => client.get<AppliedJob[]>('/me/applied').then(r => r.data)

export const markApplied = (jobId: string) => client.put(`/me/applied/${jobId}`)

export const unmarkApplied = (jobId: string) => client.delete(`/me/applied/${jobId}`)

export const unmarkAllApplied = () => client.delete('/me/applied')
