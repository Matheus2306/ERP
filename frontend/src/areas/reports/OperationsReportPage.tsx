import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import { api, errorMessage } from '../../api'
import { money, Notice, PageHeader, storeDateValue } from '../../ui'
import { readOrigin, type SourceDocument } from './reportDocuments'
import {
  reportDate, reportMovementLabels, shortDocumentId,
  type OperationsReport, type Origin, type PendingEntry, type ReportEntry,
} from './types'
import './operations.css'

const views = [
  ['sales', 'Vendas'],
  ['receipts', 'Recebimentos'],
  ['supplier', 'Fornecedores'],
  ['pending', 'Pendências'],
  ['stock', 'Estoque'],
  ['cash', 'Caixa'],
] as const

const entryLabels: Record<string, string> = {
  sale: 'Venda confirmada',
  cancellation: 'Cancelamento',
  return: 'Devolução',
  'cash-receipt': 'Venda em dinheiro',
  'cash-reversal': 'Estorno em dinheiro',
  'cash-refund': 'Restituição em dinheiro',
  'pix-receipt': 'Crédito de Pix',
  'card-settlement': 'Liquidação de cartão',
  'customer-refund': 'Restituição ao cliente',
  'supplier-payment': 'Pagamento ao fornecedor',
  'supplier-refund': 'Crédito recebido do fornecedor',
  payable: 'Conta a pagar',
  'card-receivable': 'Cartão a receber',
  'opening-receivable': 'Título inicial a receber',
  'supplier-credit': 'Crédito com fornecedor',
}

const pageSize = 50
const oneDay = 24 * 60 * 60 * 1000
const dateFields = [
  { name: 'from', label: 'Data inicial' },
  { name: 'to', label: 'Data final' },
] as const

type View = typeof views[number][0]
type Range = { from: string; to: string }
type PeriodError = { field: keyof Range; message: string }
type QueryResult = { request: Range; data: OperationsReport } | { request: Range; error: string }
type SourceRequest = { origin: Origin; label: string }
type SourceResult = { request: SourceRequest; data: SourceDocument } | { request: SourceRequest; error: string }
type OpenDocument = (origin: Origin, label: string, event: MouseEvent<HTMLButtonElement>) => void
type Facts = Array<[string, string]>

function checkPeriod({ from, to }: Range, today: string): PeriodError | undefined {
  if (!from) return { field: 'from', message: 'Informe a data inicial.' }
  if (!to) return { field: 'to', message: 'Informe a data final.' }
  if (from > today) return { field: 'from', message: 'A data inicial não pode ser futura.' }
  if (to > today) return { field: 'to', message: 'A data final não pode ser futura.' }
  if (from > to) return { field: 'to', message: 'A data final deve ser igual ou posterior à data inicial' }
  if (Date.parse(to) - Date.parse(from) >= 366 * oneDay) {
    return { field: 'to', message: 'Escolha um período de até 366 dias.' }
  }
}

function Metrics({ values, featured = false }: { values: Facts; featured?: boolean }) {
  return (
    <dl className={featured ? 'operations-metrics operations-metrics--featured' : 'operations-metrics'}>
      {values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}

function DateCell({ value }: { value: string | null }) {
  return value ? <time dateTime={value}>{reportDate(value)}</time> : <>—</>
}

function ReportTable<T>({ label, columns, rows, identity, cells, empty = 'Nenhum registro nesta consulta.' }: {
  label: string
  columns: string[]
  rows: T[]
  identity: (row: T, index: number) => string | number
  cells: (row: T) => ReactNode
  empty?: string
}) {
  const [visible, setVisible] = useState(pageSize)
  if (rows.length === 0) return <Notice>{empty}</Notice>

  return (
    <>
      <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
        <table aria-label={label}>
          <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, visible).map((row, index) => <tr key={identity(row, index)}>{cells(row)}</tr>)}
          </tbody>
        </table>
      </div>
      {visible < rows.length && (
        <div className="operations-more">
          <p className="muted">Mostrando {visible} de {rows.length} registros.</p>
          <button type="button" className="button button--secondary" onClick={() => setVisible((current) => current + pageSize)}>
            Mostrar mais
          </button>
        </div>
      )}
    </>
  )
}

function OriginButton({ origin, label, onOpen }: { origin: Origin; label: string; onOpen: OpenDocument }) {
  return (
    <button className="button button--secondary operations-origin" type="button" aria-label={'Ver documento ' + label}
      onClick={(event) => onOpen(origin, label, event)}>
      Ver documento
    </button>
  )
}

