import { Activity, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError, errorMessage } from './api'
import { AccessPage } from './areas/access/AccessPage'
import { LoginPage } from './areas/access/LoginPage'
import type { Role, SessionUser } from './areas/access/types'
import { CashPage } from './areas/cash/CashPage'
import { CatalogPage } from './areas/catalog/CatalogPage'
import { CatalogImportPage } from './areas/catalog/CatalogImportPage'
import { ProductSearchPage } from './areas/catalog/ProductSearchPage'
import { canViewCustomers, CustomersPage } from './areas/customers/CustomersPage'
import { PayablesPage } from './areas/finance/PayablesPage'
import { ReceivablesPage } from './areas/finance/ReceivablesPage'
import { OpeningLoadsPage } from './areas/opening/OpeningLoadsPage'
import { canViewSuppliers, SuppliersPage } from './areas/purchasing/SuppliersPage'
import { OperationsReportPage } from './areas/reports/OperationsReportPage'
import { SalePage } from './areas/sales/SalePage'
import { StockPage } from './areas/stock/StockPage'
import { StockCountsPage } from './areas/stock/StockCountsPage'
import { currentRoute } from './navigation'
import { Notice, PageHeader } from './ui'

const overview = { id: 'inicio', label: 'Visão geral', icon: '⌂' }
const salesRoles: Role[] = ['admin', 'gerente', 'caixa']
const managementRoles: Role[] = ['admin', 'gerente']
const stockRoles: Role[] = ['admin', 'gerente', 'estoque']
const financeRoles: Role[] = ['admin', 'gerente', 'financeiro']

type Area = { id: string; label: string; icon: string }
type AreaGroup = { title: string; items: (Area & { allows: (role: Role) => boolean })[] }

const groups: AreaGroup[] = [
  { title: 'Vendas e caixa', items: [
    { id: 'caixa', label: 'Caixa', icon: '▣', allows: (role) => salesRoles.includes(role) },
    { id: 'vendas', label: 'Vendas', icon: '↗', allows: (role) => salesRoles.includes(role) },
    { id: 'clientes', label: 'Clientes', icon: '◎', allows: canViewCustomers },
  ] },
  { title: 'Estoque e compras', items: [
    { id: 'buscar', label: 'Buscar produtos', icon: '⌕', allows: (role) => role === 'caixa' || stockRoles.includes(role) },
    { id: 'catalogo', label: 'Produtos', icon: '▦', allows: (role) => stockRoles.includes(role) },
    { id: 'estoque', label: 'Estoque', icon: '◇', allows: (role) => stockRoles.includes(role) },
    { id: 'contagens', label: 'Contagens de estoque', icon: '≡', allows: (role) => stockRoles.includes(role) },
    { id: 'fornecedores', label: 'Compras e fornecedores', icon: '▤', allows: canViewSuppliers },
  ] },
  { title: 'Financeiro e relatórios', items: [
    { id: 'pagar', label: 'Contas a pagar', icon: '↘', allows: (role) => financeRoles.includes(role) },
    { id: 'receber', label: 'Cartões a receber', icon: '↗', allows: (role) => financeRoles.includes(role) },
    { id: 'relatorios', label: 'Relatórios operacionais', icon: '▥', allows: (role) => managementRoles.includes(role) },
  ] },
  { title: 'Configuração', items: [
    { id: 'importar', label: 'Importar catálogo', icon: '↓', allows: (role) => managementRoles.includes(role) },
    { id: 'abertura', label: 'Saldos de abertura', icon: '◫', allows: (role) => managementRoles.includes(role) },
    { id: 'acesso', label: 'Loja e usuários', icon: '⚙', allows: (role) => role === 'admin' },
  ] },
]

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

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
    const endSession = () => {
      setUser(null)
      setMessage('Sua sessão terminou. Entre novamente para continuar.')
    }
    window.addEventListener('erp:session-ended', endSession)
    return () => {
      request.abort()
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
            <p>Vendas, compras, estoque e financeiro em uma loja de teste.</p>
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

  return <Workspace key={user.id} user={user} message={message} onLogout={() => void logout()}
    onStoreChanged={(storeName) => setUser((account) => account && { ...account, storeName })} />
}

