import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, money, Notice, PageHeader } from '../../ui'
import './opening-loads.css'

type Kind = 'stock' | 'payable' | 'receivable'
type OpeningStock = { kind: 'stock'; code: string; quantity: number }
type OpeningTitle = { kind: 'payable' | 'receivable'; code: string; reference: string; amount: number; dueDate: string }
type OpeningRow = OpeningStock | OpeningTitle
type OpeningPayload = { origin: string; cutoffDate: string; rows: OpeningRow[] }
type PreparedLoad = { id: string; payload: OpeningPayload }
type FormRow = {
  id: string; kind: Kind; code: string; quantity: string; reference: string; amount: string; dueDate: string
}
type Totals = { stockUnits: number; payableTotal: number; receivableTotal: number }
type LoadSummary = Totals & {
  id: string; origin: string; cutoffDate: string; createdAt: string; actorId: string; actorName: string
}
type Load = LoadSummary & { rows: Array<OpeningRow & { recordId: string; status: 'created' | 'reused' }> }

const kindLabels: Record<Kind, string> = {
  stock: 'Estoque',
  payable: 'Conta a pagar',
  receivable: 'Conta a receber',
}

const codeLabels: Record<Kind, string> = {
  stock: 'SKU',
  payable: 'Código do fornecedor',
  receivable: 'Código do cliente',
}

const dayInStore = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
})

function newRow(): FormRow {
  return { id: crypto.randomUUID(), kind: 'stock', code: '', quantity: '', reference: '', amount: '', dueDate: '' }
}

function dateLabel(day: string) {
  return day.split('-').reverse().join('/')
}

function totals(rows: OpeningRow[]): Totals {
  const result = { stockUnits: 0, payableTotal: 0, receivableTotal: 0 }
  for (const row of rows) {
    if (row.kind === 'stock') result.stockUnits += row.quantity
    else if (row.kind === 'payable') result.payableTotal += row.amount
    else result.receivableTotal += row.amount
  }
  return result
}

function TotalsList({ stockUnits, payableTotal, receivableTotal }: Totals) {
  return (
    <dl className="opening-totals">
      <div><dt>Estoque de abertura</dt><dd>{stockUnits.toLocaleString('pt-BR')} un.</dd></div>
      <div><dt>A pagar na abertura</dt><dd>{money.format(payableTotal)}</dd></div>
      <div><dt>A receber na abertura</dt><dd>{money.format(receivableTotal)}</dd></div>
    </dl>
  )
}