function PostingsTable({ title, entries, onOpen, showAccount = false, showFee = false }: {
  title: string
  entries: ReportEntry[]
  onOpen: OpenDocument
  showAccount?: boolean
  showFee?: boolean
}) {
  const columns = ['Data', 'Movimento', 'Referência', ...(showAccount ? ['Conta'] : []), ...(showFee ? ['Taxa'] : []), 'Valor', 'Documento']
  return (
    <ReportTable label={title} columns={columns} rows={entries} identity={(entry) => entry.kind + ':' + entry.id}
      cells={(entry) => (
        <>
          <td className="operations-nowrap"><DateCell value={entry.date} /></td>
          <td>{entryLabels[entry.kind] ?? entry.kind}</td>
          <td>{entry.label}</td>
          {showAccount && <td>{entry.account ?? '—'}</td>}
          {showFee && <td className="operations-nowrap">{entry.fee == null ? '—' : money.format(entry.fee)}</td>}
          <td className="operations-nowrap">{money.format(entry.amount)}</td>
          <td><OriginButton origin={entry.origin} label={entry.label} onOpen={onOpen} /></td>
        </>
      )} />
  )
}

function PendingTable({ entries, onOpen }: { entries: PendingEntry[]; onOpen: OpenDocument }) {
  return (
    <ReportTable label="Pendências em aberto" columns={['Tipo', 'Referência', 'Vencimento', 'Valor pendente', 'Documento']}
      rows={entries} identity={(entry) => entry.kind + ':' + entry.id} empty="Nenhuma pendência na data final."
      cells={(entry) => (
        <>
          <td>{entryLabels[entry.kind] ?? entry.kind}</td><td>{entry.label}</td>
          <td className="operations-nowrap"><DateCell value={entry.dueDate} /></td>
          <td className="operations-nowrap">{money.format(entry.amount)}</td>
          <td><OriginButton origin={entry.origin} label={entry.label} onOpen={onOpen} /></td>
        </>
      )} />
  )
}

function StockReport({ stock, onOpen }: { stock: OperationsReport['stock']; onOpen: OpenDocument }) {
  const [search, setSearch] = useState('')
  const term = search.trim().toLocaleLowerCase('pt-BR')
  const matches = (code: string, name: string) => (code + ' ' + name).toLocaleLowerCase('pt-BR').includes(term)
  const products = stock.items.filter((item) => matches(item.sku, item.name))
  const movements = stock.movements.filter((item) => matches(item.sku, item.productName))

  return (
    <section className="panel stack" aria-labelledby="operations-stock-title">
      <div className="panel-header operations-stock-heading">
        <div>
          <h2 id="operations-stock-title">Estoque</h2>
          <p className="muted">Saldos atuais e movimentos do período selecionado.</p>
        </div>
        <label className="field"><span>Filtrar por SKU ou produto</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
        </label>
      </div>
      <h3>Saldos de estoque</h3>
      <ReportTable key={'balance-' + term} label="Saldos de estoque" columns={['SKU', 'Produto', 'Situação', 'Saldo atual', 'Documento']}
        rows={products} identity={(product) => product.id} cells={(product) => (
          <>
            <td>{product.sku}</td><td>{product.name}</td><td>{product.active ? 'Ativo' : 'Inativo'}</td>
            <td className="operations-nowrap">{product.onHand.toLocaleString('pt-BR')} {product.unit.toLowerCase()}.</td>
            <td><OriginButton origin={{ kind: 'stock', id: product.id }} label={product.sku + ' · ' + product.name} onOpen={onOpen} /></td>
          </>
        )} />
      <h3>Movimentos de estoque</h3>
      <ReportTable key={'movement-' + term} label="Movimentos de estoque"
        columns={['Data', 'SKU e produto', 'Movimento', 'Quantidade', 'Saldo após', 'Motivo', 'Documento']}
        rows={movements} identity={(entry) => entry.id} cells={(entry) => {
          const label = reportMovementLabels[entry.kind] ?? entry.kind
          return (
            <>
              <td className="operations-nowrap"><DateCell value={entry.at} /></td>
              <td>{entry.sku} · {entry.productName}</td><td>{label}</td>
              <td className="operations-nowrap">{entry.quantity.toLocaleString('pt-BR')}</td>
              <td className="operations-nowrap">{entry.balanceAfter.toLocaleString('pt-BR')}</td><td>{entry.reason ?? '—'}</td>
              <td><OriginButton origin={entry.origin} label={label + ' · ' + entry.sku + ' · ' + shortDocumentId(entry.id)} onOpen={onOpen} /></td>
            </>
          )
        }} />
    </section>
  )
}

