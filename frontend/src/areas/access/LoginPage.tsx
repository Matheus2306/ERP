import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { Notice } from '../../ui'
import type { SessionUser } from './types'

export function LoginPage({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const user = await api<SessionUser>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      })
      onLogin(user)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel login-panel" aria-labelledby="login-title">
      <h1 id="login-title">Entrar no ERP</h1>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <label className="field">
          <span>E-mail</span>
          <input name="email" type="email" autoComplete="username" maxLength={254} required />
        </label>
        <label className="field">
          <span>Senha</span>
          <input name="password" type="password" autoComplete="current-password" maxLength={128} required />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" className="button" disabled={pending}>{pending ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </section>
  )
}
