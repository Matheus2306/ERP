export type Purchase = {
  id: string
  supplierCode: string
  supplierName: string
  reference: string
  status: 'draft' | 'received' | 'corrected'
  createdAt: string
  dueDate: string | null
  total: number | null
  updatedAt: string | null
  receivedAt: string | null
  correctedAt: string | null
  correctionReason: string | null
  items: PurchaseItem[]
}

export type PurchaseItem = {
  productId: string
  productName: string
  sku: string
  quantity: number
  unitCost: number
  lineTotal: number
}

export function purchaseStatus(status: Purchase['status']) {
  return { draft: 'Rascunho', received: 'Recebida', corrected: 'Corrigida' }[status]
}
