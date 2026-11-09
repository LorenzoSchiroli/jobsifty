import { useEffect, useRef } from 'react'

interface Props {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}

// A modal yes/no for an action that cannot be undone; Esc, Cancel or a click outside cancels.
export default function ConfirmDialog({ open, title, message, confirmLabel, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog ref={ref} className="help-dialog" aria-labelledby="confirm-title" onClose={onCancel}
            onClick={e => { if (e.target === e.currentTarget) onCancel() }} style={{ width: 'min(420px, calc(100vw - 2rem))' }}>
      <div style={{ padding: '1.25rem 1.5rem' }}>
        <h3 id="confirm-title" style={{ margin: '0 0 0.5rem', fontSize: '1.05rem' }}>{title}</h3>
        <p style={{ margin: '0 0 1.25rem', fontSize: '0.92rem', opacity: 0.8 }}>{message}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
          <button type="button" onClick={onCancel} style={{ fontSize: '0.9rem', padding: '0.4rem 0.9rem' }}>Cancel</button>
          <button type="button" className="danger-btn" onClick={onConfirm} autoFocus={false}
                  style={{ fontSize: '0.9rem', padding: '0.4rem 0.9rem' }}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}