function ReportView({ view, report, onOpen }: { view: View; report: OperationsReport; onOpen: OpenDocument }) {
  switch (view) {
    case 'sales':
      return (
        <section className="panel stack" aria-labelledby="operations-sales-title">
          <h2 id="operations-sales-title">Vendas</h2>
          <Metrics values={[
            ['Vendas confirmadas', money.format(report.sales.gross)], ['Cancelamentos', money.format(report.sales.cancellations)],
            ['Devoluções', money.format(report.sales.returns)],
          ]} />
          <PostingsTable title="Lançamentos de vendas" entries={report.sales.entries} onOpen={onOpen} />
        </section>
      )
    case 'receipts':
      return (
        <section className="panel stack" aria-labelledby="operations-receipts-title">
          <h2 id="operations-receipts-title">Recebimentos</h2>
          <Metrics values={[
            ['Dinheiro', money.format(report.receipts.cash)], ['Pix', money.format(report.receipts.pix)],
            ['Cartão bruto', money.format(report.receipts.cardGross)], ['Taxas de cartão', money.format(report.receipts.cardFee)],
            ['Cartão líquido', money.format(report.receipts.cardNet)], ['Restituições', money.format(report.receipts.refunds)],
          ]} />
          <PostingsTable title="Lançamentos de recebimentos" entries={report.receipts.entries} onOpen={onOpen} showAccount showFee />
        </section>
      )
    case 'supplier':
      return (
        <section className="panel stack" aria-labelledby="operations-supplier-title">
          <h2 id="operations-supplier-title">Fornecedores</h2>
          <Metrics values={[
            ['Pagamentos a fornecedores', money.format(report.supplier.paid)],
            ['Créditos recebidos', money.format(report.supplier.recovered)],
          ]} />
          <PostingsTable title="Lançamentos de fornecedores" entries={report.supplier.entries} onOpen={onOpen} showAccount />
        </section>
      )
    case 'pending':
      return (
        <section className="panel stack" aria-labelledby="operations-pending-title">
          <div>
            <h2 id="operations-pending-title">Pendências</h2>
            <p className="muted">Posição em <DateCell value={report.to} />.</p>
          </div>
          <Metrics values={[
            ['Contas a pagar', money.format(report.pending.payables)], ['Cartões a receber', money.format(report.pending.cardReceivables)],
            ['A receber da abertura', money.format(report.pending.openingReceivables)],
            ['Créditos com fornecedores', money.format(report.pending.supplierCredits)],
            ['Restituições a clientes', money.format(report.pending.customerRefunds)],
          ]} />
          <PendingTable entries={report.pending.entries} onOpen={onOpen} />
        </section>
      )
    case 'stock': return <StockReport stock={report.stock} onOpen={onOpen} />
    case 'cash':
      return (
        <section className="panel stack">
          <h2>Fechamentos de caixa</h2>
          <ReportTable label="Fechamentos de caixa" columns={['Fechado em', 'Operador de abertura', 'Esperado', 'Contado', 'Diferença', 'Documento']}
            rows={report.cashSessions} identity={(session) => session.id} cells={(session) => (
              <>
                <td className="operations-nowrap"><DateCell value={session.closedAt} /></td><td>{session.openedByName}</td>
                <td className="operations-nowrap">{money.format(session.expectedAmount)}</td>
                <td className="operations-nowrap">{money.format(session.countedAmount)}</td>
                <td className="operations-nowrap">{money.format(session.difference)}</td>
                <td><OriginButton origin={session.origin} label={'caixa ' + session.openedByName + ' · ' + shortDocumentId(session.id)} onOpen={onOpen} /></td>
              </>
            )} />
        </section>
      )
  }
}

function OriginPanel({ request, result, onClose, openRelated }: {
  request: SourceRequest
  result: SourceResult | null
  onClose: () => void
  openRelated: (request: SourceRequest) => void
}) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    titleRef.current?.focus()
  }, [request])
  const current = result?.request === request ? result : null
  const document = current && 'data' in current ? current.data : null
  const related = document?.related

  return (
    <section className="panel stack operations-document" aria-labelledby="operations-source-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}>
      <div className="panel-header">
        <h2 id="operations-source-title" ref={titleRef} tabIndex={-1}>Documento de origem</h2>
        <button type="button" className="button button--secondary" onClick={onClose}>Fechar documento</button>
      </div>
      {!current && <Notice>Carregando documento…</Notice>}
      {current && 'error' in current && <Notice tone="error">{current.error}</Notice>}
      {document && (
        <>
          <div>
            <h3>{document.title}</h3>
            <p className="muted operations-reference">{document.reference}</p>
          </div>
          <p className="muted operations-document-date">Situação atual do documento.</p>
          <dl className="operations-facts">
            {document.fields.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          </dl>
          {document.table && (
            <ReportTable label={document.table.label} columns={document.table.columns} rows={document.table.rows}
              identity={(_, index) => index} cells={(row) => row.map((value, index) => <td key={index}>{value}</td>)} />
          )}
          {related && <div>
            <button type="button" className="button button--secondary"
              onClick={() => openRelated({ origin: related.origin, label: related.label })}>{related.label}</button>
          </div>}
        </>
      )}
    </section>
  )
}

