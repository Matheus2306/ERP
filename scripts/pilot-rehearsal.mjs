import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { storeDate } from './pilot-checks.mjs'

export async function runPilotRehearsal(helpers) {
  const admin = await helpers.adminSession()
  const [manager, cashier, stock, finance] = await Promise.all([
    helpers.signInAs(admin, 'piloto-gerencia', 'gerente'),
    helpers.signInAs(admin, 'piloto-operacao', 'caixa'),
    helpers.signInAs(admin, 'piloto-inventario', 'estoque'),
    helpers.signInAs(admin, 'piloto-financas', 'financeiro'),
  ]).then((accounts) => accounts.map(({ session }) => session))
  const startedAt = new Date().toISOString()
  const today = storeDate()
  const cutoff = storeDate(-1)
  const dueDate = storeDate(7)
  const token = randomUUID().slice(0, 8).toUpperCase()
  const code = 'PILOTO-' + token
  const sku = code + '-001'
  const importedSkus = 120
  const timingsMs = {}

  async function timed(label, action) {
    const start = performance.now()
    const result = await action()
    timingsMs[label] = Math.round(performance.now() - start)
    return result
  }

  const csv = [
    'sku;nome;categoria;unidade;preco;codigo_barras',
    ...Array.from({ length: importedSkus }, (_, index) => {
      const number = String(index + 1).padStart(3, '0')
      return code + '-' + number + ';Item do ensaio ' + number + ';Mercearia;UN;25,00;'
    }),
  ].join('\n')
  const preview = await timed('catalogPreview', () => manager.post('/catalog-imports/preview', { csv }))
  assert.equal(preview.validCount, importedSkus)
  assert.equal((await manager.get('/products/search?q=' + sku)).total, 0)
  const imported = await timed('catalogImport', () => manager.put('/catalog-imports/' + randomUUID(), { csv }))
  assert.equal(imported.createdCount, importedSkus)
  const { items: [product] } = await stock.get('/products/search?q=' + sku)
  const productPath = '/products/' + product.id + '/stock'
  await helpers.stockOpening(stock, product.id, 10)
  const supplier = await manager.post('/suppliers', { code, name: 'Fornecedor do ensaio' }, 201)
  const customer = await manager.post('/customers', { code, name: 'Cliente do ensaio' }, 201)
  const opening = await manager.put('/opening-loads/' + randomUUID(), {
    origin: 'Encerramento fictício ' + token, cutoffDate: cutoff, rows: [
      { kind: 'stock', code: sku, quantity: 10 },
      { kind: 'payable', code, reference: 'PAG-' + code, amount: 80, dueDate },
      { kind: 'receivable', code, reference: 'REC-' + code, amount: 30, dueDate },
    ],
  }, 201)
  assert.equal(opening.rows.find(({ kind }) => kind === 'stock').status, 'reused')

  const cash = await helpers.openCash(cashier, 100, 'Fundo fictício do ensaio acompanhado')
  const cashDraft = await helpers.saveSale(cashier, [{ productId: product.id, quantity: 2 }])
  const sale = await timed('cashSale', () => helpers.confirmSale(cashier, cashDraft, cash.id))
  await helpers.confirmSale(cashier, cashDraft, cash.id)
  const afterCash = await stock.get(productPath)
  assert.equal(afterCash.onHand, 8)
  assert.equal(afterCash.movements.filter(({ originId }) => originId === sale.id).length, 1)
  const closing = await helpers.closeCash(cashier, cash.id, 149)
  assert.deepEqual([closing.expectedAmount, closing.countedAmount, closing.difference], [150, 149, -1])
  assert.equal(closing.movements.filter(({ kind, saleId }) => kind === 'receipt' && saleId === sale.id).length, 1)

  const purchasePath = '/purchases/' + randomUUID()
  const reference = 'Compra do ensaio ' + token
  await stock.put(purchasePath, { supplierId: supplier.id, reference }, 201)
  const draft = await stock.put(purchasePath + '/draft', {
    dueDate, items: [{ productId: product.id, quantity: 6, unitCost: 20 }],
  })
  const purchase = await timed('purchaseReceipt', () =>
    stock.post(purchasePath + '/confirm', { expectedUpdatedAt: draft.updatedAt }))
  assert.equal((await stock.get(productPath)).onHand, 14)
  const [title] = await finance.get('/finance/payables?purchaseId=' + purchase.id)
  const paid = await finance.put('/finance/payables/' + title.id + '/payments/' + randomUUID(), {
    amount: 40, accountId: 'bank', reference: 'BAIXA-' + code, paidOn: today,
  })
  assert.deepEqual([paid.amount, paid.paidAmount, paid.outstanding], [120, 40, 80])

  const cardDraft = await helpers.saveSale(cashier, [{ productId: product.id, quantity: 3 }])
  const linked = await cashier.put('/sales/' + cardDraft.id + '/customer', { customerId: customer.id })
  const card = await cashier.post('/sales/' + cardDraft.id + '/confirm', {
    paymentMethod: 'card', reference: 'CARTAO-' + code, dueDate, expectedUpdatedAt: linked.updatedAt,
  })
  assert.equal(card.customerName, customer.name)
  assert.equal((await finance.get('/finance/receivables/' + card.id)).status, 'pending')
  const { settlement } = await finance.put('/finance/receivables/' + card.id + '/settlement', {
    fee: 3, accountId: 'bank', reference: 'LIQ-' + code, settledOn: today,
  })
  assert.deepEqual([settlement.grossAmount, settlement.fee, settlement.netAmount], [75, 3, 72])
  const pixDraft = await helpers.saveSale(cashier, [{ productId: product.id, quantity: 1 }])
  const pix = await cashier.post('/sales/' + pixDraft.id + '/confirm', {
    paymentMethod: 'pix', accountId: 'bank', reference: 'PIX-' + code, creditConfirmed: true,
    expectedUpdatedAt: pixDraft.updatedAt,
  })

  const stalePath = '/stock-counts/' + randomUUID()
  await stock.put(stalePath, { productId: product.id }, 201)
  const returnPath = '/sales/' + card.id + '/returns/' + randomUUID()
  const returned = await manager.put(returnPath, {
    reason: 'Devolução de uma unidade íntegra', items: [{ productId: product.id, quantity: 1, destination: 'restock' }],
  })
  assert.deepEqual([returned.amount, returned.refundStatus], [25, 'pending'])
  const refund = await manager.put(returnPath + '/refund', {
    accountId: 'bank', reference: 'REST-' + code, refundedOn: today,
  })
  assert.equal(refund.refundStatus, 'confirmed')
  const incident = await stock.call('PUT', stalePath + '/count', { quantity: 10, reason: 'Conferência do ensaio' }, 409)
  assert.match(incident.body.detail, /nova contagem/)
  await stock.put(stalePath + '/abandonment')
  const countPath = '/stock-counts/' + randomUUID()
  const count = await stock.put(countPath, { productId: product.id }, 201)
  assert.equal(count.expectedOnHand, 11)
  await stock.put(countPath + '/count', { quantity: 10, reason: 'Uma unidade faltante no inventário fictício' })
  assert.equal((await manager.put(countPath + '/approval')).status, 'approved')
  assert.equal((await stock.get(productPath)).onHand, 10)

  const readings = await timed('concurrentReadings', () => Promise.all([
    manager.get('/reports/operations?from=' + today + '&to=' + today),
    cashier.get('/cash/sessions/' + cash.id),
    stock.get(productPath),
    finance.get('/finance/payables/' + title.id),
  ]))
  const [report, closedCash, balance, payable] = readings
  const originIds = new Set([sale.id, card.id, pix.id, returned.id])
  const totalFrom = (entries) => entries.filter(({ origin }) => originIds.has(origin.id))
    .reduce((sum, entry) => sum + entry.amount, 0)
  const soldNet = totalFrom(report.sales.entries)
  const receivedNet = totalFrom(report.receipts.entries)
  assert.deepEqual([soldNet, receivedNet], [125, 122])
  assert.equal(report.stock.items.find(({ id }) => id === product.id).onHand, 10)
  assert.equal(report.stock.movements.find(({ origin }) => origin.id === count.id).quantity, -1)
  assert.equal(report.cashSessions.find(({ id }) => id === cash.id).difference, -1)
  assert.ok(report.pending.entries.some(({ origin, amount }) => origin.kind === 'opening' && origin.id === opening.id && amount === 30))
  assert.deepEqual([closedCash.expectedAmount, closedCash.countedAmount, balance.onHand, payable.outstanding], [150, 149, 10, 80])

  console.log('  Ensaio de uma loja e quatro perfis. Catálogo de 120 SKUs; venda líquida R$ 125,00, recebimento líquido R$ 122,00.')
  console.log('  Caixa R$ 150,00 esperado/R$ 149,00 contado, estoque 10, obrigação da compra R$ 80,00 e uma recontagem registrada.')
  console.log('  Tempos locais em ms ' + JSON.stringify(timingsMs))
  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    importedSkus,
    timingsMs,
    occurrence: { status: incident.status, detail: incident.body.detail, resolvedBy: count.id },
    ids: {
      product: product.id, cash: cash.id, sale: sale.id, purchase: purchase.id, payable: title.id,
      card: card.id, pix: pix.id, returned: returned.id, count: count.id, opening: opening.id,
    },
    balances: { stock: 10, expectedCash: 150, countedCash: 149, payable: 80, soldNet, receivedNet },
  }
}
