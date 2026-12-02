import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, money, Notice, PageHeader } from '../../ui'
import './payables.css'

type Account = { id: string; name: string }
type Payment = {
  id: string
  accountName: string
  amount: number
  paidOn: string
  reference: string
  actorName: string
}
type Payable = {
  id: string
  supplierName: string
  reference: string
  amount: number
  paidAmount: number
  outstanding: number
  isOverdue: boolean
  dueDate: string
  voidedAt: string | null
  voidedAmount: number
  payments: Payment[]
}
type SupplierCredit = {
  id: string
  supplierName: string
  purchaseReference: string
  amount: number
  createdAt: string
  settlement: {
    accountName: string
    reference: string
    settledOn: string
    actorName: string
  } | null
}
type PayablesData = { payables: Payable[]; accounts: Account[]; credits: SupplierCredit[] }
type Feedback = { tone: 'success' | 'error'; text: string }

const storeDateFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
})

function storeDateValue(date = new Date()) {
  const parts = storeDateFormat.formatToParts(date)
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
}

function formatDay(date: string) {
  return date.split('-').reverse().join('/')
}

export function PayablesPage() {
  const [data, setData] = useState<PayablesData>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const selected = data?.payables.find((payable) => payable.id === selectedId)

  useEffect(() => {
    const request = new AbortController()
    const options = { signal: request.signal }
    Promise.all([
      api<Payable[]>('/finance/payables', options),
      api<Account[]>('/finance/accounts', options),
      api<SupplierCredit[]>('/finance/supplier-credits', options),
    ]).then(([payables, accounts, credits]) => {
      if (!request.signal.aborted) setData({ payables, accounts, credits })
    }).catch((failure: unknown) => {
      if (!request.signal.aborted) setError(errorMessage(failure))
    })
    return () => request.abort()
  }, [revision])

  function update(payable: Payable) {
    setData((current) => current && {
      ...current,
      payables: current.payables.map((item) => item.id === payable.id ? payable : item),
    })
  }

  function updateCredit(credit: SupplierCredit) {
    setData((current) => current && {
      ...current,
      credits: current.credits.map((item) => item.id === credit.id ? credit : item),
    })
  }

  return (
    <div className="page">
      <PageHeader title="Contas a pagar" />
      {error ? (
        <div className="stack">
          <Notice tone="error">{error}</Notice>
          <div><button type="button" className="button button--secondary" onClick={() => {
            setError('')
            setRevision((current) => current + 1)
          }}>Tentar novamente</button></div>
        </div>
      ) : !data ? <Notice>Carregando obrigações…</Notice> : (
        <>
          <section className="panel stack" aria-labelledby="payables-title">
            <h2 id="payables-title">Obrigações a pagar</h2>
            {!data.payables.length ? <Notice>Nenhuma obrigação encontrada.</Notice> : (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Lista de contas a pagar">
                <table aria-labelledby="payables-title">
                  <thead><tr>
                    <th scope="col">Referência</th><th scope="col">Fornecedor</th><th scope="col">Vencimento</th>
                    <th scope="col">Valor original</th><th scope="col">Em aberto</th><th scope="col">Situação</th>
                    <th scope="col">Ação</th>
                  </tr></thead>
                  <tbody>{data.payables.map((payable) => (
                    <tr key={payable.id}>
                      <td>{payable.reference}</td><td>{payable.supplierName}</td>
                      <td><time dateTime={payable.dueDate}>{formatDay(payable.dueDate)}</time></td>
                      <td>{money.format(payable.amount)}</td><td>{money.format(payable.outstanding)}</td>
                      <td><span className={payable.isOverdue ? 'badge payable-overdue' : 'badge'}>
                        {payable.voidedAt ? 'Encerrada por correção' : payable.isOverdue ? 'Vencida'
                          : payable.outstanding > 0 ? 'Em aberto' : 'Paga'}
                      </span></td>
                      <td><button type="button" className="button button--secondary" onClick={() => setSelectedId(payable.id)}
                        aria-label={`Abrir obrigação ${payable.reference}`}>Abrir</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
          {selected && <PayableDetails key={selected.id} payable={selected} accounts={data.accounts}
            onChanged={update} onClose={() => setSelectedId(undefined)} />}
          <SupplierCredits credits={data.credits} accounts={data.accounts} onSettled={updateCredit} />
        </>
      )}
    </div>
  )
}

function PayableDetails({ payable, accounts, onChanged, onClose }: {
  payable: Payable
  accounts: Account[]
  onChanged: (payable: Payable) => void
  onClose: () => void
}) {
  const [pending, setPending] = useState<'pay' | 'reload'>()
  const [feedback, setFeedback] = useState<Feedback>()
  const lastAttempt = useRef<{ id: string; body: string } | null>(null)
  const today = storeDateValue()

  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const values = new FormData(form)
    const body = JSON.stringify({
      amount: Number(values.get('amount')),
      accountId: values.get('accountId'),
      reference: String(values.get('reference')).trim(),
      paidOn: values.get('paidOn'),
    })
    if (lastAttempt.current?.body !== body) lastAttempt.current = { id: crypto.randomUUID(), body }
    setPending('pay')
    setFeedback(undefined)
    try {
      const updated = await api<Payable>(`/finance/payables/${payable.id}/payments/${lastAttempt.current.id}`, {
        method: 'PUT', body,
      })
      lastAttempt.current = null
      form.reset()
      onChanged(updated)
      setFeedback({ tone: 'success', text: 'Pagamento registrado.' })
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  async function reload() {
    if (pending) return
    setPending('reload')
    setFeedback(undefined)
    try {
      onChanged(await api<Payable>('/finance/payables/' + payable.id))
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  return (
    <section className="panel stack" aria-labelledby="payable-details-title">
      <div className="panel-header">
        <div>
          <h2 id="payable-details-title">Obrigação {payable.reference}</h2>
          <p className="muted">{payable.supplierName}</p>
        </div>
        <button type="button" className="button button--quiet" disabled={!!pending} onClick={onClose}>Fechar detalhes</button>
      </div>
      <dl className="payable-totals">
        <div><dt>Valor original</dt><dd>{money.format(payable.amount)}</dd></div>
        <div><dt>Valor pago</dt><dd>{money.format(payable.paidAmount)}</dd></div>
        <div><dt>Saldo em aberto</dt><dd>{money.format(payable.outstanding)}</dd></div>
        {payable.voidedAt && <div><dt>Saldo cancelado</dt><dd>{money.format(payable.voidedAmount)}</dd></div>}
      </dl>
      {payable.voidedAt && <p>Encerrada por correção em {dateTime.format(new Date(payable.voidedAt))}.</p>}
      {payable.outstanding > 0 && (
        <form className="stack" aria-labelledby="payment-title" onSubmit={(event) => void pay(event)}>
          <h3 id="payment-title">Registrar pagamento</h3>
          <div className="form-grid">
            <label className="field">
              <span>Valor do pagamento</span>
              <input name="amount" type="number" inputMode="decimal" min={0.01} max={payable.outstanding}
                step={0.01} required disabled={!!pending} />
            </label>
            <label className="field">
              <span>Conta de saída</span>
              <select name="accountId" defaultValue="" required disabled={!!pending}>
                <option value="" disabled>Selecione a conta</option>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Data do pagamento</span>
              <input name="paidOn" type="date" defaultValue={today} max={today} required disabled={!!pending} />
            </label>
            <label className="field">
              <span>Referência do pagamento</span>
              <input name="reference" maxLength={80} required disabled={!!pending} />
            </label>
          </div>
          <div><button className="button" type="submit" disabled={!!pending}>
            {pending === 'pay' ? 'Registrando…' : 'Registrar pagamento'}
          </button></div>
        </form>
      )}
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
      {feedback?.tone === 'error' && (
        <div><button type="button" className="button button--secondary" disabled={!!pending} onClick={() => void reload()}>
          {pending === 'reload' ? 'Recarregando…' : 'Recarregar obrigação'}
        </button></div>
      )}
      <section className="stack" aria-labelledby="payment-history-title">
        <h3 id="payment-history-title">Histórico de pagamentos</h3>
        {!payable.payments.length ? <Notice>Nenhum pagamento registrado.</Notice> : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Pagamentos registrados">
            <table aria-labelledby="payment-history-title">
              <thead><tr>
                <th scope="col">Data</th><th scope="col">Conta de saída</th><th scope="col">Valor</th>
                <th scope="col">Referência</th><th scope="col">Responsável</th>
              </tr></thead>
              <tbody>{payable.payments.map((payment) => (
                <tr key={payment.id}>
                  <td><time dateTime={payment.paidOn}>{formatDay(payment.paidOn)}</time></td>
                  <td>{payment.accountName}</td><td>{money.format(payment.amount)}</td>
                  <td>{payment.reference}</td><td>{payment.actorName}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}

function SupplierCredits({ credits, accounts, onSettled }: {
  credits: SupplierCredit[]
  accounts: Account[]
  onSettled: (credit: SupplierCredit) => void
}) {
  const [selectedId, setSelectedId] = useState<string>()
  const [feedback, setFeedback] = useState<Feedback>()
  const selected = credits.find((entry) => entry.id === selectedId && !entry.settlement)

  return (
    <section className="panel stack" aria-labelledby="supplier-credits-title">
      <h2 id="supplier-credits-title">Créditos com fornecedores</h2>
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
      {credits.length === 0 ? <Notice>Nenhum crédito com fornecedor.</Notice> : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Histórico de créditos com fornecedores">
          <table aria-labelledby="supplier-credits-title">
            <thead><tr>
              <th scope="col">Compra corrigida</th><th scope="col">Fornecedor</th><th scope="col">Valor</th>
              <th scope="col">Situação</th><th scope="col">Liquidação</th>
            </tr></thead>
            <tbody>{credits.map((credit) => (
              <tr key={credit.id}>
                <td>{credit.purchaseReference}</td><td>{credit.supplierName}</td><td>{money.format(credit.amount)}</td>
                <td><span className="badge">{credit.settlement ? 'Liquidado' : 'Pendente'}</span></td>
                <td>{credit.settlement ? (
                  <>
                    <time dateTime={credit.settlement.settledOn}>{formatDay(credit.settlement.settledOn)}</time>
                    {' · '}{credit.settlement.accountName}
                    <span className="payable-settlement-detail">{credit.settlement.reference} · {credit.settlement.actorName}</span>
                  </>
                ) : (
                  <button type="button" className="button button--secondary" disabled={!!selected}
                    aria-label={'Liquidar crédito ' + credit.purchaseReference} onClick={() => {
                      setSelectedId(credit.id)
                      setFeedback(undefined)
                    }}>Liquidar crédito</button>
                )}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {selected && <SupplierCreditForm key={selected.id} credit={selected} accounts={accounts}
        onClose={() => setSelectedId(undefined)} onSaved={(credit) => {
          setSelectedId(undefined)
          onSettled(credit)
          setFeedback({ tone: 'success', text: 'Liquidação do crédito registrada.' })
        }} />}
    </section>
  )
}

const referencePattern = '(?!(?:[._\\-]*[0-9]){13}[0-9._\\-]*$)[A-Za-z0-9._\\-]+'

function SupplierCreditForm({ credit, accounts, onSaved, onClose }: {
  credit: SupplierCredit
  accounts: Account[]
  onSaved: (credit: SupplierCredit) => void
  onClose: () => void
}) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const today = storeDateValue()

  async function settle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      onSaved(await api<SupplierCredit>('/finance/supplier-credits/' + credit.id + '/settlement', {
        method: 'PUT',
        body: JSON.stringify({
          accountId: form.get('accountId'),
          reference: String(form.get('reference') ?? '').trim(),
          settledOn: form.get('settledOn'),
        }),
      }))
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="stack" aria-labelledby="supplier-credit-settlement-title" onSubmit={(event) => void settle(event)}>
      <h3 id="supplier-credit-settlement-title">Liquidar crédito com fornecedor</h3>
      <p className="muted">{credit.purchaseReference} · {money.format(credit.amount)}</p>
      <div className="form-grid">
        <label className="field"><span>Conta de destino</span>
          <select name="accountId" defaultValue="" required disabled={pending}>
            <option value="" disabled>Selecione a conta</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Referência da liquidação do fornecedor</span>
          <input name="reference" pattern={referencePattern} maxLength={80} required disabled={pending}
            title="Informe a referência operacional com letras, números, pontos, hífens ou sublinhados." />
        </label>
        <label className="field"><span>Data da liquidação do fornecedor</span>
          <input name="settledOn" type="date" min={storeDateValue(new Date(credit.createdAt))} max={today}
            defaultValue={today} required disabled={pending} />
        </label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="actions">
        <button type="submit" className="button" disabled={pending || !accounts.length}>
          {pending ? 'Registrando…' : 'Registrar liquidação do crédito'}
        </button>
        <button type="button" className="button button--secondary" disabled={pending} onClick={onClose}>Voltar</button>
      </div>
    </form>
  )
}
