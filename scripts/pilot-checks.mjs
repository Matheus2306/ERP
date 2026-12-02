import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export function storeDate(offset = 0) {
  const date = new Date(Date.now() + offset * 86400000)
  return date.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
}

export async function preparePurchase(admin, { createProduct, stockOpening }, label, quantity = 4, unitCost = 25) {
  const supplier = await admin.post('/suppliers', { code: `PIL-${randomUUID().slice(0, 8)}`, name: `Fornecedor ${label}` }, 201)
  const product = await createProduct(admin, label)
  await stockOpening(admin, product.id, 10)
  const path = `/purchases/${randomUUID()}`
  const original = await admin.put(path, { supplierId: supplier.id, reference: `Compra ${label}` }, 201)
  const draft = await admin.put(path + '/draft', {
    items: [{ productId: product.id, quantity, unitCost }], dueDate: storeDate(10),
  })
  return { supplier, product, path, original, draft, confirmation: { expectedUpdatedAt: draft.updatedAt } }
}

export async function externalSale(admin, helpers, label, method = 'card', quantity = 4) {
  const product = await helpers.createProduct(admin, label, { price: 25 })
  await helpers.stockOpening(admin, product.id, 10)
  const draft = await helpers.saveSale(admin, [{ productId: product.id, quantity }])
  const confirmation = {
    paymentMethod: method, reference: `TRX-${randomUUID()}`, expectedUpdatedAt: draft.updatedAt,
    ...(method === 'pix' ? { accountId: 'bank', creditConfirmed: true } : { dueDate: storeDate(7) }),
  }
  const sale = await admin.post(`/sales/${draft.id}/confirm`, confirmation)
  return { product, sale }
}

