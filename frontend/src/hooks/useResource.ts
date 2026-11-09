import { useEffect, useState } from 'react'

export type Resource<T> =
  | { state: 'loading' }
  | { state: 'ok'; data: T }
  | { state: 'missing' }   // 404, or an id that is no UUID (422)
  | { state: 'failed' }

// Loads one record for a page by its id; a newer id drops the answer for the older one.
export function useResource<T>(load: (id: string) => Promise<T>, id: string | undefined): Resource<T> {
  const [res, setRes] = useState<Resource<T>>({ state: 'loading' })
  useEffect(() => {
    if (!id) { setRes({ state: 'missing' }); return }
    let current = true
    setRes({ state: 'loading' })
    load(id)
      .then(data => { if (current) setRes({ state: 'ok', data }) })
      .catch(err => {
        if (!current) return
        const code = err.response?.status
        setRes({ state: code === 404 || code === 422 ? 'missing' : 'failed' })
      })
    return () => { current = false }
  }, [id])
  return res
}
