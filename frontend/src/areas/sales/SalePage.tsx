import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, errorMessage } from '../../api'
import { dateTime, money, Notice, PageHeader } from '../../ui'
import type { SessionUser } from '../access/types'
import { ProductSearch } from '../catalog/ProductSearch'
import type { Product } from '../catalog/types'
import { CashConfirmation } from './CashConfirmation'
import { saleStatusLabels, type Sale, type SaleItem } from './types'
import './sales.css'

type CartItem = Omit<SaleItem, 'quantity' | 'lineTotal'> & { quantity: number | '' }
type Feedback = { tone: 'error' | 'success'; message: string; canReload?: boolean }

function lineTotal(item: CartItem) {
  return Math.round(item.unitPrice * 100) * Number(item.quantity) / 100
}

export function SalePage({ user }: { user: SessionUser }) {
  const [records, setRecords] = useState<Sale[]>()
  const [fetchError, setFetchError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [id, setId] = useState<string>(() => crypto.randomUUID())
  const [selected, setSelected] = useState<Sale>()
  const [items, setItems] = useState<CartItem[]>([])
  const [discount, setDiscount] = useState('0')
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const busy = pending || confirming || cancelling
  const canManageSales = user.role === 'admin' || user.role === 'gerente'
  const editing = !selected || (selected.status === 'draft' && selected.createdById === user.id)
  const subtotal = editing && dirty ? items.reduce((sum, item) => sum + lineTotal(item), 0) : selected?.subtotal ?? 0
  const discountValue = editing && dirty ? Number(discount) : selected?.discount ?? 0
  const total = editing && dirty ? Math.max(0, Math.round((subtotal - discountValue) * 100) / 100) : selected?.total ?? 0

  useEffect(() => {
    const controller = new AbortController()
    api<Sale[]>('/sales', { signal: controller.signal })
      .then((sales) => {
        if (!controller.signal.aborted) {
          setRecords(sales)
          setFetchError('')
        }
      })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setFetchError(errorMessage(failure)) })
    return () => controller.abort()
  }, [attempt])

  function select(sale?: Sale) {
    setId(sale?.id ?? crypto.randomUUID())
    setSelected(sale)
    setItems(sale?.items ?? [])
    setDiscount(String(sale?.discount ?? 0))
    setDirty(false)
    setFeedback(undefined)
  }

  function acceptSale(sale: Sale, message: string) {
    select(sale)
    setRecords((current) => [sale, ...(current ?? []).filter((record) => record.id !== sale.id)])
    setFeedback({ tone: 'success', message })
  }

  function addProduct(product: Product) {
    if (busy) return
    setItems((current) => {
      if (current.some((item) => item.productId === product.id)) {
        return current.map((item) => item.productId === product.id
          ? { ...item, quantity: Math.min(1000000, Number(item.quantity) + 1) }
          : item)
      }
      return [...current, { productId: product.id, productName: product.name, sku: product.sku, unitPrice: product.price, quantity: 1 }]
    })
    setDirty(true)
    setFeedback(undefined)
  }

  function changeQuantity(productId: string, quantity: number | '') {
    setItems((current) => current.map((item) => item.productId === productId ? { ...item, quantity } : item))
    setDirty(true)
    setFeedback(undefined)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (items.length === 0 || busy) return
    setPending(true)
    setFeedback(undefined)
    try {
      const sale = await api<Sale>(`/sales/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          items: items.map(({ productId, quantity }) => ({ productId, quantity: Number(quantity) })),
          discount: canManageSales ? Number(discount) : 0,
        }),
      })
      acceptSale(sale, 'Rascunho salvo.')
    } catch (failure) {
      setFeedback({ tone: 'error', message: errorMessage(failure) })
    } finally {
      setPending(false)
    }
  }

  async function confirm(cashSessionId: string) {
    if (!selected || selected.status !== 'draft' || dirty || busy) return
    setConfirming(true)
    setFeedback(undefined)
    try {
      const sale = await api<Sale>(`/sales/${selected.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ cashSessionId, expectedUpdatedAt: selected.updatedAt }),
      })
      acceptSale(sale, 'Venda confirmada. Recebimento registrado.')
    } catch (failure) {
      setFeedback({
        tone: 'error',
        message: errorMessage(failure),
        canReload: failure instanceof ApiError && failure.status === 409,
      })
    } finally {
      setConfirming(false)
    }
  }

  async function reloadSale() {
    if (!selected || busy) return
    setPending(true)
    setFeedback(undefined)
    try {
      const sale = await api<Sale>(`/sales/${selected.id}`)
      acceptSale(sale, 'Venda atualizada.')
    } catch (failure) {
      setFeedback({ tone: 'error', message: errorMessage(failure), canReload: true })
    } finally {
      setPending(false)
    }
  }

  async function cancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || selected.status !== 'confirmed' || !canManageSales || busy) return
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    if (!reason) {
      setFeedback({ tone: 'error', message: 'Informe o motivo do estorno.' })
      return
    }
    setCancelling(true)
    setFeedback(undefined)
    try {
      const sale = await api<Sale>(`/sales/${selected.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      acceptSale(sale, 'Venda estornada. Compensações registradas.')
    } catch (failure) {
      setFeedback({
        tone: 'error',
        message: errorMessage(failure),
        canReload: failure instanceof ApiError && failure.status === 409,
      })
    } finally {
      setCancelling(false)
    }
  }

  return (
    <div className="page">
      <PageHeader title="Vendas" action={<button className="button button--secondary" type="button"
        disabled={busy} onClick={() => select()}>Nova venda</button>} />
      <div className="sales-layout">
        {editing && <ProductSearch onSelect={addProduct} />}
        <section className="panel stack sale-document" aria-labelledby="sale-document-title">
          <div className="panel-header">
            <h2 id="sale-document-title">{editing ? 'Itens da venda' : 'Detalhes da venda'}</h2>
            <span className="badge">{saleStatusLabels[selected?.status ?? 'draft']}</span>
          </div>
          <form className="stack" onSubmit={(event) => void save(event)}>
            {items.length === 0
              ? <Notice>Adicione um produto a partir da busca.</Notice>
              : <div className="table-wrap">
                <table aria-label="Itens da venda">
                  <thead><tr><th scope="col">Produto</th><th scope="col">Qtd.</th>
                    <th scope="col">Valor unitário</th><th scope="col">Total</th>
                    {editing && <th scope="col">Ação</th>}
                  </tr></thead>
                  <tbody>
                    {items.map((item) => <tr key={item.productId}>
                      <td><strong>{item.productName}</strong><small className="sale-sku">{item.sku}</small></td>
                      <td>{editing ? <input aria-label={`Quantidade de ${item.sku}`} className="sale-quantity"
                         type="number" step={1} min={1} max={1000000} required disabled={busy} value={item.quantity}
                        onChange={(event) => changeQuantity(item.productId,
                          Number.isNaN(event.currentTarget.valueAsNumber) ? '' : event.currentTarget.valueAsNumber)} />
                        : item.quantity}</td>
                      <td>{money.format(item.unitPrice)}</td><td>{money.format(lineTotal(item))}</td>
                       {editing && <td><button className="button button--quiet" type="button" disabled={busy}
                        aria-label={`Remover ${item.sku}`} onClick={() => {
                          setItems((current) => current.filter((entry) => entry.productId !== item.productId))
                          setDirty(true)
                          setFeedback(undefined)
                        }}>Remover</button></td>}
                    </tr>)}
                  </tbody>
                </table>
              </div>}
            {editing && canManageSales && <label className="field sale-discount">
              <span>Desconto (R$)</span>
              <input type="number" inputMode="decimal" min={0} max={9999999.99} step=".01" value={discount}
                disabled={busy} onChange={(event) => {
                  setDiscount(event.currentTarget.value)
                  setDirty(true)
                  setFeedback(undefined)
                }} />
            </label>}
            <dl className="sale-totals">
              <div><dt>Subtotal</dt><dd>{money.format(subtotal)}</dd></div>
              <div><dt>Desconto</dt><dd>{money.format(discountValue)}</dd></div>
              <div className="sale-total"><dt>Total da venda</dt><dd>{money.format(total)}</dd></div>
            </dl>
            {editing && (!selected || dirty) && <div>
              <button className="button" type="submit" disabled={items.length === 0 || busy}>
                {pending ? 'Salvando…' : 'Salvar rascunho'}
              </button>
            </div>}
          </form>
          {selected?.confirmedAt && <SaleHistoryDetails sale={selected} />}
          {feedback && <Notice tone={feedback.tone}>{feedback.message}</Notice>}
          {feedback?.canReload && <div>
            <button className="button button--secondary" type="button" disabled={busy}
              onClick={() => void reloadSale()}>Atualizar venda</button>
          </div>}
          {selected && editing && !dirty && (
            <CashConfirmation key={`${selected.id}:${selected.updatedAt}`} busy={busy} confirming={confirming}
              onConfirm={(cashSessionId) => void confirm(cashSessionId)} />
          )}
          {selected?.status === 'confirmed' && canManageSales && (
            <form key={selected.id} className="stack sale-cancel" onSubmit={(event) => void cancel(event)}>
              <label className="field">
                <span>Motivo do estorno</span>
                <textarea name="reason" rows={2} maxLength={300} disabled={busy} required />
              </label>
              <div>
                <button className="button button--danger" type="submit" disabled={busy}>
                  {cancelling ? 'Estornando…' : 'Estornar venda'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
      <section className="panel stack" aria-labelledby="sale-history-title">
        <h2 id="sale-history-title">Histórico de vendas</h2>
        {fetchError && <>
          <Notice tone="error">{fetchError}</Notice>
          <div><button type="button" className="button button--secondary" onClick={() => {
            setFetchError('')
            setAttempt((current) => current + 1)
          }}>Recarregar</button></div>
        </>}
        {!records && !fetchError && <Notice>Carregando vendas…</Notice>}
        {records?.length === 0 && <Notice>Nenhuma venda registrada.</Notice>}
        {records && records.length > 0 && <div className="table-wrap">
          <table aria-labelledby="sale-history-title">
            <thead><tr><th scope="col">Venda</th><th scope="col">Atualizada em</th>
              <th scope="col">Situação</th><th scope="col">Total</th><th scope="col">Ação</th></tr></thead>
            <tbody>{records.map((sale) => <tr key={sale.id}>
              <td>{sale.id.slice(0, 8).toUpperCase()}</td>
              <td>{dateTime.format(new Date(sale.updatedAt))}</td>
              <td><span className="badge">{saleStatusLabels[sale.status]}</span></td>
              <td>{money.format(sale.total)}</td>
              <td><button className="button button--secondary" type="button" disabled={busy}
                onClick={() => select(sale)}>Abrir venda</button></td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>
    </div>
  )
}

function SaleHistoryDetails({ sale }: { sale: Sale }) {
  return (
    <dl className="sale-audit">
      {sale.confirmedAt && <div>
        <dt>Confirmada em</dt>
        <dd><time dateTime={sale.confirmedAt}>{dateTime.format(new Date(sale.confirmedAt))}</time></dd>
      </div>}
      {sale.cancelledAt && <>
        <div><dt>Estornada em</dt>
          <dd><time dateTime={sale.cancelledAt}>{dateTime.format(new Date(sale.cancelledAt))}</time></dd>
        </div>
        <div><dt>Responsável pelo estorno</dt><dd>{sale.cancelledByName ?? sale.cancelledById}</dd></div>
        <div><dt>Motivo do estorno</dt><dd>{sale.cancellationReason}</dd></div>
      </>}
    </dl>
  )
}
