import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, Notice, PageHeader } from '../../ui'
import type { Product, ProductPage } from '../catalog/types'
import './stock.css'

const pageSize = 20
const maximumOpeningQuantity = 1_000_000
const number = new Intl.NumberFormat('pt-BR')
const movementLabels = {
  opening: 'Abertura', sale: 'Venda', reversal: 'Estorno', purchase: 'Compra recebida',
  'purchase-fix': 'Correção de compra', return: 'Devolução de venda', adjustment: 'Ajuste de inventário',
} as const

type Movement = {
  id: string
  kind: keyof typeof movementLabels
  quantity: number
  balanceAfter: number
  originId: string
  actorId: string
  actorName: string
  createdAt: string
  reason: string | null
}

type Stock = { productId: string; onHand: number; movements: Movement[] }
type OpeningAttempt = { operationId: string; quantity: number }

export function StockPage() {
  const [selected, setSelected] = useState<Product>()
  const attempts = useRef(new Map<string, OpeningAttempt>())

  function openingAttempt(productId: string, quantity: number) {
    const previous = attempts.current.get(productId)
    if (previous?.quantity === quantity) return previous
    const attempt = { operationId: crypto.randomUUID(), quantity }
    attempts.current.set(productId, attempt)
    return attempt
  }

  return (
    <div className="page">
      <PageHeader title="Estoque" />
      <div className="stack">
        <ProductPicker selected={selected} onSelected={setSelected} />
        {selected && (
          <StockDetails
            key={selected.id}
            product={selected}
            getAttempt={(quantity) => openingAttempt(selected.id, quantity)}
          />
        )}
      </div>
    </div>
  )
}

