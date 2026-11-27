import { useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { Notice, PageHeader } from '../../ui'
import { roleLabels, type AccessProfile, type StoreDetails, type StoreUser } from './types'
import './access.css'

type AccessData = { store: StoreDetails; users: StoreUser[]; profiles: AccessProfile[] }

export function AccessPage({ onStoreChanged }: { onStoreChanged: (name: string) => void }) {
  const [data, setData] = useState<AccessData>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [editingId, setEditingId] = useState<string>()
  const editing = data?.users.find((user) => user.id === editingId)

  useEffect(() => {
    const request = new AbortController()
    const options = { signal: request.signal }
    Promise.all([
      api<StoreDetails>('/admin/store', options),
      api<StoreUser[]>('/admin/users', options),
      api<AccessProfile[]>('/admin/profiles', options),
    ]).then(([store, users, profiles]) => {
      if (!request.signal.aborted) setData({ store, users, profiles })
    }).catch((failure) => {
      if (!request.signal.aborted) setError(errorMessage(failure))
    })
    return () => request.abort()
  }, [attempt])

  function updateUser(user: StoreUser) {
    setData((current) => {
      if (!current) return current
      const users = [...current.users.filter((candidate) => candidate.id !== user.id), user]
      users.sort((first, second) => first.name.localeCompare(second.name, 'pt-BR'))
      return { ...current, users }
    })
  }

  function updateStore(store: StoreDetails) {
    setData((current) => current && { ...current, store })
    onStoreChanged(store.name)
  }

  function addProfile(profile: AccessProfile) {
    setData((current) => current && {
      ...current,
      profiles: [...current.profiles, profile].sort((first, second) => first.name.localeCompare(second.name, 'pt-BR')),
    })
  }

  return (
    <div className="page">
      <PageHeader title="Loja e acessos" description="Gerencie os dados da loja e os perfis da equipe." />
      {error ? (
        <div className="stack">
          <Notice tone="error">{error}</Notice>
          <div>
            <button type="button" className="button button--secondary" onClick={() => {
              setError('')
              setAttempt((current) => current + 1)
            }}>Tentar novamente</button>
          </div>
        </div>
      ) : data ? (
        <div className="stack">
          <StorePanel store={data.store} onSaved={updateStore} />
          <NewProfilePanel onSaved={addProfile} />
          <NewUserPanel profiles={data.profiles} onSaved={updateUser} />
          <section className="panel" aria-labelledby="users-heading">
            <h2 id="users-heading">Usuários da loja</h2>
            <div className="table-wrap">
              <table aria-labelledby="users-heading">
                <thead>
                  <tr>
                    <th scope="col">Usuário</th>
                    <th scope="col">Perfil</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {data.users.map((user) => (
                    <tr key={user.id}>
                      <td><strong>{user.name}</strong><span className="access-user-email">{user.email}</span></td>
                      <td>{user.profileName}</td>
                      <td><span className={`access-state${user.active ? '' : ' access-state--blocked'}`}>
                        {user.active ? 'Ativo' : 'Bloqueado'}
                      </span></td>
                      <td>
                        <button type="button" className="button button--secondary"
                          aria-label={`Editar acesso de ${user.email}`}
                          aria-controls={editingId === user.id ? 'access-edit' : undefined}
                          aria-expanded={editingId === user.id}
                          onClick={() => setEditingId(editingId === user.id ? undefined : user.id)}>
                          Editar acesso
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {editing && <EditUserPanel key={editing.id} user={editing} profiles={data.profiles}
            onSaved={updateUser} onClose={() => setEditingId(undefined)} />}
        </div>
      ) : <Notice>Carregando dados da loja…</Notice>}
    </div>
  )
}

function StorePanel({ store, onSaved }: { store: StoreDetails; onSaved: (store: StoreDetails) => void }) {
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'error' | 'success' }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setFeedback(undefined)
    try {
      const updated = await api<StoreDetails>('/admin/store', {
        method: 'PUT',
        body: JSON.stringify({ name: form.get('name') }),
      })
      onSaved(updated)
      setFeedback({ text: 'Dados da loja atualizados.', tone: 'success' })
    } catch (failure) {
      setFeedback({ text: errorMessage(failure), tone: 'error' })
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="store-heading">
      <h2 id="store-heading">Dados da loja</h2>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <label className="field">
            <span>Nome da loja</span>
            <input key={store.name} name="name" defaultValue={store.name} maxLength={100} required />
          </label>
        </div>
        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        <div><button type="submit" className="button" disabled={pending}>{pending ? 'Salvando…' : 'Salvar loja'}</button></div>
      </form>
    </section>
  )
}

function NewProfilePanel({ onSaved }: { onSaved: (profile: AccessProfile) => void }) {
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'error' | 'success' }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setPending(true)
    setFeedback(undefined)
    try {
      const created = await api<AccessProfile>('/admin/profiles', {
        method: 'POST',
        body: JSON.stringify({ name: form.get('name'), role: form.get('role') }),
      })
      onSaved(created)
      formElement.reset()
      setFeedback({ text: 'Perfil criado.', tone: 'success' })
    } catch (failure) {
      setFeedback({ text: errorMessage(failure), tone: 'error' })
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="new-profile-heading">
      <h2 id="new-profile-heading">Novo perfil</h2>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <label className="field"><span>Nome do perfil</span><input name="name" maxLength={100} required /></label>
          <label className="field">
            <span>Permissão base</span>
            <select name="role" defaultValue="caixa">
              {Object.entries(roleLabels).map(([role, label]) => <option value={role} key={role}>{label}</option>)}
            </select>
          </label>
        </div>
        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        <div><button type="submit" className="button" disabled={pending}>{pending ? 'Criando…' : 'Criar perfil'}</button></div>
      </form>
    </section>
  )
}

function NewUserPanel({ profiles, onSaved }: { profiles: AccessProfile[]; onSaved: (user: StoreUser) => void }) {
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'error' | 'success' }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setPending(true)
    setFeedback(undefined)
    try {
      const created = await api<StoreUser>('/admin/users', {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(form)),
      })
      onSaved(created)
      formElement.reset()
      setFeedback({ text: 'Usuário criado.', tone: 'success' })
    } catch (failure) {
      setFeedback({ text: errorMessage(failure), tone: 'error' })
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="new-user-heading">
      <h2 id="new-user-heading">Novo usuário</h2>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <label className="field"><span>Nome</span><input name="name" maxLength={100} required /></label>
          <label className="field"><span>E-mail</span><input name="email" type="email" maxLength={254} required /></label>
          <label className="field">
            <span>Senha inicial</span>
            <input name="password" type="password" autoComplete="new-password"
              minLength={8} maxLength={128} aria-describedby="password-length" required />
            <small id="password-length">De 8 a 128 caracteres.</small>
          </label>
          <ProfileField profiles={profiles} initialProfileId={profiles.find((profile) => profile.role === 'caixa')?.id} />
        </div>
        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        <div><button type="submit" className="button" disabled={pending}>{pending ? 'Criando…' : 'Criar usuário'}</button></div>
      </form>
    </section>
  )
}

