import { Resource } from '../hooks/useResource'

// What a record page shows until its record is there: loading, not found, or a failure.
export default function PageStatus({ res, what }: { res: Resource<unknown>; what: string }) {
  if (res.state === 'loading') {
    return (
      <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', opacity: 0.75 }}>
        <span className="spinner" aria-hidden /> Loading…
      </div>
    )
  }
  if (res.state === 'missing') return <p style={{ opacity: 0.6 }}>This {what} does not exist (any more).</p>
  return <p style={{ color: '#f87171' }}>Could not load this {what}. Try again in a moment.</p>
}
