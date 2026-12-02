import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { dateTime, Notice, PageHeader } from '../../ui'
import type { Role } from '../access/types'
import { PurchaseDetails } from './PurchaseDetails'
import { purchaseStatus, type Purchase } from './types'
import './suppliers.css'

type Supplier = {
  id: string
  code: string
  name: string
  active: boolean
}

type Page<T> = { items: T[]; total: number; page: number; pageSize: number }
type Feedback = { tone: 'error' | 'success'; text: string }

export function canViewSuppliers(role: Role) {
  return ['admin', 'gerente', 'estoque', 'financeiro'].includes(role)
}

function usePage<T>(path: string, revision: number) {
  const [result, setResult] = useState<{ path: string; revision: number; data?: Page<T>; error?: string }>()

  useEffect(() => {
    const request = new AbortController()
    api<Page<T>>(path, { signal: request.signal })
      .then((data) => { if (!request.signal.aborted) setResult({ path, revision, data }) })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setResult({ path, revision, error: errorMessage(error) })
      })
    return () => request.abort()
  }, [path, revision])

  return result?.path === path && result.revision === revision ? result : undefined
}

export function SuppliersPage({ role }: { role: Role }) {
  const [filters, setFilters] = useState({ q: '', status: 'all', page: 1 })
  const [revision, setRevision] = useState(0)
  const params = new URLSearchParams({ q: filters.q, status: filters.status, page: String(filters.page) })
  const result = usePage<Supplier>('/suppliers?' + params, revision)
  const [selected, setSelected] = useState<Supplier>()
  const [editor, setEditor] = useState<'create' | 'update'>()
  const [confirming, setConfirming] = useState(false)
  const [operation, setOperation] = useState<'save' | 'inactivate'>()
  const [feedback, setFeedback] = useState<Feedback>()
  const canManage = role === 'admin' || role === 'gerente'
  const canUse = canManage || role === 'estoque'
  const emptyRegistry = !filters.q && filters.status === 'all' && result?.data?.total === 0

  function createSupplier() {
    setEditor('create')
    setConfirming(false)
    setFeedback(undefined)
  }

  function reload() {
    setRevision((current) => current + 1)
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFilters({ q: String(form.get('q')).trim(), status: String(form.get('status')), page: 1 })
    reload()
  }

  function select(supplier: Supplier) {
    setSelected(supplier)
    setEditor(undefined)
    setConfirming(false)
    setFeedback(undefined)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (operation) return
    const form = new FormData(event.currentTarget)
    const updating = editor === 'update' ? selected : undefined
    setOperation('save')
    setFeedback(undefined)
    try {
      const supplier = await api<Supplier>(updating ? '/suppliers/' + updating.id : '/suppliers', {
        method: updating ? 'PUT' : 'POST',
        body: JSON.stringify({ code: form.get('code'), name: form.get('name') }),
      })
      select(supplier)
      setFeedback({ tone: 'success', text: updating ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.' })
      reload()
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setOperation(undefined)
    }
  }

  async function inactivate() {
    if (!selected || operation) return
    setOperation('inactivate')
    setFeedback(undefined)
    try {
      const supplier = await api<Supplier>(`/suppliers/${selected.id}/inactivate`, { method: 'POST' })
      select(supplier)
      setFeedback({ tone: 'success', text: 'Fornecedor inativado.' })
      reload()
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setOperation(undefined)
    }
  }

  const newSupplier = canManage && (
    <button type="button" className="button" disabled={!!operation} onClick={createSupplier}>Novo fornecedor</button>
  )

  return (
    <div className="page">
      <PageHeader title="Compras e fornecedores" action={!emptyRegistry && newSupplier} />
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
      {editor && (
        <SupplierForm supplier={editor === 'update' ? selected : undefined} key={editor}
          busy={operation === 'save'} onSave={save} onCancel={() => {
            setEditor(undefined)
            setFeedback(undefined)
          }} />
      )}
      <section className="panel stack" aria-labelledby="supplier-list-title">
        <h2 id="supplier-list-title">Lista de fornecedores</h2>
        <form className="form-grid supplier-search" role="search" onSubmit={search}>
          <label className="field"><span>Nome ou código</span><input type="search" name="q" maxLength={120} /></label>
          <label className="field">
            <span>Situação</span>
            <select name="status">
              <option value="all">Todos</option>
              <option value="active">Ativos</option>
              <option value="inactive">Inativos</option>
            </select>
          </label>
          <button className="button button--secondary" type="submit">Buscar</button>
        </form>
        {!result && <Notice>Carregando fornecedores…</Notice>}
        {result?.error && <LoadError text={result.error} retry={reload} />}
        {result?.data && (
          <>
            {emptyRegistry ? (
              <div className="stack">
                <Notice>{canManage ? 'Cadastre um fornecedor para começar a registrar compras.'
                  : 'A gerência precisa cadastrar um fornecedor para iniciar o registro de compras.'}</Notice>
                {canManage && !editor && <div>{newSupplier}</div>}
              </div>
            ) : result.data.items.length === 0 ? <Notice>Nenhum fornecedor encontrado.</Notice> : (
              <>
                <p className="muted">{canUse
                  ? 'Abra um fornecedor ativo para iniciar uma compra em Compras vinculadas.'
                  : 'Abra um fornecedor para consultar as compras vinculadas.'}</p>
                <div className="table-wrap" tabIndex={0} role="region" aria-label="Resultados de fornecedores">
                  <table aria-labelledby="supplier-list-title">
                    <thead><tr><th scope="col">Código</th><th scope="col">Fornecedor</th>
                      <th scope="col">Situação</th><th scope="col">Ação</th></tr></thead>
                    <tbody>{result.data.items.map((supplier) => (
                      <tr key={supplier.id}>
                        <td>{supplier.code}</td><td>{supplier.name}</td><td><SupplierStatus active={supplier.active} /></td>
                        <td><button className="button button--secondary" type="button" disabled={!!operation}
                          aria-label={`Abrir ${supplier.code}`} onClick={() => select(supplier)}>Abrir</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </>
            )}
            <Pagination data={result.data} label="Páginas de fornecedores"
              onPage={(page) => setFilters((current) => ({ ...current, page }))} />
          </>
        )}
      </section>

      {selected && (
        <section className="panel stack" aria-labelledby="supplier-details-title">
          <div className="panel-header">
            <div>
              <h2 id="supplier-details-title">{selected.name}</h2>
              <p className="muted">{selected.code}</p>
            </div>
            <SupplierStatus active={selected.active} />
          </div>
          {canManage && (
            <div className="actions">
              <button type="button" className="button button--secondary" disabled={!!operation} onClick={() => {
                setEditor('update')
                setConfirming(false)
                setFeedback(undefined)
              }}>Editar fornecedor</button>
              {selected.active && !confirming && (
                <button type="button" className="button button--danger" disabled={!!operation} onClick={() => {
                  setConfirming(true)
                  setEditor(undefined)
                  setFeedback(undefined)
                }}>Inativar fornecedor</button>
              )}
            </div>
          )}
          {confirming && (
            <div className="stack">
              <Notice>Confirme a inativação de {selected.name}. Os documentos vinculados ficam disponíveis no histórico.</Notice>
              <div className="actions">
                <button type="button" className="button button--danger" disabled={!!operation} onClick={() => void inactivate()}>
                  {operation === 'inactivate' ? 'Inativando…' : 'Confirmar inativação'}
                </button>
                <button type="button" className="button button--secondary" disabled={!!operation}
                  onClick={() => setConfirming(false)}>Voltar</button>
              </div>
            </div>
          )}
          <SupplierPurchases key={selected.id} supplier={selected} canUse={canUse} canCorrect={canManage}
            disabled={!!operation || confirming} />
        </section>
      )}
    </div>
  )
}

function SupplierForm({ supplier, busy, onSave, onCancel }: {
  supplier?: Supplier
  busy: boolean
  onSave: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  return (
    <section className="panel stack" aria-labelledby="supplier-form-title">
      <h2 id="supplier-form-title">{supplier ? 'Editar fornecedor' : 'Cadastrar fornecedor'}</h2>
      <form className="stack" onSubmit={onSave}>
        <div className="form-grid">
          <label className="field"><span>Código</span>
            <input name="code" defaultValue={supplier?.code} maxLength={40} required disabled={busy} autoFocus />
          </label>
          <label className="field"><span>Nome do fornecedor</span>
            <input name="name" defaultValue={supplier?.name} maxLength={120} required disabled={busy} />
          </label>
        </div>
        <div className="actions">
          <button type="submit" className="button" disabled={busy}>{busy ? 'Salvando…' : 'Salvar fornecedor'}</button>
          <button type="button" className="button button--secondary" disabled={busy} onClick={onCancel}>Voltar</button>
        </div>
      </form>
    </section>
  )
}

function SupplierPurchases({ supplier, canUse, canCorrect, disabled }: {
  supplier: Supplier; canUse: boolean; canCorrect: boolean; disabled: boolean
}) {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const [openPurchase, setOpenPurchase] = useState<Purchase>()
  const attempt = useRef<{ id: string; reference: string } | null>(null)
  const params = new URLSearchParams({ supplierId: supplier.id, page: String(page) })
  const result = usePage<Purchase>('/purchases?' + params, revision)

  async function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || disabled) return
    const form = event.currentTarget
    const reference = String(new FormData(form).get('reference')).trim()
    if (attempt.current?.reference !== reference) attempt.current = { id: crypto.randomUUID(), reference }
    const id = attempt.current.id
    setPending(true)
    setFeedback(undefined)
    try {
      const purchase = await api<Purchase>('/purchases/' + id, {
        method: 'PUT', body: JSON.stringify({ supplierId: supplier.id, reference }),
      })
      attempt.current = null
      form.reset()
      setPage(1)
      setRevision((current) => current + 1)
      setOpenPurchase(purchase)
      setFeedback({ tone: 'success', text: 'Rascunho de compra criado.' })
    } catch (error) {
      setFeedback({ tone: 'error', text: errorMessage(error) })
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="stack" aria-labelledby="supplier-purchases-title">
      <h3 id="supplier-purchases-title">Compras vinculadas</h3>
      {supplier.active && canUse && (
        <form className="form-grid supplier-draft" onSubmit={(event) => void createDraft(event)}>
          <label className="field"><span>Referência da compra</span>
            <input name="reference" maxLength={100} required disabled={pending || disabled} />
          </label>
          <button className="button" type="submit" disabled={pending || disabled}>
            {pending ? 'Criando…' : 'Criar rascunho de compra'}
          </button>
        </form>
      )}
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
      {!result && <Notice>Carregando histórico de compras…</Notice>}
      {result?.error && <LoadError text={result.error} retry={() => setRevision((current) => current + 1)} />}
      {result?.data && (
        <>
          {result.data.items.length === 0 ? <Notice>Nenhum documento de compra vinculado.</Notice> : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Histórico de compras">
              <table aria-labelledby="supplier-purchases-title">
                <thead><tr><th scope="col">Referência</th><th scope="col">Fornecedor no documento</th>
                  <th scope="col">Situação</th><th scope="col">Criado em</th><th scope="col">Ação</th></tr></thead>
                <tbody>{result.data.items.map((purchase) => (
                  <tr key={purchase.id}>
                    <td>{purchase.reference}</td>
                    <td>{purchase.supplierName}<span className="supplier-document-code">{purchase.supplierCode}</span></td>
                    <td><span className="badge">{purchaseStatus(purchase.status)}</span></td>
                    <td>{dateTime.format(new Date(purchase.createdAt))}</td>
                    <td><button type="button" className="button button--secondary" disabled={disabled || pending}
                      aria-label={`Abrir compra ${purchase.reference}`} onClick={() => setOpenPurchase(purchase)}>Abrir</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <Pagination data={result.data} label="Páginas de compras" onPage={setPage} />
        </>
      )}
      {openPurchase && (
        <PurchaseDetails key={openPurchase.id} purchase={openPurchase} canReceive={canUse && supplier.active} canCorrect={canCorrect}
          disabled={disabled} onChanged={() => setRevision((current) => current + 1)} onClose={() => setOpenPurchase(undefined)} />
      )}
    </section>
  )
}

function LoadError({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div className="stack">
      <Notice tone="error">{text}</Notice>
      <div><button type="button" className="button button--secondary" onClick={retry}>Tentar novamente</button></div>
    </div>
  )
}

function SupplierStatus({ active }: { active: boolean }) {
  return <span className={active ? 'badge' : 'badge supplier-inactive'}>{active ? 'Ativo' : 'Inativo'}</span>
}

function Pagination({ data, onPage, label }: {
  data: Page<unknown>
  onPage: (page: number) => void
  label: string
}) {
  const last = Math.max(1, Math.ceil(data.total / data.pageSize))
  if (last === 1 && data.page === 1) return null

  return (
    <nav aria-label={label} className="actions">
      <button type="button" className="button button--secondary" disabled={data.page <= 1}
        onClick={() => onPage(data.page - 1)}>Anterior</button>
      <span className="muted">Página {data.page} de {last}</span>
      <button type="button" className="button button--secondary" disabled={data.page >= last}
        onClick={() => onPage(data.page + 1)}>Próxima</button>
    </nav>
  )
}
