import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { Notice, PageHeader } from '../../ui'
import type { Role } from '../access/types'
import { CustomerSearch, type Customer } from './CustomerSearch'

export function canViewCustomers(role: Role) {
  return ['admin', 'gerente', 'caixa'].includes(role)
}

export function CustomersPage({ role }: { role: Role }) {
  const [form, setForm] = useState<{ customer?: Customer }>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [revision, setRevision] = useState(0)
  const canEdit = role === 'admin' || role === 'gerente'
  const customer = form?.customer

  function openForm(entry?: Customer) {
    setForm({ customer: entry })
    setError('')
    setSuccess('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    try {
      await api<Customer>(customer ? '/customers/' + customer.id : '/customers', {
        method: customer ? 'PUT' : 'POST',
        body: JSON.stringify({ code: data.get('code'), name: data.get('name') }),
      })
      setForm(undefined)
      setSuccess(customer ? 'Cliente atualizado.' : 'Cliente cadastrado.')
      setRevision((previous) => previous + 1)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <PageHeader title="Clientes" action={
        <button className="button" type="button" disabled={saving} onClick={() => openForm()}>Novo cliente</button>
      } />
      {success && <Notice tone="success">{success}</Notice>}
      {form && <section className="panel stack" aria-labelledby="customer-form-title">
        <h2 id="customer-form-title">{customer ? 'Editar cliente' : 'Cadastrar cliente'}</h2>
        <form key={customer?.id ?? 'new'} className="stack" onSubmit={(event) => void save(event)}>
          <div className="form-grid">
            <label className="field"><span>Código</span>
              <input name="code" maxLength={40} defaultValue={customer?.code} disabled={saving} required autoFocus />
            </label>
            <label className="field"><span>Nome do cliente</span>
              <input name="name" maxLength={120} defaultValue={customer?.name} disabled={saving} required />
            </label>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="actions">
            <button className="button" type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar cliente'}</button>
            <button className="button button--secondary" type="button" disabled={saving}
              onClick={() => setForm(undefined)}>Voltar</button>
          </div>
        </form>
      </section>}
      <section className="panel stack" aria-labelledby="customers-title">
        <h2 id="customers-title">Lista de clientes</h2>
        <CustomerSearch revision={revision} action={canEdit ? (entry) => (
          <button className="button button--secondary" type="button" disabled={saving}
            aria-label={'Editar cliente ' + entry.code} onClick={() => openForm(entry)}>Editar</button>
        ) : undefined} />
      </section>
    </div>
  )
}
