export type SaleStatus = 'draft' | 'confirmed' | 'cancelled'
export type SalePaymentMethod = 'cash' | 'pix' | 'card'

export type SaleConfirmation =
  | { paymentMethod: 'cash'; cashSessionId: string }
  | { paymentMethod: 'pix'; accountId: 'bank'; reference: string; creditConfirmed: true }
  | { paymentMethod: 'card'; reference: string; dueDate: string }

export type SaleItem = {
  productId: string
  productName: string
  sku: string
  unitPrice: number
  quantity: number
  lineTotal: number
}

export type Sale = {
  id: string
  createdById: string
  status: SaleStatus
  subtotal: number
  discount: number
  total: number
  createdAt: string
  updatedAt: string
  confirmedAt: string | null
  cashSessionId: string | null
  items: SaleItem[]
  cancelledAt: string | null
  cancelledById: string | null
  cancelledByName: string | null
  cancellationReason: string | null
  customerId: string | null
  customerName: string | null
  paymentMethod: SalePaymentMethod
  paymentReference: string | null
}

export const salePaymentLabels: Record<SalePaymentMethod, string> = {
  cash: 'Dinheiro',
  pix: 'Pix externo',
  card: 'Cartão em uma parcela',
}

export const saleStatusLabels: Record<SaleStatus, string> = {
  draft: 'Rascunho',
  confirmed: 'Confirmada',
  cancelled: 'Estornada',
}
