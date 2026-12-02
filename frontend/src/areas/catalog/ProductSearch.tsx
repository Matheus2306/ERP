import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { money, Notice } from '../../ui'
import type { Product, ProductPage } from './types'
import './catalog.css'
import './product-search.css'

type SearchRequest = { term: string; page: number }

export function ProductSearch({ onSelect }: { onSelect?: (product: Product) => void }) {
  const [request, setRequest] = useState<SearchRequest>({ term: '', page: 1 })
  const [term, setTerm] = useState('')
  const [completed, setCompleted] = useState<{ request: SearchRequest; result?: ProductPage; error?: string }>()
  const active = completed?.request === request ? completed : undefined
  const { result, error } = active ?? {}

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ q: request.term, page: String(request.page), pageSize: '20' })
    api<ProductPage>(`/products/search?${params}`, { signal: controller.signal })
      .then((products) => { if (!controller.signal.aborted) setCompleted({ request, result: products }) })
      .catch((failure) => { if (!controller.signal.aborted) setCompleted({ request, error: errorMessage(failure) }) })
    return () => controller.abort()
  }, [request])

  function load(term: string, page: number) {
    setRequest({ term, page })
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    load(term.trim(), 1)
  }

  function changeTerm(value: string) {
    setTerm(value)
    if (value === '' && (request.term !== '' || request.page !== 1)) load('', 1)
  }

  return (
    <section className="panel stack" aria-label="Consulta de produtos ativos">
      <form className="product-search-form" role="search" onSubmit={search}>
        <label className="field">
          <span>Nome, SKU ou código de barras</span>
          <input type="search" name="term" maxLength={120} value={term}
            onChange={(event) => changeTerm(event.currentTarget.value)} onKeyDown={(event) => {
              if (event.key === 'Escape' && (term !== '' || request.term !== '')) {
                event.preventDefault()
                changeTerm('')
              }
            }} />
        </label>
        <div><button type="submit" className="button">Buscar</button></div>
      </form>
      {!active ? (
        <Notice>Buscando produtos…</Notice>
      ) : error ? (
        <>
          <Notice tone="error">{error}</Notice>
          <div>
            <button type="button" className="button button--secondary"
              onClick={() => load(request.term, request.page)}>Tentar novamente</button>
          </div>
        </>
      ) : result && (
        <>
          {result.items.length === 0 ? (
            <Notice>Nenhum produto ativo encontrado.</Notice>
          ) : onSelect ? (
            <ul className="product-picker-results" aria-label="Resultados da busca">
              {result.items.map((product) => (
                <li className="product-picker-result" key={product.id}>
                  <div className="product-picker-name">
                    <strong>{product.name}</strong>
                    <span className="catalog-codes">{product.sku}{product.barcode && ' · ' + product.barcode} · {product.category}</span>
                  </div>
                  <dl className="product-picker-details">
                    <div><dt>Disponível</dt><dd>{product.onHand} {product.unit}</dd></div>
                    <div><dt>Preço</dt><dd>{money.format(product.price)}</dd></div>
                  </dl>
                  <button type="button" className="button button--secondary"
                    aria-label={'Adicionar ' + product.name + ' (' + product.sku + ') à venda'}
                    onClick={() => onSelect(product)}>Adicionar</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Resultados da busca">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Produto</th>
                    <th scope="col">Categoria</th>
                    <th scope="col">Disponível</th>
                    <th scope="col" className="catalog-price">Preço</th>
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
                      <td>{product.onHand} {product.unit}</td>
                      <td className="catalog-price">{money.format(product.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(result.total > result.pageSize || result.page > 1) && (
            <nav className="catalog-pagination" aria-label="Paginação da busca">
              <p className="muted">Página {result.page} de {Math.max(1, Math.ceil(result.total / result.pageSize))}</p>
              <div className="actions">
                <button type="button" className="button button--secondary" disabled={result.page <= 1}
                  onClick={() => load(request.term, result.page - 1)}>Anterior</button>
                <button type="button" className="button button--secondary" disabled={result.page * result.pageSize >= result.total}
                  onClick={() => load(request.term, result.page + 1)}>Próxima</button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
