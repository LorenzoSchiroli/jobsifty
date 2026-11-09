import client from './client'

// The user's last searches (query text only), newest first; the searches themselves save them.
export interface HistoryItem {
  id: string
  query: string
  created_at: string
}

export const getSearchHistory = () => client.get<HistoryItem[]>('/me/search-history').then(r => r.data)

export const deleteSearchHistoryItem = (id: string) => client.delete(`/me/search-history/${id}`)

export const clearSearchHistory = () => client.delete('/me/search-history')