function EditUserPanel({ user, profiles, onSaved, onClose }: {
  user: StoreUser
  profiles: AccessProfile[]
  onSaved: (updated: StoreUser) => void
  onClose: () => void
}) {
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; tone: 'error' | 'success' }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setFeedback(undefined)
    try {
      const updated = await api<StoreUser>(`/admin/users/${user.id}/access`, {
        method: 'PUT',
        body: JSON.stringify({ profileId: form.get('profileId'), active: form.get('active') === 'true' }),
      })
      onSaved(updated)
      setFeedback({ text: 'Acesso atualizado.', tone: 'success' })
    } catch (failure) {
      setFeedback({ text: errorMessage(failure), tone: 'error' })
    } finally {
      setPending(false)
    }
  }

  return (
    <section id="access-edit" className="panel" aria-labelledby="edit-user-heading">
      <h2 id="edit-user-heading">Editar acesso</h2>
      <p>{user.name} · {user.email}</p>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid">
          <ProfileField profiles={profiles} initialProfileId={user.profileId} />
          <label className="field">
            <span>Situação</span>
            <select name="active" defaultValue={String(user.active)}>
              <option value="true">Ativo</option>
              <option value="false">Bloqueado</option>
            </select>
          </label>
        </div>
        {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        <div className="access-actions">
          <button type="submit" className="button" disabled={pending}>{pending ? 'Salvando…' : 'Salvar acesso'}</button>
          <button type="button" className="button button--secondary" onClick={onClose}>Fechar edição</button>
        </div>
      </form>
    </section>
  )
}

function ProfileField({ profiles, initialProfileId }: { profiles: AccessProfile[]; initialProfileId?: string }) {
  return (
    <label className="field">
      <span>Perfil</span>
      <select name="profileId" defaultValue={initialProfileId ?? ''} required>
        <option value="" disabled>Escolha um perfil</option>
        {profiles.map((profile) => <option value={profile.id} key={profile.id}>{profile.name}</option>)}
      </select>
    </label>
  )
}