function Workspace({ user, message, onLogout, onStoreChanged }: {
  user: SessionUser
  message: string
  onLogout: () => void
  onStoreChanged: (name: string) => void
}) {
  const [route, setRoute] = useState(currentRoute)
  const [menuOpen, setMenuOpen] = useState(false)
  const content = useRef<HTMLElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const visibleGroups = groups.map(({ title, items }) => ({
    title, items: items.filter((item) => item.allows(user.role)),
  })).filter(({ items }) => items.length > 0)
  const areas = [overview, ...visibleGroups.flatMap(({ items }) => items)]
  const active = areas.find((item) => item.id === route.page) ?? overview
  const activeId = active.id

  const focusPage = useCallback(() => {
    const headings = content.current?.querySelectorAll<HTMLHeadingElement>('.page-header h1')
    const title = headings && Array.from(headings).find((heading) => heading.getClientRects().length > 0)
    window.scrollTo(0, 0)
    title?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    function navigate() {
      setRoute(currentRoute())
      setMenuOpen(false)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useLayoutEffect(() => {
    focusPage()
  }, [activeId, focusPage])

  const clearSaleRoute = useCallback(() => {
    if (window.location.hash.startsWith('#vendas?')) {
      window.history.replaceState(window.history.state, '', '#vendas')
      setRoute(currentRoute())
    }
  }, [])

  function areaLink(item: Area) {
    return (
      <a href={'#' + item.id} aria-current={activeId === item.id ? 'page' : undefined} onClick={() => {
        setMenuOpen(false)
        if (activeId === item.id) focusPage()
      }}>
        <span aria-hidden="true" className="nav-icon">{item.icon}</span>{item.label}
      </a>
    )
  }

  return (
    <div className="app-shell">
      <a className="skip" href="#conteudo" onClick={(event) => {
        event.preventDefault()
        content.current?.focus()
      }}>Pular para o conteúdo</a>
      <aside className="sidebar" data-expanded={menuOpen} onKeyDown={(event) => {
        if (event.key === 'Escape' && menuOpen) {
          event.preventDefault()
          setMenuOpen(false)
          menuButton.current?.focus()
        }
      }}>
        <div className="sidebar-header">
          <Brand />
          <button className="sidebar-toggle" type="button" ref={menuButton}
            aria-expanded={menuOpen} aria-controls="erp-navigation" onClick={() => setMenuOpen((open) => !open)}>
            <span className="sidebar-toggle-label"><span aria-hidden="true">☰</span> Menu</span>
            <span className="sidebar-current">{active.label}</span>
          </button>
        </div>
        <nav id="erp-navigation" aria-label="Áreas do ERP">
          {areaLink(overview)}
          {visibleGroups.map(({ title, items }) => (
            <div className="sidebar-group" key={title}>
              <p>{title}</p>
              <ul aria-label={title}>{items.map((item) => <li key={item.id}>{areaLink(item)}</li>)}</ul>
            </div>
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
            <button className="button button--quiet" type="button" onClick={onLogout}>Sair</button>
          </div>
        </header>
        <main id="conteudo" className="workspace-content" tabIndex={-1} ref={content}>
          {message && <Notice tone="error">{message}</Notice>}
          {activeId === 'acesso' && <AccessPage onStoreChanged={onStoreChanged} />}
          {activeId === 'catalogo' && <CatalogPage />}
          {activeId === 'buscar' && <ProductSearchPage />}
          {activeId === 'estoque' && <StockPage />}
          {activeId === 'contagens' && <StockCountsPage role={user.role} />}
          {activeId === 'fornecedores' && <SuppliersPage role={user.role} />}
          {activeId === 'clientes' && <CustomersPage role={user.role} />}
          {activeId === 'importar' && <CatalogImportPage />}
          {activeId === 'abertura' && <OpeningLoadsPage />}
          {activeId === 'pagar' && <PayablesPage />}
          {activeId === 'receber' && <ReceivablesPage />}
          {activeId === 'caixa' && <CashPage user={user} returnSaleId={route.saleId} />}
          {activeId === 'relatorios' && <OperationsReportPage />}
          {activeId === 'inicio' && <Overview storeName={user.storeName} areas={areas} />}
          {salesRoles.includes(user.role) && (
            <Activity mode={activeId === 'vendas' ? 'visible' : 'hidden'}>
              <SalePage user={user} resumeSaleId={activeId === 'vendas' ? route.saleId : undefined}
                startNewSale={activeId === 'vendas' && route.newSale} clearSaleRoute={clearSaleRoute} />
            </Activity>
          )}
        </main>
      </div>
    </div>
  )
}

function Overview({ storeName, areas }: { storeName: string; areas: Area[] }) {
  const actions = [
    { id: 'caixa', label: 'Abrir caixa', href: '#caixa' },
    { id: 'vendas', label: 'Nova venda', href: '#vendas?nova=1' },
    { id: 'estoque', label: 'Consultar estoque', href: '#estoque' },
  ].filter(({ id }) => areas.some((area) => area.id === id))
  const shortcuts = actions.length > 0 ? actions : areas.filter(({ id }) => id === 'pagar' || id === 'receber')
    .map(({ id, label }) => ({ id, label, href: '#' + id }))

  return (
    <section className="page">
      <PageHeader title="Visão geral" description={storeName} />
      <section className="dashboard-links" aria-label="Ações da loja">
        {shortcuts.map(({ id, label, href }) => (
          <a className="panel dashboard-link" href={href} key={id}>
            <span className="shortcut-icon" aria-hidden="true">{areas.find((area) => area.id === id)?.icon}</span>
            <strong>{label}</strong><span className="shortcut-arrow" aria-hidden="true">↗</span>
          </a>
        ))}
      </section>
    </section>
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
