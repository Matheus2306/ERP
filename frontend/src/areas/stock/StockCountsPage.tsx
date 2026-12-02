import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, Notice, PageHeader } from '../../ui'
import type { Role } from '../access/types'
import type { Product, ProductPage } from '../catalog/types'
import './stock-counts.css'

const number = new Intl.NumberFormat('pt-BR')
const signed = new Intl.NumberFormat('pt-BR', { signDisplay: 'exceptZero' })
const labels = {
  draft: 'Aguardando contagem',
  review: 'Aguardando aprovação',
  matched: 'Conferida',
  approved: 'Ajuste aprovado',
  abandoned: 'Descartada',
} as const

type StockCount = {
  id: string
  productId: string
  sku: string
  productName: string
  status: keyof typeof labels
  expectedOnHand: number
  countedOnHand: number | null
  variance: number | null
  reason: string | null
  createdAt: string
  createdByName: string
  countedAt: string | null
  countedByName: string | null
  approvedAt: string | null
  approvedByName: string | null
  abandonedAt: string | null
  abandonedByName: string | null
}

export function StockCountsPage({ role }: { role: Role }) {
  const [counts, setCounts] = useState<StockCount[]>()
  const [selectedId, setSelectedId] = useState<string>()
  const [showPicker, setShowPicker] = useState(false)
  const [loadingError, setLoadingError] = useState('')
  const [openError, setOpenError] = useState('')
  const [opening, setOpening] = useState(false)
  const [revision, setRevision] = useState(0)
  const attempts = useRef(new Map<string, string>())
  const selected = counts?.find((entry) => entry.id === selectedId)
  const canApprove = role === 'admin' || role === 'gerente'

  useEffect(() => {
    const request = new AbortController()
    api<StockCount[]>('/stock-counts', { signal: request.signal })
      .then((data) => { if (!request.signal.aborted) setCounts(data) })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setLoadingError(errorMessage(error))
      })
    return () => request.abort()
  }, [revision])

  function reload() {
    setCounts(undefined)
    setLoadingError('')
    setRevision((current) => current + 1)
  }

  function updateCount(document: StockCount) {
    setCounts((current) => current?.some((entry) => entry.id === document.id)
      ? current.map((entry) => entry.id === document.id ? document : entry)
      : [document, ...(current ?? [])])
  }

  async function open(product: Product) {
    if (opening || !counts) return
    const id = attempts.current.get(product.id) ?? crypto.randomUUID()
    attempts.current.set(product.id, id)
    setOpening(true)
    setOpenError('')
    try {
      const document = await api<StockCount>('/stock-counts/' + id, {
        method: 'PUT', body: JSON.stringify({ productId: product.id }),
      })
      attempts.current.delete(product.id)
      updateCount(document)
      setSelectedId(document.id)
      setShowPicker(false)
    } catch (error) {
      setOpenError(errorMessage(error))
    } finally {
      setOpening(false)
    }
  }

  return (
    <div className="page">
      <PageHeader title="Contagens de estoque" action={counts && (
        <div className="actions">
          <button type="button" className="button button--secondary" disabled={!!selected || showPicker}
            onClick={reload}>Atualizar lista</button>
          <button type="button" className="button" disabled={!!selected || showPicker} onClick={() => {
            setOpenError('')
            setShowPicker(true)
          }}>Nova contagem</button>
        </div>
      )} />
      {loadingError ? (
        <div className="stack">
          <Notice tone="error">{loadingError}</Notice>
          <div><button type="button" className="button button--secondary" onClick={reload}>Tentar novamente</button></div>
        </div>
      ) : !counts ? <Notice>Carregando contagens…</Notice> : (
        <>
          {showPicker && <CountProductSearch busy={opening} openError={openError} onOpen={(product) => void open(product)}
            onClose={() => setShowPicker(false)} />}
          {selected && <CountDetails key={selected.id} document={selected} canApprove={canApprove}
            onChanged={updateCount} onClose={() => setSelectedId(undefined)} />}
          <section className="panel stack" aria-labelledby="stock-count-history">
            <h2 id="stock-count-history">Histórico de contagens</h2>
            {counts.length === 0 ? <Notice>Nenhuma contagem registrada.</Notice> : (
              <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="stock-count-history">
                <table aria-labelledby="stock-count-history">
                  <thead><tr>
                    <th scope="col">Produto</th><th scope="col">Abertura</th><th scope="col">Divergência</th>
                    <th scope="col">Situação</th><th scope="col">Ação</th>
                  </tr></thead>
                  <tbody>{counts.map((count) => (
                    <tr key={count.id}>
                      <td>{count.productName}<small className="stock-count-code">{count.sku}</small></td>
                      <td><time dateTime={count.createdAt}>{dateTime.format(new Date(count.createdAt))}</time></td>
                      <td>{count.variance === null ? '—' : signed.format(count.variance)}</td>
                      <td><span className="badge">{labels[count.status]}</span></td>
                      <td><button type="button" className="button button--secondary"
                        aria-label={'Abrir contagem ' + count.id} disabled={!!selected || showPicker}
                        onClick={() => setSelectedId(count.id)}>Abrir</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

type Search = { term: string; page: number }

function CountProductSearch({ busy, openError, onOpen, onClose }: {
  busy: boolean
  openError: string
  onOpen: (product: Product) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState<Search>()
  const [complete, setComplete] = useState<{ query: Search; data?: ProductPage; error?: string }>()
  const result = complete?.query === query ? complete : undefined

  useEffect(() => {
    if (!query) return
    const request = new AbortController()
    const params = new URLSearchParams({ q: query.term, page: String(query.page), includeInactive: 'true' })
    api<ProductPage>('/products/search?' + params, { signal: request.signal })
      .then((data) => { if (!request.signal.aborted) setComplete({ query, data }) })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setComplete({ query, error: errorMessage(error) })
      })
    return () => request.abort()
  }, [query])

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const term = String(new FormData(event.currentTarget).get('term') ?? '').trim()
    if (term) setQuery({ term, page: 1 })
  }

  return (
    <section className="panel stack" aria-labelledby="stock-count-create">
      <div className="panel-header">
        <h2 id="stock-count-create">Iniciar contagem</h2>
        <button type="button" className="button button--quiet" disabled={busy} onClick={onClose}>Fechar busca</button>
      </div>
      <form className="form-grid stock-count-search" role="search" onSubmit={search}>
        <label className="field"><span>Nome, SKU ou código de barras</span>
          <input type="search" name="term" maxLength={120} required disabled={busy} />
        </label>
        <button type="submit" className="button button--secondary" disabled={busy}>Buscar produto</button>
      </form>
      {openError && <Notice tone="error">{openError}</Notice>}
      {query && !result && <Notice>Buscando produtos…</Notice>}
      {result?.error && <Notice tone="error">{result.error}</Notice>}
      {result?.data && (
        <>
          {result.data.items.length === 0 ? <Notice>Nenhum produto encontrado.</Notice> : (
            <ul className="stock-count-products stack">
              {result.data.items.map((product) => (
                <li className="panel-header" key={product.id}>
                  <span>{product.name} <small className="stock-count-code">
                    {product.sku}{!product.active && ' · Inativo'}
                  </small></span>
                  <button type="button" className="button button--secondary" disabled={busy}
                    aria-label={'Iniciar contagem de ' + product.sku} onClick={() => onOpen(product)}>Iniciar contagem</button>
                </li>
              ))}
            </ul>
          )}
          {(result.data.page > 1 || result.data.page * result.data.pageSize < result.data.total) && query && (
            <nav className="actions" aria-label="Páginas de produtos da contagem">
              <button type="button" className="button button--secondary" disabled={busy || result.data.page <= 1}
                onClick={() => setQuery({ term: query.term, page: query.page - 1 })}>Anterior</button>
              <button type="button" className="button button--secondary"
                disabled={busy || result.data.page * result.data.pageSize >= result.data.total}
                onClick={() => setQuery({ term: query.term, page: query.page + 1 })}>Próxima</button>
            </nav>
          )}
        </>
      )}
      {busy && <Notice>Abrindo contagem…</Notice>}
    </section>
  )
}

type CountAction = 'count' | 'approval' | 'abandonment'
type Feedback = { tone: 'error' | 'success'; text: string }

const completionMessages: Partial<Record<StockCount['status'], string>> = {
  review: 'Contagem enviada para aprovação.',
  matched: 'Contagem conferida. Saldo mantido.',
  approved: 'Ajuste de estoque registrado.',
  abandoned: 'Contagem descartada.',
}

function CountDetails({ document, canApprove, onChanged, onClose }: {
  document: StockCount
  canApprove: boolean
  onChanged: (count: StockCount) => void
  onClose: () => void
}) {
  const [quantity, setQuantity] = useState('')
  const [pending, setPending] = useState<CountAction>()
  const [feedback, setFeedback] = useState<Feedback>()
  const reasonRequired = quantity !== '' && Number(quantity) !== document.expectedOnHand

  async function advance(action: CountAction, input?: { quantity: number; reason: string }) {
    if (pending) return
    setPending(action)
    setFeedback(undefined)
    try {
      const result = await api<StockCount>('/stock-counts/' + document.id + '/' + action, {
        method: 'PUT', body: input && JSON.stringify(input),
      })
      onChanged(result)
      const message = completionMessages[result.status]
      if (message) setFeedback({ tone: 'success', text: message })
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    void advance('count', { quantity: Number(quantity), reason })
  }

  return (
    <section className="panel stack" aria-labelledby="stock-count-details">
      <div className="panel-header">
        <div>
          <h2 id="stock-count-details">{document.productName}</h2>
          <p className="muted stock-count-document">{document.sku} · <code>{document.id}</code></p>
        </div>
        <span className="badge">{labels[document.status]}</span>
      </div>
      <dl className="stock-count-amounts">
        <div><dt>Saldo de referência</dt><dd>{number.format(document.expectedOnHand)}</dd></div>
        {document.countedOnHand !== null && (
          <div><dt>Quantidade contada</dt><dd>{number.format(document.countedOnHand)}</dd></div>
        )}
        {document.variance !== null && <div><dt>Divergência</dt><dd>{signed.format(document.variance)}</dd></div>}
      </dl>
      {document.status === 'draft' && (
        <form className="stack" aria-label="Registrar contagem de estoque" onSubmit={submit}>
          <p className="muted">Uma movimentação registrada desde a abertura exige nova contagem.</p>
          <div className="form-grid">
            <label className="field"><span>Quantidade contada</span>
              <input type="number" inputMode="numeric" min={0} max={2147483647} step={1} value={quantity}
                required disabled={!!pending} onChange={(event) => setQuantity(event.currentTarget.value)} />
            </label>
            <label className="field"><span>Motivo da divergência</span>
              <textarea name="reason" rows={3} maxLength={300} required={reasonRequired} disabled={!!pending} />
            </label>
          </div>
          <div><button type="submit" className="button" disabled={!!pending}>
            {pending === 'count' ? 'Registrando…' : 'Registrar contagem'}
          </button></div>
        </form>
      )}
      {document.reason && <p className="stock-count-document"><strong>Motivo da divergência</strong> · {document.reason}</p>}
      <ul className="stock-count-events">
        <CountEvent label="Abertura" at={document.createdAt} actor={document.createdByName} />
        <CountEvent label="Contagem" at={document.countedAt} actor={document.countedByName} />
        <CountEvent label="Aprovação" at={document.approvedAt} actor={document.approvedByName} />
        <CountEvent label="Descarte" at={document.abandonedAt} actor={document.abandonedByName} />
      </ul>
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
      <div className="actions">
        {document.status === 'review' && canApprove && (
          <button type="button" className="button" disabled={!!pending} onClick={() => void advance('approval')}>
            {pending === 'approval' ? 'Aprovando…' : 'Aprovar ajuste'}
          </button>
        )}
        {(document.status === 'draft' || document.status === 'review') && (
          <button type="button" className="button button--secondary" disabled={!!pending}
            onClick={() => void advance('abandonment')}>
            {pending === 'abandonment' ? 'Descartando…' : 'Descartar contagem'}
          </button>
        )}
        <button type="button" className="button button--quiet" disabled={!!pending}
          onClick={onClose}>Fechar contagem</button>
      </div>
    </section>
  )
}

function CountEvent({ label, at, actor }: { label: string; at: string | null; actor: string | null }) {
  return at && (
    <li><strong>{label}</strong> · <time dateTime={at}>{dateTime.format(new Date(at))}</time> · {actor}</li>
  )
}
