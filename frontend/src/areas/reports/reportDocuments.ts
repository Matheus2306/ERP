import { api, ApiError } from '../../api'
import { money } from '../../ui'
import type { CashSession } from '../cash/types'
import { purchaseStatus, type Purchase } from '../purchasing/types'
import { salePaymentLabels, saleStatusLabels, type Sale } from '../sales/types'
import { reportDate, reportMovementLabels, shortDocumentId, type Origin } from './types'

export type DocumentTable = { label: string; columns: string[]; rows: string[][] }
export type SourceDocument = {
  title: string
  reference: string
  fields: Array<[string, string]>
  table?: DocumentTable
  related?: { label: string; origin: Origin }
}

type Settlement = { accountName: string; reference: string; settledOn: string; actorName: string }
type SourcePayable = {
  id: string; purchaseId: string | null; supplierName: string; reference: string; amount: number; paidAmount: number
  outstanding: number; dueDate: string; createdAt: string; voidedAt: string | null
  payments: Array<{ paidOn: string; amount: number; accountName: string; reference: string; actorName: string }>
}
type SourceCard = {
  saleId: string; grossAmount: number; dueDate: string; paymentReference: string | null; confirmedAt: string | null
  status: 'pending' | 'settled'; settlement: (Settlement & { fee: number; netAmount: number }) | null
}
type SourceCredit = {
  purchaseId: string; supplierName: string; purchaseReference: string; amount: number; createdAt: string | null
  status: 'pending' | 'settled'; settlement: Settlement | null
}
type SourceReturn = {
  id: string; saleId: string; reason: string; amount: number; createdAt: string; actorName: string
  paymentMethod: Sale['paymentMethod']; refundStatus: 'pending' | 'not-required' | 'confirmed'
  refund: { accountId: string; reference: string; refundedOn: string } | null
  items: Array<{ sku: string; productName: string; quantity: number; destination: 'restock' | 'damaged'; amount: number }>
}
type SourceStockCount = {
  id: string; productName: string; sku: string; status: string; expectedOnHand: number; countedOnHand: number | null
  variance: number | null; reason: string | null; createdAt: string; countedAt: string | null
  countedByName: string | null; approvedAt: string | null; approvedByName: string | null
}
type SourceStock = {
  productId: string; onHand: number
  movements: Array<{
    id: string; kind: string; quantity: number; balanceAfter: number; createdAt: string; reason: string | null
  }>
}
type SourceOpening = {
  origin: string; cutoffDate: string; createdAt: string; actorName: string; stockUnits: number
  payableTotal: number; receivableTotal: number
  rows: Array<{
    kind: 'stock' | 'payable' | 'receivable'; code: string; reference: string | null; quantity: number | null
    amount: number | null; dueDate: string | null; status: 'created' | 'reused'
  }>
}

const refundLabels = { pending: 'Restituição pendente', confirmed: 'Restituição confirmada', 'not-required': 'Sem restituição' }
const cashMovementLabels = {
  supply: 'Suprimento', withdrawal: 'Sangria', receipt: 'Recebimento', reversal: 'Estorno', refund: 'Devolução',
}
const openingLabels = { stock: 'Estoque', payable: 'Conta a pagar', receivable: 'Conta a receber' }
const stockCountLabels: Record<string, string> = {
  draft: 'Em contagem', review: 'Aguardando aprovação', matched: 'Sem divergência', approved: 'Aprovada', abandoned: 'Descartada',
}
const accountLabels: Record<string, string> = { bank: 'Conta bancária', treasury: 'Tesouraria' }
const missing = '—'

function formatMoney(value?: number | null) {
  return value == null ? missing : money.format(value)
}

function formatUnits(value?: number | null) {
  return value == null ? missing : value.toLocaleString('pt-BR') + ' un.'
}

function settlementFields(settlement: Settlement): Array<[string, string]> {
  return [
    ['Liquidado em', reportDate(settlement.settledOn)],
    ['Referência da liquidação', settlement.reference],
    ['Conta', settlement.accountName],
    ['Registrado por', settlement.actorName],
  ]
}

