export type CashMovementKind = 'supply' | 'withdrawal' | 'receipt' | 'reversal' | 'refund'

export type CashMovement = {
  id: string
  kind: CashMovementKind
  amount: number
  reason: string
  actorId: string
  actorName: string
  createdAt: string
  saleId: string | null
  returnId: string | null
  postClose: boolean
}

type CashClosing = {
  closedAt: null
  closedById: null
  closedByName: null
  expectedAmount: null
  countedAmount: null
  difference: null
} | {
  closedAt: string
  closedById: string
  closedByName: string
  expectedAmount: number
  countedAmount: number
  difference: number
}

export type CashSession = {
  id: string
  openedById: string
  openedByName: string
  openingAmount: number
  openingReason: string
  openedAt: string
  movements: CashMovement[]
} & CashClosing
