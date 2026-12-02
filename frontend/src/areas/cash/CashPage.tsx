import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { saleRoute } from '../../navigation'
import { dateTime, money, Notice, PageHeader } from '../../ui'
import type { SessionUser } from '../access/types'
import type { CashMovement, CashMovementKind, CashSession } from './types'
import './cash.css'

const amountLimit = 9_999_999.99
const movementLabels: Record<CashMovementKind, string> = {
  supply: 'Suprimento',
  withdrawal: 'Sangria',
  receipt: 'Recebimento',
  reversal: 'Estorno',
  refund: 'Restituição de venda',
}

export function CashPage({ user, returnSaleId }: { user: SessionUser; returnSaleId?: string }) {
  const [sessions, setSessions] = useState<CashSession[]>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const current = sessions?.find((session) => session.openedById === user.id && !session.closedAt)
  const selected = sessions?.find((session) => session.id === selectedId) ?? current ?? sessions?.[0]
  const canCloseSelected = selected && !selected.closedAt &&
    (selected.openedById === user.id || user.role === 'admin' || user.role === 'gerente')

  useEffect(() => {
    const request = new AbortController()
    api<CashSession[]>('/cash/sessions', { signal: request.signal }).then((data) => {
      if (!request.signal.aborted) setSessions(data)
    }).catch((failure) => {
      if (!request.signal.aborted) setError(errorMessage(failure))
    })
    return () => request.abort()
  }, [attempt, user.id])

  function reload() {
    setError('')
    setSessions(undefined)
    setAttempt((number) => number + 1)
  }

  function addSession(session: CashSession) {
    setSessions((previous) => [session, ...(previous ?? []).filter((candidate) => candidate.id !== session.id)])
    setSelectedId(session.id)
  }

  function addMovement(sessionId: string, movement: CashMovement) {
    setSessions((previous) => previous?.map((session) =>
      session.id === sessionId
        ? { ...session, movements: [movement, ...session.movements.filter((candidate) => candidate.id !== movement.id)] }
        : session,
    ))
    setSelectedId(sessionId)
  }

  function recordClosing(closed: CashSession) {
    setSessions((previous) => previous?.map((session) => session.id === closed.id ? closed : session))
    setSelectedId((previous) => previous ?? closed.id)
  }

  return (
    <div className="page">
      <PageHeader title="Caixa" description="Abra uma sessão e acompanhe o dinheiro do caixa."
        action={<button type="button" className="button button--secondary" onClick={reload}
          disabled={!sessions && !error}>Atualizar</button>} />
      {returnSaleId && <div>
        <a className="button button--secondary" href={saleRoute('vendas', returnSaleId)}>Voltar à venda</a>
      </div>}
      {error ? <Notice tone="error">{error}</Notice> : sessions ? (
        <div className="stack">
          {current ? <MovementPanel key={current.id} session={current}
            onAdded={(movement) => addMovement(current.id, movement)} /> : <OpenPanel onOpened={addSession} />}
          {selected && <SessionPanel sessions={sessions} session={selected} onSelected={setSelectedId}
            onClosed={canCloseSelected ? recordClosing : undefined} />}
        </div>
      ) : <Notice>Carregando sessões de caixa…</Notice>}
    </div>
  )
}

function OpenPanel({ onOpened }: { onOpened: (session: CashSession) => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const operation = useOperationId()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const payload = {
        openingAmount: Number(form.get('amount')),
        reason: String(form.get('reason') ?? '').trim(),
      }
      const session = await api<CashSession>('/cash/sessions', {
        method: 'POST',
        body: JSON.stringify({ ...payload, operationId: operation.identify(payload) }),
      })
      operation.complete()
      onOpened(session)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="cash-open-heading">
      <h2 id="cash-open-heading">Abrir caixa</h2>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <AmountField label="Valor de abertura (R$)" minimum={0} />
          <label className="field">
            <span>Motivo da abertura</span>
            <input name="reason" maxLength={300} required />
          </label>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div><button type="submit" className="button" disabled={pending}>{pending ? 'Abrindo…' : 'Abrir caixa'}</button></div>
      </form>
    </section>
  )
}

function MovementPanel({ session, onAdded }: {
  session: CashSession
  onAdded: (movement: CashMovement) => void
}) {
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; message: string }>()
  const operation = useOperationId()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setPending(true)
    setFeedback(undefined)
    try {
      const payload = {
        kind: String(form.get('kind') ?? ''),
        amount: Number(form.get('amount')),
        reason: String(form.get('reason') ?? '').trim(),
      }
      const movement = await api<CashMovement>(`/cash/sessions/${session.id}/movements`, {
        method: 'POST',
        body: JSON.stringify({ ...payload, operationId: operation.identify(payload) }),
      })
      operation.complete()
      onAdded(movement)
      formElement.reset()
      setFeedback({ tone: 'success', message: 'Movimento registrado.' })
    } catch (failure) {
      setFeedback({ tone: 'error', message: errorMessage(failure) })
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="cash-movement-heading">
      <div className="panel-header">
        <h2 id="cash-movement-heading">Registrar movimento</h2>
        <span className="badge">Seu caixa está aberto</span>
      </div>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <label className="field">
            <span>Tipo de movimento</span>
            <select name="kind" defaultValue="supply">
              <option value="supply">Suprimento</option>
              <option value="withdrawal">Sangria</option>
            </select>
          </label>
          <AmountField label="Valor (R$)" minimum={.01} />
          <label className="field">
            <span>Motivo</span>
            <input name="reason" maxLength={300} required />
          </label>
        </div>
        {feedback && <Notice tone={feedback.tone}>{feedback.message}</Notice>}
        <div>
          <button type="submit" className="button" disabled={pending}>
            {pending ? 'Registrando…' : 'Registrar movimento'}
          </button>
        </div>
      </form>
    </section>
  )
}