export const pilotChecks = [
  ['E13', 'receber compra, atualizar estoque e criar uma única obrigação', async (helpers) => {
    const admin = await helpers.adminSession()
    const { product, path, draft, confirmation } = await preparePurchase(admin, helpers, 'RECEBIMENTO', 6, 15)
    assert.equal(draft.status, 'draft')
    assert.equal(draft.total, 90)
    assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 10)
    assert.deepEqual(await admin.get('/finance/payables?purchaseId=' + draft.id), [])
    const [received, replay] = await Promise.all([
      admin.post(path + '/confirm', confirmation), admin.post(path + '/confirm', confirmation),
    ])
    assert.equal(received.status, 'received')
    assert.equal(replay.id, received.id)
    assert.equal(replay.receivedAt, received.receivedAt)
    const stock = await admin.get(`/products/${product.id}/stock`)
    assert.equal(stock.onHand, 16)
    const entries = stock.movements.filter(({ kind, originId }) => kind === 'purchase' && originId === received.id)
    assert.deepEqual(entries.map(({ quantity }) => quantity), [6])
    const titles = await admin.get('/finance/payables?purchaseId=' + received.id)
    assert.equal(titles.length, 1)
    assert.equal(titles[0].amount, 90)
    assert.equal(titles[0].purchaseId, received.id)
    console.log('  Recebimento repetido. Estoque 10 → 16 e uma obrigação de R$ 90,00.')
  }],
  ['E14', 'baixar R$ 40,00 de uma obrigação de R$ 100,00', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: finance } = await helpers.signInAs(admin, 'baixa-fornecedor', 'financeiro')
    const { session: cashier } = await helpers.signInAs(admin, 'baixa-proibida')
    const { product, path, draft, confirmation } = await preparePurchase(admin, helpers, 'TITULO-PARCIAL')
    await admin.post(path + '/confirm', confirmation)
    const [title] = await finance.get('/finance/payables?purchaseId=' + draft.id)
    assert.equal(title.amount, 100)
    const operationId = randomUUID()
    const paymentPath = `/finance/payables/${title.id}/payments/${operationId}`
    const payment = { amount: 40, accountId: 'bank', reference: 'BAIXA-' + operationId, paidOn: storeDate() }
    await cashier.put(paymentPath, payment, 403)
    const [paid, replay] = await Promise.all([
      finance.put(paymentPath, payment), finance.put(paymentPath, payment),
    ])
    assert.equal(paid.paidAmount, 40)
    assert.equal(paid.outstanding, 60)
    assert.deepEqual(replay, paid)
    assert.equal(paid.payments.length, 1)
    assert.equal(paid.payments[0].accountId, 'bank')
    assert.equal(paid.payments[0].amount, 40)
    await finance.put(paymentPath, { ...payment, amount: 41 }, 409)
    await finance.put(`/finance/payables/${title.id}/payments/${randomUUID()}`, { ...payment, amount: 61 }, 409)
    const ledger = (await admin.get('/finance/movements')).filter(({ originId }) => originId === operationId)
    assert.equal(ledger.length, 1)
    assert.equal(ledger[0].amount, -40)
    assert.equal(ledger[0].kind, 'supplier-payment')
    assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 14)
    console.log('  Título R$ 100,00, saída bancária R$ 40,00, saldo a pagar R$ 60,00.')
  }],
  ['E15', 'corrigir compra com pagamento parcial, compensações e crédito liquidado', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: manager } = await helpers.signInAs(admin, 'corrigir-compra', 'gerente')
    const { session: finance } = await helpers.signInAs(admin, 'liquidar-credito', 'financeiro')
    const { product, path, draft, confirmation } = await preparePurchase(admin, helpers, 'CORRECAO-COMPRA')
    const received = await admin.post(path + '/confirm', confirmation)
    const [title] = await finance.get('/finance/payables?purchaseId=' + draft.id)
    const paymentPath = '/finance/payables/' + title.id + '/payments/' + randomUUID()
    const payment = { amount: 40, accountId: 'bank', reference: 'PGT-' + draft.id, paidOn: storeDate() }
    await finance.put(paymentPath, payment)
    const request = { reason: 'Documento fictício lançado com quantidade incorreta' }
    await finance.post(path + '/correct', request, 403)
    const [corrected, replay] = await Promise.all([
      manager.post(path + '/correct', request), manager.post(path + '/correct', request),
    ])
    assert.deepEqual(replay, corrected)
    assert.equal(corrected.status, 'corrected')
    assert.equal(corrected.correctionReason, request.reason)
    assert.equal(corrected.receivedAt, received.receivedAt)
    assert.deepEqual(corrected.items, received.items)
    await manager.post(path + '/correct', { reason: 'Outro motivo' }, 409)
    const stock = await admin.get('/products/' + product.id + '/stock')
    assert.equal(stock.onHand, 10)
    assert.deepEqual(stock.movements.filter(({ originId, kind }) => originId === draft.id && kind === 'purchase-fix')
      .map(({ quantity }) => quantity), [-4])
    const [voided] = await finance.get('/finance/payables?purchaseId=' + draft.id)
    assert.equal(voided.amount, 100)
    assert.equal(voided.paidAmount, 40)
    assert.equal(voided.outstanding, 0)
    assert.equal(voided.voidedAmount, 60)
    assert.equal(voided.payments.length, 1)
    assert.equal((await finance.put(paymentPath, payment)).amount, 100)
    await finance.put('/finance/payables/' + title.id + '/payments/' + randomUUID(), { ...payment, amount: 1 }, 409)
    const [credit] = await finance.get('/finance/supplier-credits?purchaseId=' + draft.id)
    assert.equal(credit.status, 'pending')
    assert.equal(credit.amount, 40)
    const settlementPath = '/finance/supplier-credits/' + credit.id + '/settlement'
    const settlement = { accountId: 'bank', reference: 'CREDITO-' + draft.id, settledOn: storeDate() }
    assert.equal((await finance.put(settlementPath, settlement)).status, 'settled')
    assert.equal((await finance.put(settlementPath, settlement)).settlement.accountName, 'Conta bancária')
    const refunds = (await finance.get('/finance/movements')).filter(({ originId, kind }) =>
      originId === credit.id && kind === 'supplier-refund')
    assert.deepEqual(refunds.map(({ amount }) => amount), [40])

    const restricted = await preparePurchase(admin, helpers, 'CORRECAO-SEM-SALDO')
    await admin.post(restricted.path + '/confirm', restricted.confirmation)
    const sold = await helpers.saveSale(admin, [{ productId: restricted.product.id, quantity: 12 }])
    await admin.post('/sales/' + sold.id + '/confirm', {
      paymentMethod: 'pix', accountId: 'bank', creditConfirmed: true, reference: 'PIX-' + sold.id,
      expectedUpdatedAt: sold.updatedAt,
    })
    await manager.post(restricted.path + '/correct', request, 409)
    assert.equal((await admin.get(restricted.path)).status, 'received')
    assert.equal((await admin.get('/products/' + restricted.product.id + '/stock')).onHand, 2)
    assert.equal((await finance.get('/finance/payables?purchaseId=' + restricted.draft.id))[0].outstanding, 100)
    console.log('  Correção preservou a compra e a baixa. Saldo a pagar R$ 0,00; crédito de R$ 40,00 liquidado uma vez.')
  }],
  ['E16', 'localizar e vincular cliente à venda com histórico preservado', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: cashier } = await helpers.signInAs(admin, 'identificacao')
    const code = `CLIENTE-${randomUUID().slice(0, 8)}`.toUpperCase()
    const customer = await cashier.post('/customers', { code: code.toLowerCase(), name: 'Cliente fictício' }, 201)
    assert.equal(customer.code, code)
    assert.deepEqual((await cashier.get('/customers?q=' + code.toLowerCase())).items.map(({ id }) => id), [customer.id])
    await cashier.put(`/customers/${customer.id}`, { code, name: 'Mudança proibida' }, 403)
    const product = await helpers.createProduct(admin, 'CLIENTE-VENDA')
    await helpers.stockOpening(admin, product.id, 2)
    const cash = await helpers.openCash(cashier)
    const draft = await helpers.saveSale(cashier, [{ productId: product.id, quantity: 1 }])
    assert.equal(draft.customerId, null)
    const link = `/sales/${draft.id}/customer`
    const linked = await cashier.put(link, { customerId: customer.id })
    assert.equal(linked.customerName, customer.name)
    assert.equal((await cashier.put(link, { customerId: customer.id })).updatedAt, linked.updatedAt)
    const sale = await helpers.confirmSale(cashier, linked, cash.id)
    await admin.put(`/customers/${customer.id}`, { code, name: 'Cliente revisado' })
    assert.equal((await cashier.get(`/sales/${sale.id}`)).customerName, customer.name)
    await cashier.put(link, { customerId: null }, 409)
  }],
  ['E17', 'Pix verificado e cartão a receber com referências operacionais', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: cashier, user } = await helpers.signInAs(admin, 'pagamento-externo')
    const product = await helpers.createProduct(admin, 'PAGAMENTO-EXTERNO', { price: 25 })
    await helpers.stockOpening(admin, product.id, 6)
    const basket = [{ productId: product.id, quantity: 1 }]
    const draft = await helpers.saveSale(cashier, basket)
    const pix = { paymentMethod: 'pix', accountId: 'bank', reference: `PIX-${draft.id}`, creditConfirmed: true, expectedUpdatedAt: draft.updatedAt }
    await cashier.post(`/sales/${draft.id}/confirm`, { ...pix, creditConfirmed: false }, 400)
    assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 6)
    const sale = await cashier.post(`/sales/${draft.id}/confirm`, pix)
    assert.equal(sale.paymentMethod, 'pix')
    assert.equal(sale.cashSessionId, null)
    assert.equal((await cashier.post(`/sales/${draft.id}/confirm`, pix)).id, sale.id)
    const duplicate = await helpers.saveSale(cashier, basket)
    await cashier.post(`/sales/${duplicate.id}/confirm`, { ...pix, expectedUpdatedAt: duplicate.updatedAt }, 409)
    const card = await helpers.saveSale(cashier, basket)
    const cardInput = { paymentMethod: 'card', reference: `NSU-${card.id}`, dueDate: storeDate(7), expectedUpdatedAt: card.updatedAt }
    await cashier.post(`/sales/${card.id}/confirm`, { ...cardInput, reference: '4111-1111-1111-1111' }, 400)
    assert.equal((await cashier.post(`/sales/${card.id}/confirm`, cardInput)).paymentMethod, 'card')
    const ledger = await admin.get('/finance/movements')
    const pixCredit = ledger.filter(({ originId, kind }) => originId === sale.id && kind === 'pix-receipt')
    assert.equal(pixCredit.length, 1)
    assert.equal(pixCredit[0].amount, 25)
    assert.equal(pixCredit[0].actorId, user.id)
    assert.ok(!ledger.some(({ originId }) => originId === card.id))
    const receivables = (await admin.get('/finance/receivables')).filter(({ saleId }) => saleId === card.id)
    assert.equal(receivables.length, 1)
    assert.equal(receivables[0].grossAmount, 25)
    assert.equal(receivables[0].dueDate, cardInput.dueDate)
  }],
  ['E18', 'liquidar o cartão com bruto, taxa e líquido separados', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: finance, user } = await helpers.signInAs(admin, 'liquidacao', 'financeiro')
    const { session: cashier } = await helpers.signInAs(admin, 'liquidacao-proibida')
    const { product, sale } = await externalSale(admin, helpers, 'CARTAO-LIQUIDADO')
    const path = `/finance/receivables/${sale.id}/settlement`
    const payment = { fee: 3, accountId: 'bank', reference: `LIQ-${sale.id}`, settledOn: storeDate() }
    await cashier.put(path, payment, 403)
    await finance.put(path, { ...payment, fee: 101 }, 400)
    await finance.put(path, { ...payment, settledOn: storeDate(1) }, 400)
    const [settled, replay] = await Promise.all([finance.put(path, payment), finance.put(path, payment)])
    assert.equal(settled.status, 'settled')
    assert.equal(settled.grossAmount, 100)
    assert.equal(settled.settlement.grossAmount, 100)
    assert.equal(settled.settlement.fee, 3)
    assert.equal(settled.settlement.netAmount, 97)
    assert.equal(settled.settlement.actorId, user.id)
    assert.equal(settled.settlement.settledOn, payment.settledOn)
    assert.deepEqual(replay, settled)
    await finance.put(path, { ...payment, fee: 2 }, 409)
    const ledger = (await admin.get('/finance/movements')).filter(({ originId }) => originId === sale.id)
    assert.equal(ledger.length, 1)
    assert.equal(ledger[0].kind, 'card-settlement')
    assert.equal(ledger[0].amount, 97)
    assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 6)
    console.log('  Cartão vendido R$ 100,00, taxa R$ 3,00 e um crédito líquido de R$ 97,00.')
  }],
  ['E19', 'devolver 1 de 3, manter restituição pendente e preservar caixa fechado', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: cashier } = await helpers.signInAs(admin, 'devolucao-caixa')
    const { session: manager, user } = await helpers.signInAs(admin, 'devolucao', 'gerente')
    const { product, sale } = await externalSale(admin, helpers, 'DEVOLUCAO-EXTERNA', 'card', 3)
    const path = '/sales/' + sale.id + '/returns'
    const returnId = randomUUID()
    const damaged = { reason: 'Embalagem avariada no ensaio', items: [{ productId: product.id, quantity: 1, destination: 'damaged' }] }
    await cashier.put(path + '/' + returnId, damaged, 403)
    const [entry, repeated] = await Promise.all([
      manager.put(path + '/' + returnId, damaged), manager.put(path + '/' + returnId, damaged),
    ])
    assert.deepEqual(repeated, entry)
    assert.equal(entry.amount, 25)
    assert.equal(entry.refundStatus, 'pending')
    assert.equal(entry.items[0].destination, 'damaged')
    assert.equal(entry.actorId, user.id)
    assert.equal((await admin.get('/products/' + product.id + '/stock')).onHand, 7)
    assert.ok(!(await admin.get('/finance/movements')).some(({ originId }) => originId === returnId))
    assert.equal((await admin.get('/finance/receivables/' + sale.id)).grossAmount, 75)
    await manager.post('/sales/' + sale.id + '/cancel', { reason: 'Usar devolução' }, 409)

    const externalPayment = { accountId: 'bank', reference: 'DEV-' + returnId, refundedOn: storeDate() }
    const endpoint = path + '/' + returnId + '/refund'
    const [confirmed, paidAgain] = await Promise.all([
      manager.put(endpoint, externalPayment), manager.put(endpoint, externalPayment),
    ])
    assert.deepEqual(paidAgain, confirmed)
    assert.equal(confirmed.refundStatus, 'confirmed')
    assert.equal(confirmed.refund.actorId, user.id)
    assert.deepEqual((await admin.get('/finance/movements')).filter(({ originId }) => originId === returnId)
      .map(({ kind, amount }) => [kind, amount]), [['customer-refund', -25]])

    const remaining = { reason: 'Repor unidades íntegras', items: [{ productId: product.id, quantity: 2, destination: 'restock' }] }
    const results = await Promise.all(Array.from({ length: 2 }, () => manager.call('PUT', path + '/' + randomUUID(), remaining, [200, 409])))
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409])
    assert.equal((await admin.get('/products/' + product.id + '/stock')).onHand, 9)
    const pending = results.find(({ status }) => status === 200).body
    await manager.put(path + '/' + pending.id + '/refund', externalPayment, 409)

    const cashProduct = await helpers.createProduct(admin, 'DEVOLUCAO-CASH', { price: 10 })
    await helpers.stockOpening(admin, cashProduct.id, 10)
    const cash = await helpers.openCash(manager)
    const draft = await helpers.saveSale(manager, [{ productId: cashProduct.id, quantity: 3 }], 1)
    const cashSale = await helpers.confirmSale(manager, draft, cash.id)
    const returnPath = '/sales/' + cashSale.id + '/returns/'
    const refund = { reason: 'Unidade intacta no ensaio', items: [{ productId: cashProduct.id, quantity: 1, destination: 'restock' }] }
    const first = await manager.put(returnPath + randomUUID(), refund)
    assert.equal(first.amount, 9.67)
    await manager.post('/sales/' + cashSale.id + '/cancel', { reason: 'Já tem devolução' }, 409)
    const closing = await helpers.closeCash(manager, cash.id, 119.33)
    assert.equal(closing.expectedAmount, 119.33)
    const second = await manager.put(returnPath + randomUUID(), refund)
    const third = await manager.put(returnPath + randomUUID(), refund)
    assert.deepEqual([first.amount, second.amount, third.amount], [9.67, 9.66, 9.67])
    assert.equal(Math.round((first.amount + second.amount + third.amount) * 100), 2900)
    const closedCash = await manager.get('/cash/sessions/' + cash.id)
    assert.equal(closedCash.expectedAmount, closing.expectedAmount)
    assert.equal(closedCash.countedAmount, closing.countedAmount)
    assert.deepEqual(closedCash.movements.filter(({ kind, postClose }) => kind === 'refund' && postClose)
      .map(({ returnId }) => returnId).sort(), [second.id, third.id].sort())
    assert.equal((await admin.get('/products/' + cashProduct.id + '/stock')).onHand, 10)
    console.log('  Uma de três unidades gerou R$ 25,00 a restituir. No dinheiro, a soma das três partes fechou em R$ 29,00.')
  }],
  ['E20', 'aprovar divergência com motivo e identificar movimentos posteriores à contagem', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: stock, user: stockUser } = await helpers.signInAs(admin, 'inventario', 'estoque')
    const { session: manager, user: managerUser } = await helpers.signInAs(admin, 'aprovar-estoque', 'gerente')
    const { product, path: purchasePath, confirmation } = await preparePurchase(admin, helpers, 'CONTAGEM-AJUSTE')
    const start = async () => {
      const path = '/stock-counts/' + randomUUID()
      const record = await stock.put(path, { productId: product.id }, 201)
      return { path, record }
    }
    const first = await start()
    assert.equal(first.record.expectedOnHand, 10)
    await admin.post(purchasePath + '/confirm', confirmation)
    await stock.put(first.path + '/count', { quantity: 9, reason: 'Contagem obsoleta' }, 409)
    assert.equal((await stock.put(first.path + '/abandonment')).status, 'abandoned')
    const second = await start()
    assert.equal(second.record.expectedOnHand, 14)
    await stock.put(second.path + '/count', { quantity: 13, reason: '' }, 400)
    assert.equal((await stock.put(second.path + '/count', { quantity: 13, reason: 'Uma unidade a menos' })).status, 'review')
    await stock.put(second.path + '/approval', undefined, 403)
    const cash = await helpers.openCash(manager)
    const draft = await helpers.saveSale(manager, [{ productId: product.id, quantity: 1 }])
    const sold = await helpers.confirmSale(manager, draft, cash.id)
    await manager.post('/sales/' + sold.id + '/cancel', { reason: 'Reverter venda de conferência' })
    assert.equal((await admin.get('/products/' + product.id + '/stock')).onHand, 14)
    await manager.put(second.path + '/approval', undefined, 409)
    assert.equal((await stock.put(second.path + '/abandonment')).status, 'abandoned')
    const third = await start()
    const counted = await stock.put(third.path + '/count', { quantity: 13, reason: 'Perda fictícia identificada' })
    assert.equal(counted.countedById, stockUser.id)
    const [approved, replay] = await Promise.all([
      manager.put(third.path + '/approval'), manager.put(third.path + '/approval'),
    ])
    assert.deepEqual(approved, replay)
    assert.equal(approved.status, 'approved')
    assert.equal(approved.approvedById, managerUser.id)
    assert.equal(approved.variance, -1)
    const ledger = await admin.get('/products/' + product.id + '/stock')
    assert.equal(ledger.onHand, 13)
    const movement = ledger.movements.filter(({ originId }) => originId === approved.id)
    assert.deepEqual(movement.map(({ kind, quantity, actorId, reason }) => [kind, quantity, actorId, reason]),
      [['adjustment', -1, managerUser.id, 'Perda fictícia identificada']])
    const matched = await start()
    assert.equal((await stock.put(matched.path + '/count', { quantity: 13, reason: null })).status, 'matched')
    assert.equal((await admin.get('/products/' + product.id + '/stock')).movements.length, ledger.movements.length)
    console.log('  Ajuste 14 → 13 ligado à contagem, ao motivo e aos dois responsáveis. Venda e estorno invalidaram a contagem mesmo com saldo igual.')
  }],
  ['E21', 'conciliar vendido, recebido, pendências e estoque com seus documentos de origem', async (helpers) => {
    const { adminSession, signInAs, openCash, saveSale, confirmSale, closeCash } = helpers
    const admin = await adminSession()
    const { session: manager } = await signInAs(admin, 'relatorios', 'gerente')
    const { session: cashier } = await signInAs(admin, 'relatorio-proibido')
    const today = storeDate()
    const { product, path, draft, confirmation } = await preparePurchase(admin, helpers, 'INDICADOR-COMPRA')
    await admin.post(path + '/confirm', confirmation)
    const [title] = await admin.get('/finance/payables?purchaseId=' + draft.id)
    await admin.put('/finance/payables/' + title.id + '/payments/' + randomUUID(), {
      amount: 40, accountId: 'bank', reference: 'IND-' + draft.id, paidOn: today,
    })
    const cash = await openCash(manager)
    const cashDraft = await saveSale(manager, [{ productId: product.id, quantity: 2 }])
    const cashSale = await confirmSale(manager, cashDraft, cash.id)
    await closeCash(manager, cash.id, 125)
    await manager.post('/sales/' + cashSale.id + '/cancel', { reason: 'Cancelamento para relatório' })

    const { product: cardProduct, sale: cardSale } = await externalSale(admin, helpers, 'INDICADOR-LIQUIDADO', 'card', 3)
    const cardEntry = await admin.put('/finance/receivables/' + cardSale.id + '/settlement', {
      fee: 3, accountId: 'bank', reference: 'LIQ-' + cardSale.id, settledOn: today,
    })
    const returnedId = randomUUID()
    await manager.put('/sales/' + cardSale.id + '/returns/' + returnedId, {
      reason: 'Devolução para conferência', items: [{ productId: cardProduct.id, quantity: 1, destination: 'restock' }],
    })
    const pending = await externalSale(admin, helpers, 'INDICADOR-EM-ABERTO', 'card', 1)
    const countPath = '/stock-counts/' + randomUUID()
    const count = await manager.put(countPath, { productId: cardProduct.id }, 201)
    await manager.put(countPath + '/count', { quantity: 7, reason: 'Divergência para relatório' })
    await manager.put(countPath + '/approval')
    const base = '/reports/operations'
    await cashier.get(base, 403)
    await manager.get(base + '?from=' + today + '&to=' + storeDate(-1), 400)
    const report = await manager.get(base + '?from=' + today + '&to=' + today)
    assert.equal(report.sales.net, report.sales.gross - report.sales.cancellations - report.sales.returns)
    assert.equal(report.receipts.net, report.receipts.cash + report.receipts.pix + report.receipts.cardNet - report.receipts.refunds)
    const find = (entries, kind, id) => entries.find((entry) => entry.kind === kind && entry.origin.id === id)
    assert.equal(find(report.sales.entries, 'sale', cashSale.id).amount, 25)
    assert.equal(find(report.sales.entries, 'cancellation', cashSale.id).amount, -25)
    assert.equal(find(report.sales.entries, 'return', returnedId).amount, -25)
    assert.equal(find(report.sales.entries, 'return', returnedId).origin.parentId, cardSale.id)
    assert.equal(find(report.receipts.entries, 'cash-reversal', cashSale.id).amount, -25)
    const cardRow = find(report.receipts.entries, 'card-settlement', cardSale.id)
    assert.equal(cardRow.id, cardEntry.settlement.financialMovementId)
    assert.equal(cardRow.amount, 72)
    assert.equal(cardRow.fee, 3)
    assert.ok(!find(report.receipts.entries, 'card-settlement', pending.sale.id))
    assert.ok(!find(report.receipts.entries, 'customer-refund', returnedId))
    assert.equal(find(report.pending.entries, 'card-receivable', pending.sale.id).amount, 25)
    assert.equal(find(report.pending.entries, 'customer-refund', returnedId).amount, 25)
    assert.equal(find(report.pending.entries, 'payable', title.id).amount, 60)
    assert.equal(find(report.supplier.entries, 'supplier-payment', title.id).amount, -40)
    assert.equal(find(report.stock.movements, 'purchase', draft.id).quantity, 4)
    assert.equal(find(report.stock.movements, 'return', returnedId).quantity, 1)
    assert.equal(find(report.stock.movements, 'adjustment', count.id).quantity, -1)
    assert.equal(report.stock.items.find(({ id }) => id === cardProduct.id).onHand, 7)
    assert.equal(report.cashSessions.find(({ id }) => id === cash.id).expectedAmount, 125)
    const previousDay = storeDate(-1)
    const previous = await manager.get(base + '?from=' + previousDay + '&to=' + previousDay)
    assert.ok(!find(previous.sales.entries, 'sale', cardSale.id))
    assert.ok(!find(previous.pending.entries, 'payable', title.id))
    assert.equal(previous.stock.items.find(({ id }) => id === cardProduct.id).onHand, 7)
    const daylightSavingStart = await manager.get(base + '?from=2018-11-04&to=2018-11-04')
    assert.equal(daylightSavingStart.from, '2018-11-04')
    assert.equal(daylightSavingStart.sales.net, 0)
    console.log('  Cartão no relatório R$ 75,00 vendido e R$ 72,00 recebido. Título R$ 60,00, restituição pendente e ajuste levam às origens.')
  }],
  ['E22', 'mostrar a prévia do CSV e confirmar catálogo sem duplicação', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: cashier } = await helpers.signInAs(admin, 'importacao-proibida')
    const sku = 'CSV-' + randomUUID().slice(0, 8).toUpperCase()
    const header = 'sku;nome;categoria;unidade;preco;codigo_barras'
    const row = `${sku};"Aveia; pacote";Alimentos;UN;12,50;`
    const invalid = `${header}\n${row}\nERVA-INVALIDA;Preço inválido;Alimentos;UN;xx;`
    const valid = `${header}\n${row}`
    const path = '/catalog-imports/' + randomUUID()
    await cashier.post('/catalog-imports/preview', { csv: valid }, 403)
    const preview = await admin.post('/catalog-imports/preview', { csv: invalid })
    assert.equal(preview.validCount, 1)
    assert.equal(preview.errorCount, 1)
    assert.equal(preview.canConfirm, false)
    await admin.put(path, { csv: invalid }, 400)
    assert.equal((await admin.get('/products/search?q=' + sku)).total, 0)
    const result = await admin.put(path, { csv: valid })
    assert.equal(result.createdCount, 1)
    assert.deepEqual(await admin.put(path, { csv: valid }), result)
    await admin.put(path, { csv: valid.replace('12,50', '14,00') }, 409)
    assert.equal((await admin.put('/catalog-imports/' + randomUUID(), { csv: valid })).existingCount, 1)
    const products = await admin.get('/products/search?q=' + sku)
    assert.equal(products.total, 1)
    assert.equal(products.items[0].name, 'Aveia; pacote')
    assert.equal(products.items[0].price, 12.5)
  }],
  ['E23', 'conciliar estoque e títulos de abertura, sem reaplicar históricos', async (helpers) => {
    const admin = await helpers.adminSession()
    const { session: manager } = await helpers.signInAs(admin, 'carga-inicial', 'gerente')
    const { session: cashier } = await helpers.signInAs(admin, 'carga-indevida')
    const product = await helpers.createProduct(admin, 'ABERTURA-EXISTENTE')
    const other = await helpers.createProduct(admin, 'ABERTURA-NOVA')
    await helpers.stockOpening(admin, product.id, 10)
    const draft = await helpers.saveSale(admin, [{ productId: product.id, quantity: 2 }])
    const historicalSale = 'PIX-' + draft.id
    await admin.post('/sales/' + draft.id + '/confirm', {
      paymentMethod: 'pix', accountId: 'bank', creditConfirmed: true, reference: historicalSale, expectedUpdatedAt: draft.updatedAt,
    })
    const purchase = await preparePurchase(admin, helpers, 'COMPRA-HISTORICA')
    await admin.post(purchase.path + '/confirm', purchase.confirmation)
    const code = 'INI-' + randomUUID().slice(0, 8).toUpperCase()
    const supplier = await admin.post('/suppliers', { code, name: 'Fornecedor de abertura' }, 201)
    const customer = await admin.post('/customers', { code, name: 'Cliente de abertura' }, 201)
    const opening = {
      origin: 'Base anterior ' + code, cutoffDate: storeDate(-1), rows: [
        { kind: 'stock', code: product.sku, quantity: 10 },
        { kind: 'stock', code: other.sku, quantity: 4 },
        { kind: 'payable', code: supplier.code, reference: 'DUP-' + code, dueDate: storeDate(7), amount: 100 },
        { kind: 'receivable', code: customer.code, reference: 'REC-' + code, dueDate: storeDate(7), amount: 80.5 },
      ],
    }
    const path = '/opening-loads/' + randomUUID()
    await cashier.put(path, opening, 403)
    const invalid = { ...opening, rows: opening.rows.map((row, index) => index === 0 ? { ...row, quantity: 8 } : row) }
    await manager.put(path, invalid, 409)
    assert.equal((await admin.get('/products/' + other.id + '/stock')).onHand, 0)
    await manager.put(path, { ...opening, rows: [{
      kind: 'payable', code: purchase.supplier.code, reference: purchase.draft.reference, dueDate: storeDate(7), amount: 100,
    }] }, 409)
    await manager.put(path, { ...opening, rows: [{ ...opening.rows[3], reference: historicalSale.toLowerCase() }] }, 409)
    const [first, second] = await Promise.all([
      manager.call('PUT', path, opening, [200, 201]), manager.call('PUT', path, opening, [200, 201]),
    ])
    assert.deepEqual([first.status, second.status].sort(), [200, 201])
    assert.deepEqual(first.body, second.body)
    const result = first.body
    const replay = await manager.put('/opening-loads/' + randomUUID(), {
      ...opening, origin: opening.origin.toUpperCase(), rows: opening.rows.toReversed(),
    })
    assert.equal(replay.id, result.id)
    assert.equal(result.cutoffDate, opening.cutoffDate)
    assert.deepEqual([result.stockUnits, result.payableTotal, result.receivableTotal], [14, 100, 80.5])
    const existing = result.rows.find(({ code: itemCode }) => itemCode === product.sku)
    assert.equal(existing.status, 'reused')
    const stock = await admin.get('/products/' + product.id + '/stock')
    assert.equal(stock.onHand, 8)
    assert.equal(stock.movements.filter(({ kind }) => kind === 'opening').length, 1)
    assert.equal((await admin.get('/products/' + other.id + '/stock')).onHand, 4)
    const payable = result.rows.find(({ kind }) => kind === 'payable')
    const title = await admin.get('/finance/payables/' + payable.recordId)
    assert.equal(title.purchaseId, null)
    assert.equal(title.outstanding, 100)
    const payment = { amount: 40, accountId: 'bank', reference: 'BAIXA-INI-' + code, paidOn: storeDate() }
    await admin.put('/finance/payables/' + payable.recordId + '/payments/' + randomUUID(),
      { ...payment, paidOn: storeDate(-2) }, 400)
    assert.equal((await admin.put('/finance/payables/' + payable.recordId + '/payments/' + randomUUID(), payment)).outstanding, 60)
    const newSale = await helpers.saveSale(admin, [{ productId: product.id, quantity: 1 }])
    await admin.post('/sales/' + newSale.id + '/confirm', {
      paymentMethod: 'pix', accountId: 'bank', creditConfirmed: true, reference: opening.rows[3].reference.toLowerCase(),
      expectedUpdatedAt: newSale.updatedAt,
    }, 409)
    const newPurchase = '/purchases/' + randomUUID()
    await admin.put(newPurchase, { supplierId: supplier.id, reference: opening.rows[2].reference.toLowerCase() }, 201)
    const newDraft = await admin.put(newPurchase + '/draft', {
      items: [{ productId: product.id, quantity: 1, unitCost: 25 }], dueDate: storeDate(7),
    })
    await admin.post(newPurchase + '/confirm', { expectedUpdatedAt: newDraft.updatedAt }, 409)
    assert.equal((await admin.get('/products/' + product.id + '/stock')).onHand, 8)
    console.log('  Abertura original de 10 conciliada com saldo atual de 8 e títulos iniciais separados do movimento diário.')
  }],
]
