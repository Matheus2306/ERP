import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, money, Notice, storeDateValue } from '../../ui'
import type { Sale } from './types'

type ReturnItem = {
  productId: string
  sku: string
  productName: string
  quantity: number
  destination: 'restock' | 'damaged'
  amount: number
}
type ReturnRecord = {
  id: string
  reason: string
  amount: number
  createdAt: string
  actorName: string
  refundStatus: 'not-required' | 'pending' | 'confirmed'
  refund: { accountId: string; reference: string; refundedOn: string } | null
  items: ReturnItem[]
}
type Account = { id: string; name: string }

const destinations = { restock: 'Retorno ao estoque', damaged: 'Avariado' } as const
const refundLabels = {
  'not-required': 'Sem valor a restituir', pending: 'Restituição externa pendente', confirmed: 'Restituição registrada',
} as const

export function SaleReturnsPanel({ sale, canManage, disabled, children }: {
  sale: Sale
  canManage: boolean
  disabled: boolean
  children?: ReactNode
}) {
  const path = '/sales/' + sale.id + '/returns'
  const [entries, setEntries] = useState<ReturnRecord[]>()
  const [attempt, setAttempt] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [draftId, setDraftId] = useState<string>()
  const [refundId, setRefundId] = useState<string>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const request = new AbortController()
    api<ReturnRecord[]>(path, { signal: request.signal })
      .then((result) => { if (!request.signal.aborted) setEntries(result) })
      .catch((failure: unknown) => { if (!request.signal.aborted) setLoadError(errorMessage(failure)) })
    return () => request.abort()
  }, [attempt, path])

  const returned = new Map<string, number>()
  for (const entry of entries ?? []) {
    for (const item of entry.items) {
      returned.set(item.productId, (returned.get(item.productId) ?? 0) + item.quantity)
    }
  }
  const available = sale.items.map((item) => ({ ...item, remaining: item.quantity - (returned.get(item.productId) ?? 0) }))
    .filter((item) => item.remaining > 0)

  function refresh() {
    setDraftId(undefined)
    setRefundId(undefined)
    setEntries(undefined)
    setLoadError('')
    setFeedback('')
    setAttempt((current) => current + 1)
  }

  function accept(entry: ReturnRecord, message: string) {
    setEntries((current) => current?.some(({ id }) => id === entry.id)
      ? current.map((old) => old.id === entry.id ? entry : old)
      : [...(current ?? []), entry])
    setDraftId(undefined)
    setRefundId(undefined)
    setFeedback(message)
  }

  return (
    <section className="stack sale-returns" aria-labelledby="sale-returns-title">
      <div className="panel-header">
        <h3 id="sale-returns-title">Devoluções</h3>
        <button type="button" className="button button--quiet" disabled={disabled || busy}
          onClick={refresh}>Atualizar devoluções</button>
      </div>
      {loadError && <Notice tone="error">{loadError}</Notice>}
      {!entries && !loadError && <Notice>Carregando devoluções…</Notice>}
      {entries?.length === 0 && <Notice>Nenhuma devolução registrada.</Notice>}
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {entries?.map((entry) => (
        <div className="stack sale-return-history" key={entry.id}>
          <strong>{money.format(entry.amount)} · {refundLabels[entry.refundStatus]}</strong>
          <p className="muted">{dateTime.format(new Date(entry.createdAt))} · {entry.actorName} · {entry.reason}</p>
          <ul>
            {entry.items.map((item) => <li key={item.productId}>
              {item.quantity} × {item.productName} ({item.sku}) · {destinations[item.destination]} · {money.format(item.amount)}
            </li>)}
          </ul>
          {entry.refund && <p>Referência da restituição <strong>{entry.refund.reference}</strong></p>}
          {canManage && entry.refundStatus === 'pending' && refundId !== entry.id && <div>
            <button type="button" className="button button--secondary" disabled={disabled || busy || !!draftId || !!refundId}
              onClick={() => { setFeedback(''); setRefundId(entry.id) }}>Confirmar restituição externa</button>
          </div>}
          {refundId === entry.id && <ExternalRefundForm entry={entry} path={path} disabled={disabled || busy}
            onBusy={setBusy} onClose={() => setRefundId(undefined)}
            onSaved={(saved) => accept(saved, 'Restituição externa confirmada.')} />}
        </div>
      ))}
      {canManage && entries && available.length > 0 && !draftId && <div>
        <button type="button" className="button button--secondary" disabled={disabled || busy || !!refundId}
          onClick={() => { setFeedback(''); setDraftId(crypto.randomUUID()) }}>Devolver itens</button>
      </div>}
      {draftId && <ReturnForm operationPath={path + '/' + draftId} available={available}
        disabled={disabled || busy} onBusy={setBusy} onClose={() => setDraftId(undefined)}
        onSaved={(saved) => accept(saved, 'Devolução registrada.')} />}
      {entries?.length === 0 && !draftId && children}
    </section>
  )
}

