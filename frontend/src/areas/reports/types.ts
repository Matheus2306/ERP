import { dateTime } from '../../ui'

export type Origin = {
  kind: 'sale' | 'return' | 'purchase' | 'payable' | 'card' | 'supplier-credit' | 'stock-count' | 'opening' | 'stock' | 'cash'
  id: string
  parentId?: string | null
}

export type ReportEntry = {
  id: string
  kind: string
  date: string
  amount: number
  label: string
  origin: Origin
  account?: string | null
  fee?: number | null
}

export type PendingEntry = {
  id: string
  kind: string
  amount: number
  dueDate: string | null
  label: string
  origin: Origin
}

export type ReportMovement = {
  id: string
  productId: string
  sku: string
  productName: string
  kind: string
  quantity: number
  balanceAfter: number
  at: string
  reason: string | null
  origin: Origin
}

export type OperationsReport = {
  from: string
  to: string
  sales: { gross: number; cancellations: number; returns: number; net: number; entries: ReportEntry[] }
  receipts: {
    cash: number; pix: number; cardGross: number; cardFee: number; cardNet: number
    refunds: number; net: number; entries: ReportEntry[]
  }
  supplier: { paid: number; recovered: number; entries: ReportEntry[] }
  pending: {
    payables: number; cardReceivables: number; openingReceivables: number; supplierCredits: number
    customerRefunds: number; entries: PendingEntry[]
  }
  stock: {
    items: Array<{ id: string; sku: string; name: string; active: boolean; onHand: number; unit: string }>
    movements: ReportMovement[]
  }
  cashSessions: Array<{
    id: string; closedAt: string; openedByName: string
    expectedAmount: number; countedAmount: number; difference: number; origin: Origin
  }>
}

export const reportMovementLabels: Record<string, string> = {
  opening: 'Abertura',
  sale: 'Saída por venda',
  reversal: 'Estorno de venda',
  purchase: 'Recebimento de compra',
  'purchase-fix': 'Correção de compra',
  return: 'Reposição por devolução',
  adjustment: 'Ajuste de contagem',
}

export function reportDate(value?: string | null) {
  if (!value) return '—'
  return value.length === 10 ? value.split('-').reverse().join('/') : dateTime.format(new Date(value))
}

export function shortDocumentId(id: string) {
  return id.slice(0, 8).toUpperCase()
}