function OpeningRowsTable({ rows, label }: {
  rows: Array<OpeningRow & { recordId?: string; status?: 'created' | 'reused' }>
  label: string
}) {
  const reconciled = rows.some((row) => row.recordId !== undefined)
  return (
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table aria-label={label}>
        <thead><tr>
          <th scope="col">Tipo</th><th scope="col">SKU ou código</th><th scope="col">Referência</th>
          <th scope="col">Quantidade ou valor</th><th scope="col">Vencimento</th>
          {reconciled && <th scope="col">Conciliação</th>}
        </tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={JSON.stringify([row.kind, row.code, row.recordId ?? (row.kind === 'stock' ? '' : row.reference)])}>
              <td>{kindLabels[row.kind]}</td><td>{row.code}</td>
              <td>{row.kind === 'stock' ? '—' : row.reference}</td>
              <td>{row.kind === 'stock' ? row.quantity.toLocaleString('pt-BR') + ' un.' : money.format(row.amount)}</td>
              <td>{row.kind === 'stock' ? '—' : <time dateTime={row.dueDate}>{dateLabel(row.dueDate)}</time>}</td>
              {reconciled && <td>
                {row.status === 'reused' ? 'Abertura existente conciliada' : 'Lançamento criado'}
                <code className="opening-document">{row.recordId}</code>
              </td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function OpeningLoadsPage() {
  const [today] = useState(() => dayInStore.format())
  const [origin, setOrigin] = useState('')
  const [cutoff, setCutoff] = useState(today)
  const [rows, setRows] = useState<FormRow[]>(() => [newRow()])
  const [prepared, setPrepared] = useState<PreparedLoad | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<LoadSummary[] | null>(null)
  const [historyError, setHistoryError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [detail, setDetail] = useState<Load | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  useEffect(() => {
    const request = new AbortController()
    api<LoadSummary[]>('/opening-loads', { signal: request.signal })
      .then((loads) => {
        if (!request.signal.aborted) setHistory(loads)
      })
      .catch((failure: unknown) => {
        if (!request.signal.aborted) setHistoryError(errorMessage(failure))
      })
    return () => request.abort()
  }, [refresh])

  function changeRow(id: string, values: Partial<FormRow>) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...values } : row))
  }

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payloadRows: OpeningRow[] = rows.map((row) => {
      const code = row.code.trim().toUpperCase()
      return row.kind === 'stock'
        ? { kind: row.kind, code, quantity: Number(row.quantity) }
        : { kind: row.kind, code, reference: row.reference.trim(), amount: Number(row.amount), dueDate: row.dueDate }
    })
    const identities = new Set(payloadRows.map((row) => JSON.stringify([
      row.kind, row.kind === 'receivable' ? '' : row.code, row.kind === 'stock' ? '' : row.reference.toUpperCase(),
    ])))
    if (identities.size !== rows.length) {
      setError('Retire produtos ou títulos repetidos antes de conferir a carga.')
      return
    }
    if (!origin.trim() || payloadRows.some((row) => !row.code || (row.kind !== 'stock' && !row.reference))) {
      setError('Preencha a origem, o SKU ou código e as referências dos títulos.')
      return
    }

    setNotice('')
    setError('')
    setPrepared({ id: crypto.randomUUID(), payload: { origin: origin.trim(), cutoffDate: cutoff, rows: payloadRows } })
  }

  async function confirm() {
    if (!prepared || saving) return
    setSaving(true)
    setError('')
    try {
      const result = await api<Load>('/opening-loads/' + prepared.id, {
        method: 'PUT', body: JSON.stringify(prepared.payload),
      })
      setHistory((current) => current?.some(({ id }) => id === result.id) ? current : [result, ...(current ?? [])])
      setRefresh((current) => current + 1)
      setDetail(result)
      setNotice('Carga de abertura conciliada.')
      setPrepared(null)
      setOrigin('')
      setCutoff(today)
      setRows([newRow()])
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  async function openLoad(id: string) {
    setDetailLoading(true)
    setDetail(null)
    setNotice('')
    setHistoryError('')
    try {
      setDetail(await api<Load>('/opening-loads/' + id))
    } catch (failure) {
      setHistoryError(errorMessage(failure))
    } finally {
      setDetailLoading(false)
    }
  }

  return (
    <div className="page">
      <PageHeader title="Saldos de abertura" />
      {notice && <Notice tone="success">{notice}</Notice>}
      <section className="panel stack" aria-labelledby="opening-form">
        <h2 id="opening-form">{prepared ? 'Conferir carga' : 'Nova carga de abertura'}</h2>
        {!prepared ? (
          <form className="stack" onSubmit={prepare}>
            <div className="form-grid">
              <label className="field"><span>Origem dos dados</span>
                <input value={origin} maxLength={120} required onChange={(event) => setOrigin(event.currentTarget.value)} />
              </label>
              <label className="field"><span>Data de corte</span>
                <input value={cutoff} type="date" max={today} required onChange={(event) => setCutoff(event.currentTarget.value)} />
              </label>
            </div>
            <p className="muted">Informe os saldos positivos e os títulos pendentes na data de corte. Use os códigos atuais do cadastro.</p>
            {rows.map((row, index) => (
              <fieldset className="opening-row" key={row.id}>
                <legend>Linha {index + 1}</legend>
                <div className="opening-row-fields">
                  <label className="field"><span>Tipo de saldo</span>
                    <select value={row.kind}
                      onChange={(event) => changeRow(row.id, { kind: event.currentTarget.value as Kind, code: '' })}>
                      {Object.entries(kindLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                    </select>
                  </label>
                  <label className="field"><span>{codeLabels[row.kind]}</span>
                    <input value={row.code} maxLength={row.kind === 'stock' ? 50 : 40} required
                      onChange={(event) => changeRow(row.id, { code: event.currentTarget.value })} />
                  </label>
                  {row.kind === 'stock' ? (
                    <label className="field"><span>Quantidade</span>
                      <input type="number" min={1} max={1000000} step={1} required value={row.quantity}
                        onChange={(event) => changeRow(row.id, { quantity: event.currentTarget.value })} />
                    </label>
                  ) : (
                    <>
                      <label className="field"><span>Referência</span>
                        <input value={row.reference} maxLength={row.kind === 'receivable' ? 80 : 100} required
                          onChange={(event) => changeRow(row.id, { reference: event.currentTarget.value })} />
                      </label>
                      <label className="field"><span>Valor (R$)</span>
                        <input type="number" min="0.01" max="9999999.99" step="0.01" inputMode="decimal" required
                          value={row.amount} onChange={(event) => changeRow(row.id, { amount: event.currentTarget.value })} />
                      </label>
                      <label className="field"><span>Vencimento</span>
                        <input type="date" required value={row.dueDate}
                          onChange={(event) => changeRow(row.id, { dueDate: event.currentTarget.value })} />
                      </label>
                    </>
                  )}
                  {rows.length > 1 && <button className="button button--quiet" type="button" aria-label={'Remover linha ' + (index + 1)}
                    onClick={() => setRows((current) => current.filter((entry) => entry.id !== row.id))}>Remover</button>}
                </div>
              </fieldset>
            ))}
            <div className="opening-actions">
              <button className="button button--secondary" type="button" disabled={rows.length >= 1000}
                onClick={() => setRows((current) => [...current, newRow()])}>Adicionar linha</button>
              <button className="button" type="submit">Conferir carga</button>
            </div>
          </form>
        ) : (
          <>
            <p><strong>{prepared.payload.origin}</strong> · Corte em {dateLabel(prepared.payload.cutoffDate)}</p>
            <TotalsList {...totals(prepared.payload.rows)} />
            <OpeningRowsTable rows={prepared.payload.rows} label="Linhas para conferência" />
            <div className="opening-actions">
              <button className="button button--secondary" type="button" disabled={saving}
                onClick={() => { setError(''); setPrepared(null) }}>Editar dados</button>
              <button className="button" type="button" disabled={saving || detailLoading} onClick={() => void confirm()}>
                {saving ? 'Confirmando…' : 'Confirmar carga'}
              </button>
            </div>
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </section>
      <section className="panel stack" aria-labelledby="opening-history">
        <div className="panel-header">
          <h2 id="opening-history">Cargas conciliadas</h2>
          <button className="button button--secondary" type="button" onClick={() => {
            setHistoryError('')
            setRefresh((current) => current + 1)
          }}>Atualizar cargas</button>
        </div>
        {historyError && <Notice tone="error">{historyError}</Notice>}
        {!history && !historyError && <Notice>Carregando saldos de abertura…</Notice>}
        {history?.length === 0 && <Notice>Nenhuma carga de abertura registrada.</Notice>}
        {history && history.length > 0 && (
          <div className="table-wrap" role="region" aria-labelledby="opening-history" tabIndex={0}>
            <table aria-labelledby="opening-history">
              <thead><tr>
                <th scope="col">Origem</th><th scope="col">Data de corte</th><th scope="col">Estoque</th>
                <th scope="col">A pagar</th><th scope="col">A receber</th><th scope="col">Ação</th>
              </tr></thead>
              <tbody>
                {history.map((load) => (
                  <tr key={load.id}>
                    <td>{load.origin}</td><td><time dateTime={load.cutoffDate}>{dateLabel(load.cutoffDate)}</time></td>
                    <td>{load.stockUnits.toLocaleString('pt-BR')} un.</td>
                    <td>{money.format(load.payableTotal)}</td><td>{money.format(load.receivableTotal)}</td>
                    <td><button className="button button--secondary" type="button" disabled={detailLoading || saving}
                      aria-label={`Ver carga ${load.origin} de ${dateLabel(load.cutoffDate)}`}
                      onClick={() => void openLoad(load.id)}>Ver carga</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {detailLoading && <Notice>Carregando detalhes da carga…</Notice>}
      </section>
      {detail && (
        <section className="panel stack" aria-labelledby="opening-detail">
          <div>
            <h2 id="opening-detail">{detail.origin}</h2>
            <p className="muted">
              Corte em <time dateTime={detail.cutoffDate}>{dateLabel(detail.cutoffDate)}</time>
              {' · Confirmada por '}{detail.actorName}
              {' em '}<time dateTime={detail.createdAt}>{dateTime.format(new Date(detail.createdAt))}</time>
            </p>
          </div>
          <TotalsList {...detail} />
          <OpeningRowsTable rows={detail.rows} label="Linhas conciliadas" />
        </section>
      )}
    </div>
  )
}