function saleDocument(sale: Sale): SourceDocument {
  return {
    title: 'Venda ' + shortDocumentId(sale.id),
    reference: sale.paymentReference ?? sale.id,
    fields: [
      ['Situação', saleStatusLabels[sale.status]], ['Confirmação', reportDate(sale.confirmedAt)], ['Cliente', sale.customerName ?? missing],
      ['Forma de pagamento', salePaymentLabels[sale.paymentMethod]], ['Total', formatMoney(sale.total)],
      ['Desconto', formatMoney(sale.discount)],
      ...(sale.cancelledAt ? [
        ['Estornada em', reportDate(sale.cancelledAt)], ['Estornada por', sale.cancelledByName ?? missing],
        ['Motivo do estorno', sale.cancellationReason ?? missing],
      ] as Array<[string, string]> : []),
    ],
    table: {
      label: 'Itens da venda', columns: ['SKU', 'Produto', 'Quantidade', 'Preço unitário', 'Total'],
      rows: sale.items.map((line) => [
        line.sku, line.productName, formatUnits(line.quantity), formatMoney(line.unitPrice), formatMoney(line.lineTotal),
      ]),
    },
  }
}

function purchaseDocument(purchase: Purchase): SourceDocument {
  return {
    title: 'Compra',
    reference: purchase.reference,
    fields: [
      ['Fornecedor', purchase.supplierName], ['Situação', purchaseStatus(purchase.status)],
      ['Recebida em', reportDate(purchase.receivedAt)], ['Vencimento', reportDate(purchase.dueDate)],
      ['Valor total', formatMoney(purchase.total)],
      ...(purchase.correctedAt ? [
        ['Corrigida em', reportDate(purchase.correctedAt)], ['Motivo da correção', purchase.correctionReason ?? missing],
      ] as Array<[string, string]> : []),
    ],
    table: {
      label: 'Itens da compra', columns: ['SKU', 'Produto', 'Quantidade', 'Custo unitário', 'Total'],
      rows: purchase.items.map((line) => [
        line.sku, line.productName, formatUnits(line.quantity), formatMoney(line.unitCost), formatMoney(line.lineTotal),
      ]),
    },
  }
}

function returnDocument(entry: SourceReturn): SourceDocument {
  const fields: Array<[string, string]> = [
    ['Situação', refundLabels[entry.refundStatus]], ['Devolvida em', reportDate(entry.createdAt)],
    ['Responsável', entry.actorName], ['Valor da devolução', money.format(entry.amount)],
    ['Pagamento original', salePaymentLabels[entry.paymentMethod]], ['Motivo', entry.reason],
  ]
  if (entry.refund) {
    fields.push(
      ['Restituída em', reportDate(entry.refund.refundedOn)], ['Referência da restituição', entry.refund.reference],
      ['Conta', accountLabels[entry.refund.accountId] ?? entry.refund.accountId],
    )
  }
  return {
    title: 'Devolução ' + shortDocumentId(entry.id),
    reference: entry.id,
    fields,
    related: { label: 'Ver venda original', origin: { kind: 'sale', id: entry.saleId } },
    table: {
      label: 'Itens devolvidos', columns: ['SKU', 'Produto', 'Quantidade', 'Destino', 'Valor'],
      rows: entry.items.map((item) => [
        item.sku, item.productName, formatUnits(item.quantity),
        item.destination === 'restock' ? 'Reposto em estoque' : 'Avariado', money.format(item.amount),
      ]),
    },
  }
}

