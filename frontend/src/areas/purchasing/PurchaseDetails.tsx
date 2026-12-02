import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, money, Notice } from '../../ui'
import type { Product, ProductPage } from '../catalog/types'
import { purchaseStatus, type Purchase, type PurchaseItem } from './types'

type EditableItem = Omit<PurchaseItem, 'quantity' | 'unitCost' | 'lineTotal'> & {
  quantity: string
  unitCost: string
}
type Feedback = { tone: 'error' | 'success'; text: string }

function editableItems(items: PurchaseItem[]): EditableItem[] {
  return items.map((item) => ({
    productId: item.productId, productName: item.productName, sku: item.sku,
    quantity: String(item.quantity), unitCost: String(item.unitCost),
  }))
}

function previewLine(item: EditableItem) {
  return Number(item.quantity) * Math.round(Number(item.unitCost) * 100) / 100
}

export function PurchaseDetails({ purchase, canReceive, canCorrect, disabled, onChanged, onClose }: {
  purchase: Purchase
  canReceive: boolean
  canCorrect: boolean
  disabled: boolean
  onChanged: () => void
  onClose: () => void
}) {
  const [current, setCurrent] = useState(purchase)
  const [items, setItems] = useState(() => editableItems(purchase.items))
  const [dueDate, setDueDate] = useState(purchase.dueDate ?? '')
  const [changed, setChanged] = useState(false)
  const [pending, setPending] = useState<'save' | 'confirm' | 'reload' | 'correct'>()
  const [showCorrection, setShowCorrection] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const editable = canReceive && current.status === 'draft'
  const correctable = canCorrect && current.status === 'received'
  const busy = !!pending || disabled
  const total = changed
    ? items.reduce((sum, item) => sum + previewLine(item), 0)
    : current.total ?? 0

  function apply(document: Purchase) {
    setCurrent(document)
    setItems(editableItems(document.items))
    setDueDate(document.dueDate ?? '')
    setChanged(false)
    onChanged()
  }

  function change(update: (previous: EditableItem[]) => EditableItem[]) {
    setFeedback(undefined)
    setChanged(true)
    setItems(update)
  }

  function add(product: Product) {
    change((previous) => [...previous, {
      productId: product.id, productName: product.name, sku: product.sku, quantity: '1', unitCost: '',
    }])
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !editable || items.length === 0) return
    setPending('save')
    setFeedback(undefined)
    try {
      const document = await api<Purchase>(`/purchases/${current.id}/draft`, {
        method: 'PUT',
        body: JSON.stringify({
          dueDate,
          items: items.map(({ productId, quantity, unitCost }) => ({
            productId, quantity: Number(quantity), unitCost: Number(unitCost),
          })),
        }),
      })
      apply(document)
      setFeedback({ tone: 'success', text: 'Rascunho salvo.' })
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  async function confirm() {
    if (busy || !editable || changed || !current.updatedAt) return
    setPending('confirm')
    setFeedback(undefined)
    try {
      const document = await api<Purchase>(`/purchases/${current.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ expectedUpdatedAt: current.updatedAt }),
      })
      apply(document)
      setFeedback({ tone: 'success', text: 'Recebimento confirmado. Estoque e obrigação a pagar registrados.' })
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  async function reload() {
    if (busy) return
    setPending('reload')
    setFeedback(undefined)
    try {
      apply(await api<Purchase>('/purchases/' + current.id))
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  async function correct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !correctable) return
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    setPending('correct')
    setFeedback(undefined)
    try {
      const document = await api<Purchase>('/purchases/' + current.id + '/correct', {
        method: 'POST', body: JSON.stringify({ reason }),
      })
      apply(document)
      setShowCorrection(false)
      setFeedback({ tone: 'success', text: 'Recebimento corrigido. Estoque e obrigação conciliados.' })
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(undefined)
    }
  }

  return (
    <section className="panel stack" aria-labelledby="purchase-details-title">
      <div className="panel-header">
        <div>
          <h3 id="purchase-details-title">{current.reference}</h3>
          <p className="muted">{current.supplierCode} · {current.supplierName}</p>
        </div>
        <span className="badge">{purchaseStatus(current.status)}</span>
      </div>
      {editable && (
        <PurchaseProductSearch selected={items.map((item) => item.productId)}
          disabled={busy || items.length >= 100} onSelect={add} />
      )}
      <form className="stack" onSubmit={(event) => void save(event)}>
        {items.length === 0 ? (
          <Notice>{editable ? 'Adicione os produtos recebidos.' : 'Nenhum item registrado.'}</Notice>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Itens da compra">
            <table>
              <thead><tr>
                <th scope="col">Produto</th><th scope="col">Quantidade</th><th scope="col">Custo unitário</th>
                <th scope="col">Total</th>{editable && <th scope="col">Ação</th>}
              </tr></thead>
              <tbody>{items.map((item) => (
                <tr key={item.productId}>
                  <td>{item.productName}<span className="supplier-document-code">{item.sku}</span></td>
                  <td>{editable ? (
                    <input aria-label={`Quantidade de ${item.sku}`} type="number" min={1} max={1000000} step={1}
                      value={item.quantity} required disabled={busy} onChange={(event) => {
                        const quantity = event.currentTarget.value
                        change((previous) => previous.map((line) =>
                          line.productId === item.productId ? { ...line, quantity } : line))
                      }} />
                  ) : item.quantity}</td>
                  <td>{editable ? (
                    <input aria-label={`Custo unitário de ${item.sku}`} type="number" inputMode="decimal" min={0}
                      max={9999999.99} step={0.01} value={item.unitCost} required disabled={busy} onChange={(event) => {
                        const unitCost = event.currentTarget.value
                        change((previous) => previous.map((line) =>
                          line.productId === item.productId ? { ...line, unitCost } : line))
                      }} />
                  ) : money.format(Number(item.unitCost))}</td>
                  <td>{money.format(previewLine(item))}</td>
                  {editable && (
                    <td><button type="button" className="button button--quiet" disabled={busy} aria-label={`Remover ${item.sku}`}
                      onClick={() => change((previous) => previous.filter((line) => line.productId !== item.productId))}>
                      Remover
                    </button></td>
                  )}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {editable ? (
          <div className="form-grid">
            <label className="field">
              <span>Vencimento</span>
              <input type="date" value={dueDate} disabled={busy} required onChange={(event) => {
                setDueDate(event.currentTarget.value)
                setFeedback(undefined)
                setChanged(true)
              }} />
            </label>
          </div>
        ) : current.dueDate && (
          <p>Vencimento <time dateTime={current.dueDate}>{current.dueDate.split('-').reverse().join('/')}</time></p>
        )}
        {items.length > 0 && <p><strong>Total da compra {money.format(total)}</strong></p>}
        {current.receivedAt && <p>Recebida em {dateTime.format(new Date(current.receivedAt))}</p>}
        {current.correctedAt && (
          <p>Corrigida em {dateTime.format(new Date(current.correctedAt))} · {current.correctionReason}</p>
        )}
        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        <div className="actions">
          {editable && (
            <button className="button button--secondary" type="submit" disabled={busy || !changed || items.length === 0}>
              {pending === 'save' ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          {editable && !changed && !!current.updatedAt && (
            <button className="button" type="button" disabled={busy} onClick={() => void confirm()}>
              {pending === 'confirm' ? 'Confirmando…' : 'Confirmar recebimento'}
            </button>
          )}
          {correctable && !showCorrection && (
            <button className="button button--danger" type="button" disabled={busy} onClick={() => {
              setFeedback(undefined)
              setShowCorrection(true)
            }}>Corrigir recebimento</button>
          )}
          {feedback?.tone === 'error' && (
            <button className="button button--secondary" type="button" disabled={busy} onClick={() => void reload()}>
              {pending === 'reload' ? 'Recarregando…' : 'Recarregar compra'}
            </button>
          )}
          <button className="button button--quiet" type="button" disabled={!!pending} onClick={onClose}>Voltar ao histórico</button>
        </div>
      </form>
      {correctable && showCorrection && (
        <form className="stack" aria-label="Correção do recebimento" onSubmit={(event) => void correct(event)}>
          <p>A correção subtrai as unidades recebidas e encerra a obrigação. Valores pagos ficam disponíveis
            como crédito em Contas a pagar.</p>
          <label className="field">
            <span>Motivo da correção</span>
            <textarea name="reason" maxLength={300} required disabled={busy} rows={3} />
          </label>
          <div className="actions">
            <button type="submit" className="button button--danger" disabled={busy}>
              {pending === 'correct' ? 'Corrigindo…' : 'Confirmar correção'}
            </button>
            <button type="button" className="button button--secondary" disabled={busy} onClick={() => {
              setShowCorrection(false)
              setFeedback(undefined)
            }}>Voltar</button>
          </div>
        </form>
      )}
    </section>
  )
}

function PurchaseProductSearch({ selected, disabled, onSelect }: {
  selected: string[]
  disabled: boolean
  onSelect: (product: Product) => void
}) {
  const [query, setQuery] = useState<{ term: string; page: number }>()
  const [result, setResult] = useState<{ query: typeof query; data?: ProductPage; error?: string }>()
  const active = result?.query === query ? result : undefined

  useEffect(() => {
    if (!query) return
    const request = new AbortController()
    const search = new URLSearchParams({ q: query.term, page: String(query.page) })
    api<ProductPage>('/products/search?' + search, { signal: request.signal })
      .then((data) => { if (!request.signal.aborted) setResult({ query, data }) })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setResult({ query, error: errorMessage(error) })
      })
    return () => request.abort()
  }, [query])

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const term = String(new FormData(event.currentTarget).get('product') ?? '').trim()
    setQuery({ term, page: 1 })
  }

  return (
    <section className="stack" aria-label="Buscar produtos para a compra">
      <form className="form-grid supplier-draft" onSubmit={search}>
        <label className="field">
          <span>Nome, SKU ou código de barras</span>
          <input type="search" name="product" maxLength={120} disabled={disabled} />
        </label>
        <button type="submit" className="button button--secondary" disabled={disabled}>Buscar produtos</button>
      </form>
      {query && !active && <Notice>Buscando produtos…</Notice>}
      {active?.error && <Notice tone="error">{active.error}</Notice>}
      {active?.data && (
        <>
          {active.data.items.length === 0 ? <Notice>Nenhum produto ativo encontrado.</Notice> : (
            <ul className="purchase-search-results">
              {active.data.items.map((product) => (
                <li key={product.id} className="panel-header">
                  <span>{product.name} <span className="muted">{product.sku}</span></span>
                  <button type="button" className="button button--secondary" aria-label={`Adicionar ${product.sku} à compra`}
                    disabled={disabled || selected.includes(product.id)} onClick={() => onSelect(product)}>Adicionar</button>
                </li>
              ))}
            </ul>
          )}
          {(active.data.page > 1 || active.data.page * active.data.pageSize < active.data.total) && query && (
            <nav className="actions" aria-label="Páginas de produtos da compra">
              <button type="button" className="button button--secondary" disabled={active.data.page <= 1}
                onClick={() => setQuery({ term: query.term, page: query.page - 1 })}>Anterior</button>
              <button type="button" className="button button--secondary"
                disabled={active.data.page * active.data.pageSize >= active.data.total}
                onClick={() => setQuery({ term: query.term, page: query.page + 1 })}>Próxima</button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