export function OperationsReportPage() {
  const today = storeDateValue()
  const [input, setInput] = useState<Range>(() => ({ from: today, to: today }))
  const [query, setQuery] = useState(input)
  const [result, setResult] = useState<QueryResult | null>(null)
  const [view, setView] = useState<View>('sales')
  const [filterError, setFilterError] = useState<PeriodError>()
  const [source, setSource] = useState<SourceRequest | null>(null)
  const [sourceResponse, setSourceResponse] = useState<SourceResult | null>(null)
  const sourceButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const request = new AbortController()
    const search = new URLSearchParams(query)
    api<OperationsReport>('/reports/operations?' + search, { signal: request.signal })
      .then((data) => {
        if (!request.signal.aborted) setResult({ request: query, data })
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setResult({ request: query, error: errorMessage(error) })
      })
    return () => request.abort()
  }, [query])

  useEffect(() => {
    if (!source) return
    const request = new AbortController()
    readOrigin(source.origin, source.label, request.signal)
      .then((data) => {
        if (!request.signal.aborted) setSourceResponse({ request: source, data })
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setSourceResponse({ request: source, error: errorMessage(error) })
      })
    return () => request.abort()
  }, [source])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const error = checkPeriod(input, storeDateValue())
    setFilterError(error)
    if (error) {
      const field = event.currentTarget.elements.namedItem(error.field)
      if (field instanceof HTMLInputElement) field.focus()
      return
    }
    setSource(null)
    setQuery({ ...input })
  }

  const openSource: OpenDocument = (origin, label, event) => {
    sourceButton.current = event.currentTarget
    setSource({ origin, label })
  }

  function closeSource() {
    setSource(null)
    sourceButton.current?.focus()
  }

  const current = result?.request === query ? result : null
  const report = current && 'data' in current ? current.data : null
  return (
    <div className="page">
      <PageHeader title="Relatórios operacionais" />
      <section className="panel stack" aria-labelledby="operations-period-title">
        <h2 id="operations-period-title">Período</h2>
        <form className="operations-filter" onSubmit={submit} noValidate>
          {dateFields.map(({ name, label }) => {
            const id = 'operations-date-' + name
            const error = filterError?.field === name ? filterError.message : undefined
            return (
              <div className="field" key={name}>
                <label htmlFor={id}>{label}</label>
                <input id={id} name={name} type="date" required value={input[name]} max={today}
                  aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-error' : undefined}
                  onChange={(event) => setInput({ ...input, [name]: event.currentTarget.value })} />
                {error && <span className="operations-date-error" id={id + '-error'} role="alert">{error}</span>}
              </div>
            )
          })}
          <button type="submit" className="button" disabled={!current}>Aplicar período</button>
        </form>
      </section>

      {!current && <Notice>Consultando relatórios…</Notice>}
      {current && 'error' in current && <Notice tone="error">{current.error}</Notice>}
      {report && (
        <>
          <section className="panel stack operations-summary" aria-labelledby="operations-summary-title">
            <div className="panel-header">
              <h2 id="operations-summary-title">Resumo do período</h2>
              <p className="muted"><DateCell value={report.from} /> a <DateCell value={report.to} /></p>
            </div>
            <Metrics featured values={[
              ['Vendas líquidas', money.format(report.sales.net)],
              ['Recebimentos líquidos', money.format(report.receipts.net)],
              ['A receber', money.format(report.pending.cardReceivables + report.pending.openingReceivables)],
            ]} />
            <p className="muted">O valor a receber reúne cartões e títulos iniciais em aberto na data final.</p>
          </section>
          <nav className="operations-sections" aria-label="Seções do relatório">
            {views.map(([id, text]) => (
              <button type="button" key={id} aria-pressed={id === view}
                className={id === view ? 'button' : 'button button--secondary'}
                onClick={() => { setView(id); setSource(null) }}>{text}</button>
            ))}
          </nav>
          {source && <OriginPanel request={source} result={sourceResponse} onClose={closeSource} openRelated={setSource} />}
          <ReportView key={view + ':' + report.from + ':' + report.to} view={view} report={report} onOpen={openSource} />
        </>
      )}
    </div>
  )
}