function SessionPanel({ sessions, session, onSelected, onClosed }: {
  sessions: CashSession[]
  session: CashSession
  onSelected: (id: string) => void
  onClosed?: (session: CashSession) => void
}) {
  return (
    <section className="panel stack" aria-labelledby="cash-session-heading">
      <div className="panel-header">
        <h2 id="cash-session-heading">Sessão de caixa</h2>
        <span className="badge">{session.closedAt ? 'Fechada' : 'Aberta'}</span>
      </div>
      {sessions.length > 1 && (
        <label className="field">
          <span>Consultar sessão</span>
          <select value={session.id} onChange={(event) => onSelected(event.currentTarget.value)}>
            {sessions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.openedByName} · {dateTime.format(new Date(item.openedAt))} · {item.closedAt ? 'Fechada' : 'Aberta'}
              </option>
            ))}
          </select>
        </label>
      )}
      <dl className="cash-details">
        <div><dt>Abertura</dt><dd className="cash-total">{money.format(session.openingAmount)}</dd></div>
        <div><dt>Operador</dt><dd>{session.openedByName}</dd></div>
        <div><dt>Aberta em</dt><dd>{dateTime.format(new Date(session.openedAt))}</dd></div>
        <div><dt>Motivo</dt><dd>{session.openingReason}</dd></div>
      </dl>
      {session.closedAt !== null && (
        <section className="stack" aria-labelledby="cash-closure-heading">
          <h3 id="cash-closure-heading">Fechamento</h3>
          <dl className="cash-details">
            <div><dt>Valor esperado</dt><dd className="cash-total">{money.format(session.expectedAmount)}</dd></div>
            <div><dt>Valor contado</dt><dd className="cash-total">{money.format(session.countedAmount)}</dd></div>
            <div><dt>Diferença</dt><dd className="cash-total">{money.format(session.difference)}</dd></div>
            <div><dt>Responsável pelo fechamento</dt><dd>{session.closedByName}</dd></div>
            <div><dt>Fechada em</dt><dd><time dateTime={session.closedAt}>{dateTime.format(new Date(session.closedAt))}</time></dd></div>
          </dl>
        </section>
      )}
      {onClosed && <CloseForm key={session.id} cashId={session.id} onClosed={onClosed} />}
      {session.movements.length === 0 ? <Notice>Ainda não há movimentos nesta sessão.</Notice> : (
        <div className="table-wrap">
          <table aria-label="Movimentos da sessão">
            <thead>
              <tr>
                <th scope="col">Data e hora</th>
                <th scope="col">Movimento</th>
                <th scope="col">Valor</th>
                <th scope="col">Motivo</th>
                <th scope="col">Responsável</th>
              </tr>
            </thead>
            <tbody>
              {session.movements.map((movement) => (
                <tr key={movement.id}>
                  <td>{dateTime.format(new Date(movement.createdAt))}</td>
                  <td>{movementLabels[movement.kind]}{movement.postClose ? ' após fechamento' : ''}</td>
                  <td className="cash-amount">{money.format(movement.amount)}</td>
                  <td>{movement.reason}</td>
                  <td>{movement.actorName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function CloseForm({ cashId, onClosed }: { cashId: string; onClosed: (session: CashSession) => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const closed = await api<CashSession>(`/cash/sessions/${cashId}/close`, {
        method: 'POST',
        body: JSON.stringify({ countedAmount: Number(form.get('amount')) }),
      })
      onClosed(closed)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="stack" aria-label="Contagem de caixa" onSubmit={(event) => void submit(event)}>
      <div className="form-grid">
        <AmountField label="Valor contado (R$)" minimum={0} />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div><button type="submit" className="button" disabled={pending}>{pending ? 'Fechando…' : 'Fechar caixa'}</button></div>
    </form>
  )
}

function AmountField({ label, minimum }: { label: string; minimum: number }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input name="amount" type="number" inputMode="decimal" min={minimum} max={amountLimit} step=".01" required />
    </label>
  )
}

function useOperationId() {
  const prepared = useRef<{ id: string; payload: string } | null>(null)

  return {
    identify(input: Record<string, number | string>) {
      const payload = JSON.stringify(input)
      if (prepared.current?.payload !== payload) {
        prepared.current = { id: crypto.randomUUID(), payload }
      }
      return prepared.current.id
    },
    complete() {
      prepared.current = null
    },
  }
}
