import { useEffect, useState } from 'react'
import { api, errorMessage } from '../../api'
import { Notice } from '../../ui'
import type { CashSession } from '../cash/types'

type CashState = { session?: CashSession; error?: string }

export function CashConfirmation({ busy, confirming, onConfirm }: {
  busy: boolean
  confirming: boolean
  onConfirm: (cashSessionId: string) => void
}) {
  const [cash, setCash] = useState<CashState>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    api<CashSession | undefined>('/cash/sessions/current', { signal: request.signal })
      .then((session) => { if (!request.signal.aborted) setCash({ session }) })
      .catch((failure: unknown) => {
        if (!request.signal.aborted) setCash({ error: errorMessage(failure) })
      })
    return () => request.abort()
  }, [attempt])

  function retry() {
    setCash(undefined)
    setAttempt((current) => current + 1)
  }

  if (!cash) return <Notice>Consultando a sessão de caixa…</Notice>

  if (!cash.session) {
    return (
      <div className="stack">
        {cash.error
          ? <Notice tone="error">{cash.error}</Notice>
          : <Notice>Abra uma sessão de caixa para confirmar a venda em dinheiro.</Notice>}
        <div className="actions">
          {!cash.error && <a className="button button--secondary" href="#caixa">Ir para o caixa</a>}
          <button type="button" className="button button--secondary" disabled={busy} onClick={retry}>
            Consultar caixa novamente
          </button>
        </div>
      </div>
    )
  }

  const sessionId = cash.session.id
  return (
    <div>
      <button type="button" className="button" disabled={busy} onClick={() => onConfirm(sessionId)}>
        {confirming ? 'Confirmando…' : 'Confirmar em dinheiro'}
      </button>
    </div>
  )
}
