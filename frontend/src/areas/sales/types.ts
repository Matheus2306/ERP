export type SaleStatus = 'draft' | 'confirmed' | 'cancelled'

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
}

export const saleStatusLabels: Record<SaleStatus, string> = {
  draft: 'Rascunho',
  confirmed: 'Confirmada',
  cancelled: 'Estornada',
}
