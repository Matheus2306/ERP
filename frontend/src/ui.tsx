import type { ReactNode } from 'react'

export function PageHeader({
  title, description, action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <header className="page-header">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </header>
  )
}

export function Notice({ children, tone = 'muted' }: {
  children: ReactNode
  tone?: 'error' | 'success' | 'muted'
}) {
  return (
    <p className={`notice notice--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  )
}

export const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
})

const storeDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })

export function storeDateValue(date = new Date()) {
  return storeDay.format(date)
}
