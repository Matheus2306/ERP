import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, errorMessage } from '../../api'
import { Notice } from '../../ui'
import './customers.css'

export type Customer = { id: string; code: string; name: string }
type CustomerPage = { items: Customer[]; total: number; page: number; pageSize: number }

export function CustomerSearch({ action, revision = 0 }: {
  action?: (customer: Customer) => ReactNode
  revision?: number
}) {
  const [selection, setSelection] = useState({ term: '', page: 1, attempt: 0 })
  const [result, setResult] = useState<{
    selection: typeof selection
    revision: number
    page?: CustomerPage
    error?: string
  }>()

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ q: selection.term, page: String(selection.page) })
    api<CustomerPage>('/customers?' + params, { signal: controller.signal })
      .then((page) => { if (!controller.signal.aborted) setResult({ selection, revision, page }) })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setResult({ selection, revision, error: errorMessage(failure) })
      })
    return () => controller.abort()
  }, [selection, revision])

  const current = result?.selection === selection && result.revision === revision ? result : undefined
  const page = current?.page

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const term = String(new FormData(event.currentTarget).get('q') ?? '').trim()
    setSelection((previous) => ({ term, page: 1, attempt: previous.attempt + 1 }))
  }

  function navigate(number: number) {
    setSelection((previous) => ({ ...previous, page: number }))
  }

  return (
    <div className="stack">
      <form className="customer-search" role="search" onSubmit={search}>
        <label className="field">
          <span>Nome ou código do cliente</span>
          <input name="q" type="search" maxLength={120} />
        </label>
        <button className="button button--secondary" type="submit">Buscar clientes</button>
      </form>
      {!current && <Notice>Carregando clientes…</Notice>}
      {current?.error && <div className="stack">
        <Notice tone="error">{current.error}</Notice>
        <div><button className="button button--secondary" type="button"
          onClick={() => setSelection((previous) => ({ ...previous, attempt: previous.attempt + 1 }))}>Tentar novamente</button></div>
      </div>}
      {page?.items.length === 0 && <Notice>Nenhum cliente encontrado.</Notice>}
      {page && page.items.length > 0 && (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Resultados de clientes">
          <table aria-label="Clientes encontrados">
            <thead><tr>
              <th scope="col">Código</th><th scope="col">Nome</th>
              {action && <th scope="col">Ação</th>}
            </tr></thead>
            <tbody>{page.items.map((customer) => <tr key={customer.id}>
              <td>{customer.code}</td><td>{customer.name}</td>
              {action && <td>{action(customer)}</td>}
            </tr>)}</tbody>
          </table>
        </div>
      )}
      {page && (page.page > 1 || page.total > page.pageSize) && (
        <nav className="actions" aria-label="Páginas de clientes">
          <button type="button" className="button button--secondary" disabled={page.page === 1}
            onClick={() => navigate(page.page - 1)}>Anterior</button>
          <span className="muted">Página {page.page} de {Math.max(1, Math.ceil(page.total / page.pageSize))}</span>
          <button type="button" className="button button--secondary" disabled={page.page * page.pageSize >= page.total}
            onClick={() => navigate(page.page + 1)}>Próxima</button>
        </nav>
      )}
    </div>
  )
}
