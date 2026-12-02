import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, money, Notice, PageHeader } from '../../ui'

type Account = { id: string; name: string }
type Settlement = {
  grossAmount: number
  fee: number
  netAmount: number
  accountName: string
  reference: string
  settledOn: string
  actorName: string
}
type Pending = { status: 'pending'; settlement: null }
type Settled = { status: 'settled'; settlement: Settlement }
type Receivable = {
  saleId: string
  grossAmount: number
  dueDate: string
  paymentReference: string | null
  confirmedAt: string | null
} & (Pending | Settled)
type ReceivablesData = { receivables: Receivable[]; accounts: Account[] }

const storeDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
})
const referencePattern = '(?:(?=.*[A-Za-z])|(?!(?:[^0-9]*[0-9]){13}))[A-Za-z0-9._\\-]+'

function formatDay(value: string) {
  return value.split('-').reverse().join('/')
}

function dateInputValue(date: Date) {
  const parts = storeDate.formatToParts(date)
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
}

function saleReference(receivable: Receivable) {
  return receivable.paymentReference ?? receivable.saleId.slice(0, 8)
}

export function ReceivablesPage() {
  const [data, setData] = useState<ReceivablesData>()
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    const options = { signal: request.signal }
    Promise.all([
      api<Receivable[]>('/finance/receivables', options),
      api<Account[]>('/finance/accounts', options),
    ]).then(([receivables, accounts]) => {
      if (!request.signal.aborted) setData({ receivables, accounts })
    }).catch((failure: unknown) => {
      if (!request.signal.aborted) setLoadError(errorMessage(failure))
    })
    return () => request.abort()
  }, [revision])

  const pending = data?.receivables.filter((entry) => entry.status === 'pending') ?? []
  const settled = data?.receivables.filter((entry) => entry.status === 'settled') ?? []
  const selected = pending.find((entry) => entry.saleId === selectedId)

  function load() {
    setData(undefined)
    setLoadError('')
    setNotice('')
    setSelectedId(undefined)
    setRevision((current) => current + 1)
  }

  function settledReceivable(entry: Receivable) {
    setData((current) => current && {
      ...current,
      receivables: current.receivables.map((existing) => existing.saleId === entry.saleId ? entry : existing),
    })
    setSelectedId(undefined)
    setNotice('Liquidação registrada.')
  }

  return (
    <div className="page">
      <PageHeader title="Cartões a receber" action={data && (
        <button type="button" className="button button--secondary" disabled={!!selected} onClick={load}>
          Atualizar recebíveis
        </button>
      )} />
      {notice && <Notice tone="success">{notice}</Notice>}
      {loadError ? (
        <div className="stack">
          <Notice tone="error">{loadError}</Notice>
          <div><button type="button" className="button button--secondary" onClick={load}>Tentar novamente</button></div>
        </div>
      ) : !data ? <Notice>Carregando recebíveis…</Notice> : (
        <>
          <section className="panel stack" aria-labelledby="pending-receivables">
            <h2 id="pending-receivables">Recebíveis pendentes</h2>
            {!pending.length ? <Notice>Nenhum recebível pendente.</Notice> : (
              <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="pending-receivables">
                <table aria-labelledby="pending-receivables">
                  <thead><tr>
                    <th scope="col">Referência da venda</th><th scope="col">Venda confirmada em</th>
                    <th scope="col">Previsão de crédito</th><th scope="col">Valor bruto</th><th scope="col">Ação</th>
                  </tr></thead>
                  <tbody>{pending.map((entry) => (
                    <tr key={entry.saleId}>
                      <td>{saleReference(entry)}</td>
                      <td>{entry.confirmedAt ? <time dateTime={entry.confirmedAt}>
                        {dateTime.format(new Date(entry.confirmedAt))}
                      </time> : '—'}</td>
                      <td><time dateTime={entry.dueDate}>{formatDay(entry.dueDate)}</time></td>
                      <td>{money.format(entry.grossAmount)}</td>
                      <td><button type="button" className="button button--secondary" disabled={!!selected}
                        aria-label={`Liquidar recebível ${saleReference(entry)}`} onClick={() => {
                          setNotice('')
                          setSelectedId(entry.saleId)
                        }}>Liquidar</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
          {selected && <SettlementForm key={selected.saleId} entry={selected} accounts={data.accounts}
            onSaved={settledReceivable} onClose={() => setSelectedId(undefined)} />}
          <section className="panel stack" aria-labelledby="settled-receivables">
            <h2 id="settled-receivables">Histórico de liquidações</h2>
            {!settled.length ? <Notice>Nenhuma liquidação registrada.</Notice> : (
              <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="settled-receivables">
                <table aria-labelledby="settled-receivables">
                  <thead><tr>
                    <th scope="col">Referência da venda</th><th scope="col">Data da liquidação</th>
                    <th scope="col">Valor bruto</th><th scope="col">Taxa</th><th scope="col">Valor líquido</th>
                    <th scope="col">Conta de destino</th><th scope="col">Referência da liquidação</th>
                    <th scope="col">Responsável</th>
                  </tr></thead>
                  <tbody>{settled.map((entry) => {
                    const settlement = entry.settlement
                    return (
                      <tr key={entry.saleId}>
                        <td>{saleReference(entry)}</td>
                        <td><time dateTime={settlement.settledOn}>{formatDay(settlement.settledOn)}</time></td>
                        <td>{money.format(settlement.grossAmount)}</td><td>{money.format(settlement.fee)}</td>
                        <td>{money.format(settlement.netAmount)}</td><td>{settlement.accountName}</td>
                        <td>{settlement.reference}</td><td>{settlement.actorName}</td>
                      </tr>
                    )
                  })}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function SettlementForm({ entry, accounts, onSaved, onClose }: {
  entry: Receivable & Pending
  accounts: Account[]
  onSaved: (entry: Receivable) => void
  onClose: () => void
}) {
  const [fee, setFee] = useState('0')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const today = dateInputValue(new Date())
  const saleDay = entry.confirmedAt ? dateInputValue(new Date(entry.confirmedAt)) : undefined
  const net = (Math.round(entry.grossAmount * 100) - Math.round(Number(fee) * 100)) / 100

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const values = new FormData(event.currentTarget)
    setSubmitting(true)
    setError('')
    try {
      onSaved(await api<Receivable>(`/finance/receivables/${entry.saleId}/settlement`, {
        method: 'PUT',
        body: JSON.stringify({
          fee: Number(fee),
          accountId: values.get('accountId'),
          reference: String(values.get('reference')).trim(),
          settledOn: values.get('settledOn'),
        }),
      }))
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="panel stack" aria-labelledby="settlement-form-title" onSubmit={(event) => void save(event)}>
      <div className="panel-header">
        <div>
          <h2 id="settlement-form-title">Liquidar recebível</h2>
          <p className="muted">{saleReference(entry)} · Bruto {money.format(entry.grossAmount)}</p>
        </div>
        <button type="button" className="button button--quiet" disabled={submitting} onClick={onClose}>Voltar</button>
      </div>
      <div className="form-grid">
        <label className="field">
          <span>Taxa (R$)</span>
          <input type="number" inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)}
            min={0} max={entry.grossAmount} step="0.01" required disabled={submitting} autoFocus />
        </label>
        <label className="field">
          <span>Conta de destino</span>
          <select name="accountId" defaultValue="" required disabled={submitting}>
            <option value="" disabled>Selecione a conta</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Referência da liquidação</span>
          <input name="reference" pattern={referencePattern} maxLength={80} required disabled={submitting}
            title="Use a referência operacional com letras, números, pontos, hífens ou sublinhados." />
        </label>
        <label className="field">
          <span>Data da liquidação</span>
          <input type="date" name="settledOn" min={saleDay} max={today} defaultValue={today} required disabled={submitting} />
        </label>
      </div>
      <p>Valor líquido <strong>{fee !== '' && Number(fee) >= 0 && net >= 0 ? money.format(net) : '—'}</strong></p>
      {error && <Notice tone="error">{error}</Notice>}
      <div><button type="submit" className="button" disabled={submitting || accounts.length === 0}>
        {submitting ? 'Registrando…' : 'Registrar liquidação'}
      </button></div>
    </form>
  )
}