function payableDocument(entry: SourcePayable, openingId?: string | null): SourceDocument {
  return {
    title: 'Conta a pagar',
    reference: entry.reference,
    fields: [
      ['Fornecedor', entry.supplierName], ['Situação', entry.voidedAt ? 'Compensada' : entry.outstanding > 0 ? 'Em aberto' : 'Liquidada'],
      ['Origem', entry.purchaseId ? 'Recebimento de compra' : 'Carga de abertura'],
      ['Registrada em', reportDate(entry.createdAt)], ['Vencimento', reportDate(entry.dueDate)],
      ['Valor original', money.format(entry.amount)], ['Valor pago', money.format(entry.paidAmount)],
      ['Saldo atual', money.format(entry.outstanding)],
    ],
    related: entry.purchaseId ? { label: 'Ver compra vinculada', origin: { kind: 'purchase', id: entry.purchaseId } }
      : openingId ? { label: 'Ver carga de abertura', origin: { kind: 'opening', id: openingId } } : undefined,
    table: {
      label: 'Baixas do título', columns: ['Pagamento em', 'Conta', 'Referência', 'Valor', 'Operador'],
      rows: entry.payments.map((payment) => [
        reportDate(payment.paidOn), payment.accountName, payment.reference, money.format(payment.amount), payment.actorName,
      ]),
    },
  }
}

function cardDocument(entry: SourceCard): SourceDocument {
  const fields: Array<[string, string]> = [
    ['Situação', entry.status === 'settled' ? 'Liquidado' : 'Pendente'], ['Venda confirmada em', reportDate(entry.confirmedAt)],
    ['Previsão de crédito', reportDate(entry.dueDate)], ['Valor bruto', money.format(entry.grossAmount)],
  ]
  if (entry.settlement) {
    fields.push(['Taxa', money.format(entry.settlement.fee)], ['Valor líquido', money.format(entry.settlement.netAmount)],
      ...settlementFields(entry.settlement))
  }
  return {
    title: 'Recebível de cartão', reference: entry.paymentReference ?? entry.saleId, fields,
    related: { label: 'Ver venda do cartão', origin: { kind: 'sale', id: entry.saleId } },
  }
}

function creditDocument(entry: SourceCredit): SourceDocument {
  const fields: Array<[string, string]> = [
    ['Fornecedor', entry.supplierName], ['Situação', entry.status === 'settled' ? 'Liquidado' : 'Pendente'],
    ['Criado em', reportDate(entry.createdAt)], ['Valor do crédito', money.format(entry.amount)],
    ...(entry.settlement ? settlementFields(entry.settlement) : []),
  ]
  return {
    title: 'Crédito com fornecedor', reference: entry.purchaseReference, fields,
    related: { label: 'Ver compra corrigida', origin: { kind: 'purchase', id: entry.purchaseId } },
  }
}

function stockCountDocument(entry: SourceStockCount): SourceDocument {
  return {
    title: 'Contagem de estoque',
    reference: entry.sku + ' · ' + entry.productName,
    fields: [
      ['Documento', shortDocumentId(entry.id)], ['Situação', stockCountLabels[entry.status] ?? entry.status],
      ['Iniciada em', reportDate(entry.createdAt)], ['Estoque esperado', formatUnits(entry.expectedOnHand)],
      ['Estoque contado', formatUnits(entry.countedOnHand)], ['Diferença', formatUnits(entry.variance)],
      ['Motivo', entry.reason ?? missing], ['Contada em', reportDate(entry.countedAt)], ['Contada por', entry.countedByName ?? missing],
      ['Aprovada em', reportDate(entry.approvedAt)], ['Aprovada por', entry.approvedByName ?? missing],
    ],
  }
}

function openingDocument(entry: SourceOpening): SourceDocument {
  return {
    title: 'Carga de abertura', reference: entry.origin,
    fields: [
      ['Data de corte', reportDate(entry.cutoffDate)], ['Confirmada em', reportDate(entry.createdAt)],
      ['Responsável', entry.actorName], ['Estoque conciliado', formatUnits(entry.stockUnits)],
      ['A pagar na abertura', money.format(entry.payableTotal)], ['A receber na abertura', money.format(entry.receivableTotal)],
    ],
    table: {
      label: 'Linhas conciliadas da abertura', columns: ['Tipo', 'Código', 'Referência', 'Saldo', 'Vencimento', 'Conciliação'],
      rows: entry.rows.map((item) => [
        openingLabels[item.kind], item.code, item.reference ?? missing,
        item.kind === 'stock' ? formatUnits(item.quantity) : formatMoney(item.amount),
        reportDate(item.dueDate), item.status === 'reused' ? 'Abertura existente conciliada' : 'Lançamento criado',
      ]),
    },
  }
}

