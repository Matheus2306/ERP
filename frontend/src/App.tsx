import { useEffect, useState } from 'react'
import { api, ApiError, errorMessage } from './api'
import { AccessPage } from './areas/access/AccessPage'
import { LoginPage } from './areas/access/LoginPage'
import type { SessionUser } from './areas/access/types'
import { CashPage } from './areas/cash/CashPage'
import { CatalogPage } from './areas/catalog/CatalogPage'
import { ProductSearchPage } from './areas/catalog/ProductSearchPage'
import { SalePage } from './areas/sales/SalePage'
import { StockPage } from './areas/stock/StockPage'
import { Notice, PageHeader } from './ui'

function currentPage() {
  return window.location.hash.slice(1) || 'inicio'
}

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [page, setPage] = useState(currentPage)

  useEffect(() => {
    const request = new AbortController()
    api<SessionUser>('/auth/me', { signal: request.signal })
      .then(setUser)
      .catch((error: unknown) => {
        if (!request.signal.aborted && !(error instanceof ApiError && error.status === 401)) {
          setMessage(errorMessage(error))
        }
      })
      .finally(() => { if (!request.signal.aborted) setLoading(false) })
    const navigate = () => setPage(currentPage())
    const endSession = () => {
      setUser(null)
      setMessage('Sua sessão terminou. Entre novamente para continuar.')
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('erp:session-ended', endSession)
    return () => {
      request.abort()
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('erp:session-ended', endSession)
    }
  }, [])

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
      setUser(null)
      setMessage('')
      window.location.hash = 'inicio'
    } catch (error) {
      setMessage(errorMessage(error))
    }
  }

  if (loading) {
    return <main className="setup"><Brand /><Notice>Conectando à loja…</Notice></main>
  }
  if (!user) {
    return (
      <main className="sign-in">
        <aside className="sign-in-brand">
          <Brand />
          <div className="sign-in-title">
            <p className="sign-in-headline">Demonstração de varejo</p>
            <p>Catálogo, estoque e caixa em uma loja de teste.</p>
          </div>
        </aside>
        <section className="sign-in-body" aria-label="Acesso à loja">
          <div className="sign-in-form">
            {message && <Notice tone="error">{message}</Notice>}
            <LoginPage onLogin={(account) => { setMessage(''); setUser(account) }} />
          </div>
        </section>
      </main>
    )
  }

  const nav = [
    { id: 'inicio', label: 'Visão geral', icon: '⌂' },
    ...(['admin', 'gerente', 'estoque'].includes(user.role) ? [{ id: 'catalogo', label: 'Produtos', icon: '▦' }] : []),
    ...(['admin', 'gerente', 'estoque', 'caixa'].includes(user.role) ? [{ id: 'buscar', label: 'Buscar produtos', icon: '⌕' }] : []),
    ...(['admin', 'gerente', 'estoque'].includes(user.role) ? [{ id: 'estoque', label: 'Estoque', icon: '◇' }] : []),
    ...(['admin', 'gerente', 'caixa'].includes(user.role) ? [{ id: 'caixa', label: 'Caixa', icon: '▣' }] : []),
    ...(['admin', 'gerente', 'caixa'].includes(user.role) ? [{ id: 'vendas', label: 'Vendas', icon: '↗' }] : []),
    ...(user.role === 'admin' ? [{ id: 'acesso', label: 'Loja e usuários', icon: '⚙' }] : []),
  ]
  const active = nav.find((item) => item.id === page) ?? nav[0]

  return (
    <div className="app-shell">
      <a className="skip" href="#conteudo" onClick={(event) => {
        event.preventDefault()
        document.getElementById('conteudo')?.focus()
      }}>Pular para o conteúdo</a>
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Áreas do ERP">
          {nav.map((item) => (
            <a key={item.id} href={`#${item.id}`} aria-current={active.id === item.id ? 'page' : undefined}>
              <span aria-hidden="true" className="nav-icon">{item.icon}</span>{item.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot"><span className="demo-dot" />Demonstração local</div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span className="store-name"><span aria-hidden="true">⌂</span> {user.storeName}</span>
          <div className="account">
            <span className="avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span>
            <span className="account-name">{user.name}</span>
            <button className="button button--quiet" type="button" onClick={logout}>Sair</button>
          </div>
        </header>
        <main id="conteudo" className="workspace-content" tabIndex={-1}>
          {message && <Notice tone="error">{message}</Notice>}
          {active.id === 'acesso' && (
            <AccessPage onStoreChanged={(storeName) => setUser((account) => account && { ...account, storeName })} />
          )}
          {active.id === 'catalogo' && <CatalogPage />}
          {active.id === 'buscar' && <ProductSearchPage />}
          {active.id === 'estoque' && <StockPage />}
          {active.id === 'caixa' && <CashPage user={user} />}
          {active.id === 'vendas' && <SalePage user={user} />}
          {active.id === 'inicio' && (
              <section className="page">
                <PageHeader title="Visão geral" description={user.storeName} />
                <div className="dashboard-welcome">
                  <div>
                    <h2>Bem-vindo, {user.name.split(' ')[0]}.</h2>
                  </div>
                  <span className="dashboard-pattern" aria-hidden="true">V</span>
                </div>
                <div className="dashboard-links">
                  {nav.filter((item) => item.id !== 'inicio').map((item) => (
                    <a className="panel dashboard-link" href={`#${item.id}`} key={item.id}>
                      <span className="shortcut-icon" aria-hidden="true">{item.icon}</span>
                      <strong>{item.label}</strong><span className="shortcut-arrow" aria-hidden="true">↗</span>
                    </a>
                  ))}
                </div>
              </section>
            )}
        </main>
      </div>
    </div>
  )
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">V</span>
      <span className="brand-name">Vértice<small>ERP de varejo</small></span>
    </div>
  )
}
