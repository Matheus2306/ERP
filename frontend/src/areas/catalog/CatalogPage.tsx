import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { money, Notice, PageHeader } from '../../ui'
import type { Product, ProductPage } from './types'
import './catalog.css'

export function CatalogPage() {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<ProductPage>()
  const [loadError, setLoadError] = useState('')
  const [editor, setEditor] = useState<Product | 'new' | null>(null)
  const [target, setTarget] = useState<Product | null>(null)
  const [inactivating, setInactivating] = useState(false)
  const [operationError, setOperationError] = useState('')
  const [feedback, setFeedback] = useState('')
  const confirmButton = useRef<HTMLButtonElement>(null)
  const actionOpen = editor !== null || target !== null

  useEffect(() => {
    const controller = new AbortController()
    api<ProductPage>(`/products?page=${page}&pageSize=20`, { signal: controller.signal })
      .then((products) => { if (!controller.signal.aborted) setResult(products) })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(errorMessage(error)) })
    return () => controller.abort()
  }, [page, revision])

  useEffect(() => {
    if (target) confirmButton.current?.focus()
  }, [target])

  function reload() {
    setLoadError('')
    setRevision((current) => current + 1)
  }

  function edit(product: Product | 'new') {
    setTarget(null)
    setOperationError('')
    setFeedback('')
    setEditor(product)
  }

  function confirmInactivation(product: Product) {
    setEditor(null)
    setFeedback('')
    setOperationError('')
    setTarget(product)
  }

  async function inactivate() {
    if (!target || inactivating) return
    setInactivating(true)
    setOperationError('')
    try {
      const product = await api<Product>(`/products/${target.id}/inactivate`, { method: 'POST' })
      setResult((current) => current && {
        ...current,
        items: current.items.map((entry) => entry.id === product.id ? product : entry),
      })
      setTarget(null)
      setFeedback('Produto inativado.')
      reload()
    } catch (error) {
      setOperationError(errorMessage(error))
    } finally {
      setInactivating(false)
    }
  }

  function moveTo(next: number) {
    setResult(undefined)
    setLoadError('')
    setPage(next)
  }

  return (
    <div className="page">
      <PageHeader title="Produtos" description="Mantenha os produtos, os preços e os códigos da loja."
        action={
          <button type="button" className="button" disabled={actionOpen} onClick={() => edit('new')}>
            Novo produto
          </button>
        } />
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {editor && (
        <ProductForm key={editor === 'new' ? 'new' : editor.id}
          product={editor === 'new' ? undefined : editor} onDismiss={() => setEditor(null)}
          onSaved={() => {
            setFeedback(editor === 'new' ? 'Produto cadastrado.' : 'Produto atualizado.')
            setEditor(null)
            reload()
          }} />
      )}
      {target && (
        <section className="panel stack" aria-labelledby="inactivate-product">
          <h2 id="inactivate-product">Inativar {target.name}?</h2>
          <p className="muted">O cadastro permanece no histórico da loja.</p>
          {operationError && <Notice tone="error">{operationError}</Notice>}
          <div className="actions">
            <button type="button" className="button button--danger" ref={confirmButton}
              disabled={inactivating} onClick={() => void inactivate()}>
              {inactivating ? 'Inativando…' : 'Confirmar inativação'}
            </button>
            <button type="button" className="button button--secondary" disabled={inactivating}
              onClick={() => setTarget(null)}>Cancelar</button>
          </div>
        </section>
      )}
      <section className="panel stack" aria-labelledby="product-list">
        <h2 id="product-list">Produtos cadastrados</h2>
        {loadError ? (
          <div className="stack">
            <Notice tone="error">{loadError}</Notice>
            <div><button type="button" className="button button--secondary" onClick={reload}>Tentar novamente</button></div>
          </div>
        ) : !result ? (
          <Notice>Carregando produtos…</Notice>
        ) : result.items.length === 0 ? (
          <p className="muted">Nenhum produto nesta página.</p>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Tabela de produtos">
            <table>
              <thead>
                <tr>
                  <th scope="col">Produto</th>
                  <th scope="col">Categoria</th>
                  <th scope="col" className="catalog-price">Preço</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Ações</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.name}</strong>
                      <span className="catalog-codes">{product.sku}{product.barcode && ` · ${product.barcode}`}</span>
                    </td>
                    <td>{product.category}</td>
                    <td className="catalog-price">{money.format(product.price)}</td>
                    <td><span className={`badge${product.active ? '' : ' catalog-inactive'}`}>{product.active ? 'Ativo' : 'Inativo'}</span></td>
                    <td>
                      <div className="actions catalog-actions">
                        <button type="button" className="button button--secondary" disabled={actionOpen}
                          aria-label={`Editar ${product.sku}`} onClick={() => edit(product)}>Editar</button>
                        {product.active && (
                          <button type="button" className="button button--quiet" disabled={actionOpen}
                            aria-label={`Inativar ${product.sku}`} onClick={() => confirmInactivation(product)}>Inativar</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result && (result.total > result.pageSize || result.page > 1) && (
          <nav aria-label="Paginação de produtos" className="catalog-pagination">
            <span className="muted">Página {result.page} de {Math.max(1, Math.ceil(result.total / result.pageSize))}</span>
            <div className="actions">
              <button type="button" className="button button--secondary" disabled={actionOpen || result.page <= 1}
                onClick={() => moveTo(page - 1)}>Anterior</button>
              <button type="button" className="button button--secondary"
                disabled={actionOpen || result.page * result.pageSize >= result.total}
                onClick={() => moveTo(page + 1)}>Próxima</button>
            </div>
          </nav>
        )}
      </section>
    </div>
  )
}

function ProductForm({ product, onSaved, onDismiss }: {
  product?: Product
  onSaved: () => void
  onDismiss: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const skuInput = useRef<HTMLInputElement>(null)

  useEffect(() => { skuInput.current?.focus() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const fields = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      await api<Product>(product ? `/products/${product.id}` : '/products', {
        method: product ? 'PUT' : 'POST',
        body: JSON.stringify({
          sku: fields.get('sku'),
          name: fields.get('name'),
          category: fields.get('category'),
          unit: 'UN',
          price: Number(fields.get('price')),
          barcode: fields.get('barcode') || null,
        }),
      })
      onSaved()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel stack" aria-labelledby="product-form">
      <h2 id="product-form">{product ? 'Editar produto' : 'Cadastrar produto'}</h2>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <label className="field"><span>SKU</span>
            <input ref={skuInput} name="sku" defaultValue={product?.sku} maxLength={50} required />
          </label>
          <label className="field"><span>Nome</span><input name="name" defaultValue={product?.name} maxLength={120} required /></label>
          <label className="field"><span>Categoria</span><input name="category" defaultValue={product?.category} maxLength={80} required /></label>
          <label className="field"><span>Unidade</span><input name="unit" value="UN" readOnly /></label>
          <label className="field"><span>Preço (R$)</span>
            <input name="price" type="number" inputMode="decimal" min="0" max="9999999.99" step="0.01"
              defaultValue={product?.price} required />
          </label>
          <label className="field"><span>Código de barras (opcional)</span>
            <input name="barcode" defaultValue={product?.barcode ?? ''} maxLength={64} />
          </label>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="actions">
          <button type="submit" className="button" disabled={pending}>{pending ? 'Salvando…' : 'Salvar produto'}</button>
          <button type="button" className="button button--secondary" disabled={pending} onClick={onDismiss}>Cancelar</button>
        </div>
      </form>
    </section>
  )
}