function ProductPicker({ selected, onSelected }: {
  selected?: Product
  onSelected: (product: Product | undefined) => void
}) {
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<ProductPage>()
  const [error, setError] = useState('')

  useEffect(() => {
    const request = new AbortController()
    api<ProductPage>(`/products?page=${page}&pageSize=${pageSize}`, { signal: request.signal })
      .then((products) => { if (!request.signal.aborted) setResult(products) })
      .catch((failure: unknown) => { if (!request.signal.aborted) setError(errorMessage(failure)) })
    return () => request.abort()
  }, [page, retry])

  function changePage(next: number) {
    setResult(undefined)
    setError('')
    setPage(next)
  }

  const items = result?.items ?? []
  const choices = selected && !items.some((product) => product.id === selected.id)
    ? [selected, ...items]
    : items

  return (
    <section className="panel stack" aria-label="Selecionar produto">
      {error ? (
        <>
          <Notice tone="error">{error}</Notice>
          <div><button type="button" className="button button--secondary" onClick={() => {
            setError('')
            setRetry((value) => value + 1)
          }}>Tentar novamente</button></div>
        </>
      ) : (
        <>
          <label className="field stock-picker">
            <span>Produto</span>
            <select value={selected?.id ?? ''} aria-busy={!result} onChange={(event) => {
              onSelected(choices.find((product) => product.id === event.currentTarget.value))
            }}>
              <option value="">{!result ? 'Carregando produtos…' : choices.length > 0
                ? 'Selecione um produto' : 'Nenhum produto disponível para selecionar.'}</option>
              {choices.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name} · {product.sku}{product.active ? '' : ' · Inativo'}
                </option>
              ))}
            </select>
          </label>
          {result && (result.total > result.pageSize || result.page > 1) && (
            <nav className="stock-pager" aria-label="Páginas de produtos">
              <span className="muted">Página {result.page} de {Math.max(1, Math.ceil(result.total / result.pageSize))}</span>
              <button type="button" className="button button--secondary" disabled={page <= 1}
                onClick={() => changePage(page - 1)}>Anterior</button>
              <button type="button" className="button button--secondary" disabled={page * result.pageSize >= result.total}
                onClick={() => changePage(page + 1)}>Próxima</button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}

function StockDetails({ product, getAttempt }: {
  product: Product
  getAttempt: (quantity: number) => OpeningAttempt
}) {
  const [stock, setStock] = useState<Stock>()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [retry, setRetry] = useState(0)
  const stockPath = `/products/${product.id}/stock`

  useEffect(() => {
    const request = new AbortController()
    api<Stock>(stockPath, { signal: request.signal })
      .then((result) => { if (!request.signal.aborted) setStock(result) })
      .catch((failure: unknown) => { if (!request.signal.aborted) setError(errorMessage(failure)) })
    return () => request.abort()
  }, [stockPath, retry])

  function refresh() {
    setStock(undefined)
    setError('')
    setSaved(false)
    setRetry((value) => value + 1)
  }

  if (error) {
    return (
      <div className="panel stack">
        <Notice tone="error">{error}</Notice>
        <div><button type="button" className="button button--secondary" onClick={refresh}>Tentar novamente</button></div>
      </div>
    )
  }
  if (!stock) return <Notice>Carregando saldo e histórico…</Notice>

  const canOpen = product.active && stock.onHand === 0 && stock.movements.length === 0
  return (
    <>
      <section className="panel stock-summary" aria-labelledby="stock-balance">
        <div>
          <h2 id="stock-balance">Saldo em estoque</h2>
          <p className="stock-quantity">{number.format(stock.onHand)} {stock.onHand === 1 ? 'unidade' : 'unidades'}</p>
        </div>
        <button type="button" className="button button--secondary" onClick={refresh}>Atualizar saldo</button>
      </section>
      {saved && <Notice tone="success">Estoque de abertura registrado.</Notice>}
      {!product.active && <Notice>Produto inativo.</Notice>}
      {canOpen && (
        <OpeningForm stockPath={stockPath} getAttempt={getAttempt} onSaved={async () => {
          const latest = await api<Stock>(stockPath)
          setStock(latest)
          setSaved(true)
        }} />
      )}
      <section className="panel stack" aria-labelledby="stock-history">
        <h2 id="stock-history">Histórico de estoque</h2>
        {stock.movements.length === 0 ? <p className="muted">Nenhuma movimentação registrada.</p> : (
          <div className="table-wrap">
            <table aria-labelledby="stock-history">
              <thead>
                <tr>
                  <th scope="col">Movimento</th>
                  <th scope="col">Quantidade</th>
                  <th scope="col">Saldo após movimento</th>
                  <th scope="col">Responsável</th>
                  <th scope="col">Data e hora</th>
                  <th scope="col">Origem</th>
                </tr>
              </thead>
              <tbody>
                {stock.movements.map((movement) => (
                  <tr key={movement.id}>
                    <td>
                      <strong>{movementLabels[movement.kind]}</strong>
                      {movement.reason && <small className="stock-reason">{movement.reason}</small>}
                    </td>
                    <td>{movement.quantity > 0 ? '+' : ''}{number.format(movement.quantity)}</td>
                    <td>{number.format(movement.balanceAfter)}</td>
                    <td>{movement.actorName}</td>
                    <td><time dateTime={movement.createdAt}>{dateTime.format(new Date(movement.createdAt))}</time></td>
                    <td><code className="stock-origin">{movement.originId}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

function OpeningForm({ stockPath, getAttempt, onSaved }: {
  stockPath: string
  getAttempt: (quantity: number) => OpeningAttempt
  onSaved: () => Promise<void>
}) {
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (inFlight.current) return
    const quantity = Number(new FormData(event.currentTarget).get('quantity'))
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > maximumOpeningQuantity) {
      setError('Informe uma quantidade inteira entre 1 e 1.000.000.')
      return
    }

    const attempt = getAttempt(quantity)
    inFlight.current = true
    setPending(true)
    setError('')
    try {
      await api<Movement>(`${stockPath}/opening`, { method: 'PUT', body: JSON.stringify(attempt) })
      await onSaved()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <section className="panel stack" aria-labelledby="stock-opening-title">
      <h2 id="stock-opening-title">Estoque de abertura</h2>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <label className="field stock-quantity-field">
          <span>Quantidade</span>
          <input name="quantity" type="number" min={1} max={maximumOpeningQuantity} step={1} disabled={pending} required />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <button type="submit" className="button" disabled={pending}>
            {pending ? 'Confirmando…' : 'Confirmar abertura'}
          </button>
        </div>
      </form>
    </section>
  )
}