function ReturnForm({ operationPath, available, disabled, onBusy, onClose, onSaved }: {
  operationPath: string
  available: (Sale['items'][number] & { remaining: number })[]
  disabled: boolean
  onBusy: (busy: boolean) => void
  onClose: () => void
  onSaved: (entry: ReturnRecord) => void
}) {
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    const values = new FormData(event.currentTarget)
    const reason = String(values.get('reason') ?? '').trim()
    const items = available.map(({ productId }) => ({
      productId, quantity: Number(values.get(productId)), destination: values.get('destination-' + productId),
    })).filter(({ quantity }) => quantity > 0)
    if (items.length === 0 || !reason) {
      setError('Informe a quantidade devolvida e o motivo.')
      return
    }

    setError('')
    onBusy(true)
    try {
      onSaved(await api<ReturnRecord>(operationPath, {
        method: 'PUT', body: JSON.stringify({ reason, items }),
      }))
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      onBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void save(event)}>
      {available.map((item) => (
        <fieldset className="form-grid sale-return-item" key={item.productId}>
          <legend>{item.productName} ({item.sku}) · até {item.remaining}</legend>
          <label className="field"><span>Devolver quantidade de {item.sku}</span>
            <input type="number" name={item.productId} min={0} max={item.remaining} step={1}
              defaultValue={0} disabled={disabled} required />
          </label>
          <label className="field"><span>Destino de {item.sku}</span>
            <select name={'destination-' + item.productId} defaultValue="restock" disabled={disabled}>
              <option value="restock">{destinations.restock}</option>
              <option value="damaged">{destinations.damaged}</option>
            </select>
          </label>
        </fieldset>
      ))}
      <label className="field"><span>Motivo da devolução</span>
        <textarea name="reason" maxLength={300} rows={2} required disabled={disabled} />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row-actions">
        <button className="button" type="submit" disabled={disabled}>Registrar devolução</button>
        <button className="button button--quiet" type="button" disabled={disabled} onClick={onClose}>Cancelar devolução</button>
      </div>
    </form>
  )
}

function ExternalRefundForm({ entry, path, disabled, onBusy, onClose, onSaved }: {
  entry: ReturnRecord
  path: string
  disabled: boolean
  onBusy: (busy: boolean) => void
  onClose: () => void
  onSaved: (entry: ReturnRecord) => void
}) {
  const [accounts, setAccounts] = useState<Account[]>()
  const [error, setError] = useState('')
  const today = storeDateValue()

  useEffect(() => {
    const request = new AbortController()
    api<Account[]>('/finance/accounts', { signal: request.signal })
      .then((data) => { if (!request.signal.aborted) setAccounts(data) })
      .catch((failure: unknown) => { if (!request.signal.aborted) setError(errorMessage(failure)) })
    return () => request.abort()
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    const fields = new FormData(event.currentTarget)
    setError('')
    onBusy(true)
    try {
      onSaved(await api<ReturnRecord>(path + '/' + entry.id + '/refund', {
        method: 'PUT',
        body: JSON.stringify({
          accountId: fields.get('accountId'), reference: fields.get('reference'), refundedOn: fields.get('refundedOn'),
        }),
      }))
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      onBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void save(event)}>
      <div className="form-grid">
        <label className="field"><span>Conta de saída da restituição</span>
          <select name="accountId" defaultValue="" required disabled={disabled || !accounts}>
            <option value="" disabled>Selecione a conta</option>
            {accounts?.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Referência da restituição</span>
          <input name="reference" required maxLength={80} disabled={disabled} />
        </label>
        <label className="field"><span>Data da restituição</span>
          <input type="date" name="refundedOn" defaultValue={today} required disabled={disabled} max={today}
            min={storeDateValue(new Date(entry.createdAt))} />
        </label>
      </div>
      <label className="sale-payment-credit">
        <input type="checkbox" required disabled={disabled} />Confirmei a restituição de {money.format(entry.amount)}
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row-actions">
        <button className="button" type="submit" disabled={disabled || !accounts}>Registrar restituição</button>
        <button className="button button--quiet" type="button" disabled={disabled} onClick={onClose}>Voltar</button>
      </div>
    </form>
  )
}