function stockDocument(entry: SourceStock, label: string): SourceDocument {
  return {
    title: 'Histórico de estoque',
    reference: label,
    fields: [['Produto', shortDocumentId(entry.productId)], ['Saldo atual', formatUnits(entry.onHand)]],
    table: {
      label: 'Extrato de estoque do produto', columns: ['Data', 'Movimento', 'Quantidade', 'Saldo após', 'Motivo'],
      rows: entry.movements.map((item) => [
        reportDate(item.createdAt), reportMovementLabels[item.kind] ?? item.kind, formatUnits(item.quantity),
        formatUnits(item.balanceAfter), item.reason ?? missing,
      ]),
    },
  }
}

function cashDocument(entry: CashSession): SourceDocument {
  return {
    title: entry.closedAt ? 'Fechamento de caixa' : 'Sessão de caixa',
    reference: entry.openedByName + ' · ' + shortDocumentId(entry.id),
    fields: [
      ['Abertura', reportDate(entry.openedAt)], ['Operador de abertura', entry.openedByName],
      ['Fundo inicial', money.format(entry.openingAmount)], ['Fechamento', reportDate(entry.closedAt)],
      ['Responsável pelo fechamento', entry.closedByName ?? missing], ['Valor esperado', formatMoney(entry.expectedAmount)],
      ['Valor contado', formatMoney(entry.countedAmount)], ['Diferença', formatMoney(entry.difference)],
    ],
    table: {
      label: 'Movimentos da sessão de caixa', columns: ['Data', 'Movimento', 'Valor', 'Motivo', 'Momento'],
      rows: entry.movements.map((item) => [
        reportDate(item.createdAt), cashMovementLabels[item.kind],
        money.format(item.kind === 'supply' || item.kind === 'receipt' ? item.amount : -item.amount),
        item.reason, item.postClose ? 'Após o fechamento' : 'Durante a sessão',
      ]),
    },
  }
}

export async function readOrigin(origin: Origin, label: string, signal: AbortSignal): Promise<SourceDocument> {
  const id = encodeURIComponent(origin.id)
  const options = { signal }
  switch (origin.kind) {
    case 'sale': return saleDocument(await api<Sale>('/sales/' + id, options))
    case 'purchase': return purchaseDocument(await api<Purchase>('/purchases/' + id, options))
    case 'return': {
      if (!origin.parentId) throw new ApiError(404, 'A venda vinculada à devolução não foi identificada.')
      const entries = await api<SourceReturn[]>('/sales/' + encodeURIComponent(origin.parentId) + '/returns', options)
      const entry = entries.find((candidate) => candidate.id === origin.id)
      if (!entry) throw new ApiError(404, 'Devolução não encontrada.')
      return returnDocument(entry)
    }
    case 'payable': return payableDocument(await api<SourcePayable>('/finance/payables/' + id, options), origin.parentId)
    case 'card': return cardDocument(await api<SourceCard>('/finance/receivables/' + id, options))
    case 'supplier-credit': {
      const [entry] = await api<SourceCredit[]>('/finance/supplier-credits?purchaseId=' + id, options)
      if (!entry) throw new ApiError(404, 'Crédito com fornecedor não encontrado.')
      return creditDocument(entry)
    }
    case 'stock-count': return stockCountDocument(await api<SourceStockCount>('/stock-counts/' + id, options))
    case 'opening': return openingDocument(await api<SourceOpening>('/opening-loads/' + id, options))
    case 'stock': return stockDocument(await api<SourceStock>('/products/' + id + '/stock', options), label)
    case 'cash': return cashDocument(await api<CashSession>('/cash/sessions/' + id, options))
  }
}
