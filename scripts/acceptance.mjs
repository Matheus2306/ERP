import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { postgresForTest } from './postgres-test.mjs'
import { pilotChecks } from './pilot-checks.mjs'
import { runPilotRehearsal } from './pilot-rehearsal.mjs'

const baseUrl = (process.env.ERP_URL ?? 'http://127.0.0.1:8080').replace(/\/$/, '')
const cardsArg = process.argv.find((arg) => arg.startsWith('--cards='))
const chosenCards = cardsArg ? new Set(cardsArg.slice('--cards='.length).split(',')) : null
const persistedMode = process.argv.includes('--persisted')
const statePath = process.env.ERP_STATE_PATH ?? fileURLToPath(new URL('../.local/acceptance-state.json', import.meta.url))
const adminCredentials = {
  email: process.env.ERP_DEMO_ADMIN_EMAIL ?? 'admin@erp.local',
  password: process.env.ERP_DEMO_ADMIN_PASSWORD ?? 'VarejoDemo2026!',
}
const fakeUserPassword = 'AcessoTeste2026!'
const suffix = randomUUID().slice(0, 8)
let passed = 0
const evidence = {}

class Session {
  cookie = ''

  async call(method, path, body, expected = 200) {
    const headers = {}
    if (this.cookie) headers.Cookie = this.cookie
    if (method !== 'GET') headers['X-ERP-Request'] = '1'
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(baseUrl + '/api' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
    })
    const cookies = response.headers.getSetCookie().filter((entry) => entry.startsWith('erp.session='))
    const cookie = cookies.at(-1)
    if (cookie) {
      const value = cookie.split(';', 1)[0]
      this.cookie = value === 'erp.session=' ? '' : value
    }
    const content = await response.text()
    assert.ok([expected].flat().includes(response.status), `${method} ${path} → ${response.status} ${content}`)
    return { status: response.status, body: content ? JSON.parse(content) : undefined, cookie }
  }

  async get(path, expected = 200) {
    return (await this.call('GET', path, undefined, expected)).body
  }

  async post(path, body, expected = 200) {
    return (await this.call('POST', path, body, expected)).body
  }

  async put(path, body, expected = 200) {
    return (await this.call('PUT', path, body, expected)).body
  }

  async signIn(credentials) {
    this.cookie = ''
    return this.post('/auth/login', credentials)
  }
}

async function adminSession() {
  const session = new Session()
  const login = await session.call('POST', '/auth/login', adminCredentials)
  assert.equal(login.body.role, 'admin')
  assert.match(login.cookie ?? '', /httponly/i)
  assert.match(login.cookie ?? '', /samesite=strict/i)
  return session
}

async function createUser(admin, label, role) {
  const credentials = { email: `${label}.${suffix}@teste.local`, password: fakeUserPassword }
  const user = await admin.post('/admin/users', { name: `Pessoa ${label} ${suffix}`, role, ...credentials }, 201)
  assert.equal(user.role, role)
  assert.equal(user.active, true)
  return { user, credentials }
}

async function signInAs(admin, label, role = 'caixa') {
  const account = await createUser(admin, label, role)
  const session = new Session()
  await session.signIn(account.credentials)
  return { ...account, session }
}

function productInput(sku, overrides = {}) {
  return { sku, name: `Produto fictício ${sku}`, category: 'Mercearia', unit: 'UN', price: 12.5, barcode: null, ...overrides }
}

async function createProduct(admin, label, overrides) {
  return admin.post('/products', productInput(`${label}-${suffix}`, overrides), 201)
}

async function openCash(session, openingAmount = 100, reason = 'Fundo de troco de teste') {
  return session.post('/cash/sessions', { openingAmount, reason, operationId: randomUUID() }, 201)
}

async function addCashMovement(session, cashId, kind, amount, reason, operationId = randomUUID()) {
  return session.post(`/cash/sessions/${cashId}/movements`, { kind, amount, reason, operationId }, 201)
}

async function stockOpening(session, productId, quantity, operationId = randomUUID(), expected = 200) {
  return session.put(`/products/${productId}/stock/opening`, { quantity, operationId }, expected)
}

async function searchProducts(session, query, page = 1, pageSize = 20) {
  return session.get('/products/search?' + new URLSearchParams({ q: query, page, pageSize }))
}

async function saveSale(session, items, discount = 0, id = randomUUID(), expected = [200, 201]) {
  return session.put(`/sales/${id}`, { items, discount }, expected)
}

function confirmationRequest(sale, cashSessionId) {
  return { cashSessionId, expectedUpdatedAt: sale.updatedAt }
}

async function confirmSale(session, sale, cashSessionId, expected = 200) {
  return session.post(`/sales/${sale.id}/confirm`, confirmationRequest(sale, cashSessionId), expected)
}

async function closeCash(session, cashId, countedAmount, expected = 200) {
  return session.post(`/cash/sessions/${cashId}/close`, { countedAmount }, expected)
}

async function cancelSale(session, saleId, reason, expected = 200) {
  return session.post(`/sales/${saleId}/cancel`, { reason }, expected)
}

async function verify(id, description, check) {
  if (persistedMode || (chosenCards && !chosenCards.has(id))) return
  await check()
  passed += 1
  console.log(`PASS ${id} ${description}`)
}

await verify('E02', 'interface, API e conexão com PostgreSQL', async () => {
  const page = await fetch(baseUrl)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /<html lang="pt-BR">/)
  const asset = html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1]
  assert.ok(asset, 'bundle produzido pelo build do frontend')
  const bundle = await fetch(baseUrl + asset)
  assert.equal(bundle.status, 200)
  assert.match(bundle.headers.get('content-type') ?? '', /javascript/)
  await bundle.body.cancel()
  const health = await fetch(baseUrl + '/api/health')
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { status: 'ok' })
})

await verify('E03', 'administrar loja e usuários, rejeitar acesso indevido e revogar sessão', async () => {
  const admin = await adminSession()
  const store = await admin.get('/admin/store')
  const fixtureName = `Loja Teste ${suffix}`
  try {
    assert.equal((await admin.put('/admin/store', { name: fixtureName })).name, fixtureName)
    const me = await admin.get('/auth/me')
    assert.equal(me.storeName, fixtureName)
    assert.equal(me.storeId, 1)
  } finally {
    await admin.put('/admin/store', { name: store.name })
  }

  const profileName = `Operação ${suffix}`
  const profile = await admin.post('/admin/profiles', { name: profileName, role: 'caixa' }, 201)
  assert.ok((await admin.get('/admin/profiles')).some((entry) => entry.id === profile.id && entry.name === profileName))
  await admin.post('/admin/profiles', { name: profileName.toUpperCase(), role: 'gerente' }, 409)
  const credentials = { email: `acesso.${suffix}@teste.local`, password: fakeUserPassword }
  const user = await admin.post('/admin/users', { name: 'Operadora de teste', profileId: profile.id, ...credentials }, 201)
  assert.equal(user.profileId, profile.id)
  const accounts = await admin.get('/admin/users')
  assert.ok(accounts.some((account) => account.id === user.id && account.role === 'caixa'))
  assert.ok(accounts.every((account) => !('password' in account) && !('passwordHash' in account)))
  await admin.post('/admin/users', { name: 'Outro usuário', role: 'caixa', ...credentials }, 409)
  await admin.post('/admin/users', { name: 'Perfil inválido', email: `invalido.${suffix}@teste.local`, password: fakeUserPassword, role: 'qualquer' }, 400)

  const guest = new Session()
  await guest.get('/auth/me', 401)
  await guest.post('/auth/login', { ...credentials, password: 'senha errada' }, 401)
  const missingHeader = await fetch(baseUrl + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
  })
  assert.equal(missingHeader.status, 400)
  assert.equal((await guest.post('/auth/login', credentials)).id, user.id)
  await guest.put('/admin/store', { name: 'Alteração recusada' }, 403)
  await guest.get('/admin/users', 403)
  await guest.post('/admin/profiles', { name: 'Perfil proibido', role: 'admin' }, 403)

  await admin.put(`/admin/users/${user.id}/access`, { role: 'caixa', active: true })
  await guest.get('/auth/me', 401)
  assert.equal((await guest.post('/auth/login', credentials)).role, 'caixa')

  await admin.put(`/admin/users/${user.id}/access`, { role: 'estoque', active: true })
  await guest.get('/auth/me', 401)
  assert.equal((await guest.post('/auth/login', credentials)).role, 'estoque')
  assert.equal((await admin.put(`/admin/users/${user.id}/access`, { role: 'estoque', active: false })).active, false)
  await guest.get('/auth/me', 401)
  await guest.post('/auth/login', credentials, 401)
  await admin.post('/auth/logout', undefined, 204)
  await admin.get('/auth/me', 401)
})

await verify('E04', 'manter produto, recusar SKU duplicado e preservar o registro inativo', async () => {
  const admin = await adminSession()
  const created = await createProduct(admin, 'CAT')
  const productPath = `/products/${created.id}`
  assert.equal(created.unit, 'UN')
  assert.equal(created.price, 12.5)
  assert.equal(created.onHand, 0)
  assert.equal(created.active, true)
  await admin.post('/products', productInput(` ${created.sku.toLowerCase()} `), 409)
  await admin.post('/products', productInput(`FRACAO-${suffix}`, { price: 0.001 }), 400)

  const edited = await admin.put(productPath, productInput(created.sku, { name: 'Produto de teste revisado', price: 14.75 }))
  assert.equal(edited.id, created.id)
  assert.equal(edited.price, 14.75)
  assert.equal(edited.name, 'Produto de teste revisado')
  const inactive = await admin.post(productPath + '/inactivate')
  assert.equal(inactive.active, false)
  assert.equal(inactive.id, created.id)
  assert.equal((await admin.get(productPath)).name, edited.name)
  assert.equal((await admin.post(productPath + '/inactivate')).active, false)
  const page = await admin.get('/products?page=1&pageSize=2')
  assert.equal(page.pageSize, 2)
  assert.ok(page.items.length <= 2 && page.total >= 1)

  const cashier = (await signInAs(admin, 'catalogo')).session
  await cashier.post('/products', productInput(`PROIBIDO-${suffix}`), 403)
})

await verify('E07', 'abrir caixa e vincular suprimento e sangria ao operador e à sessão', async () => {
  const admin = await adminSession()
  const { session, user } = await signInAs(admin, 'abertura-caixa')
  const opening = { openingAmount: 125.5, reason: 'Troco do turno de teste', operationId: randomUUID() }
  await session.get('/cash/sessions/current', 204)
  await session.post('/cash/sessions', { ...opening, openingAmount: -1 }, 400)
  await session.post('/cash/sessions', { ...opening, reason: '   ' }, 400)
  const attempts = await Promise.all([
    session.call('POST', '/cash/sessions', opening, [201, 409]),
    session.call('POST', '/cash/sessions', { ...opening, operationId: randomUUID() }, [201, 409]),
  ])
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409])
  const opened = attempts.find(({ status }) => status === 201).body
  assert.equal(opened.openedById, user.id)
  assert.equal(opened.openedByName, user.name)
  assert.equal(opened.openingAmount, opening.openingAmount)
  assert.equal(opened.openingReason, opening.reason)
  assert.ok(Date.parse(opened.openedAt))
  assert.equal(opened.closedAt, null)
  assert.equal((await session.get('/cash/sessions/current')).id, opened.id)
  assert.equal((await session.post('/cash/sessions', { ...opening, operationId: opened.id })).id, opened.id)
  await session.post('/cash/sessions', { ...opening, operationId: opened.id, openingAmount: 10 }, 409)

  const supplyId = randomUUID()
  const supply = await addCashMovement(session, opened.id, 'supply', 30.25, 'Reforço de troco', supplyId)
  const withdrawal = await addCashMovement(session, opened.id, 'withdrawal', 10, 'Recolhimento')
  assert.notEqual(supply.id, withdrawal.id)
  for (const [movement, kind, amount, reason] of [
    [supply, 'supply', 30.25, 'Reforço de troco'],
    [withdrawal, 'withdrawal', 10, 'Recolhimento'],
  ]) {
    assert.equal(movement.kind, kind)
    assert.equal(movement.amount, amount)
    assert.equal(movement.reason, reason)
    assert.equal(movement.actorId, user.id)
    assert.equal(movement.actorName, user.name)
    assert.ok(Date.parse(movement.createdAt))
  }
  const movementsPath = `/cash/sessions/${opened.id}/movements`
  const supplyRequest = { kind: 'supply', amount: 30.25, reason: 'Reforço de troco', operationId: supplyId }
  assert.equal((await session.post(movementsPath, supplyRequest)).id, supply.id)
  await session.post(movementsPath, { ...supplyRequest, amount: 31 }, 409)
  const observed = await admin.get(`/cash/sessions/${opened.id}`)
  assert.deepEqual(new Set(observed.movements.map(({ id }) => id)), new Set([supply.id, withdrawal.id]))
  const another = (await signInAs(admin, 'outro-caixa')).session
  await another.post(movementsPath, { kind: 'supply', amount: 1, reason: 'Indevido', operationId: randomUUID() }, [403, 404])
  await session.post(movementsPath, { kind: 'receipt', amount: 1, reason: 'Indevido', operationId: randomUUID() }, 400)
})

await verify('E05', 'buscar nome, SKU e código de barras com paginação e filtro de ativos', async () => {
  const admin = await adminSession()
  const cashier = (await signInAs(admin, 'busca-produto')).session
  const fixtureName = `Infusão ${suffix}`
  const first = await createProduct(admin, 'BUSCA-A', { name: fixtureName + ' menta', barcode: `00${suffix}` })
  const second = await createProduct(admin, 'BUSCA-B', { name: fixtureName + ' frutas' })
  const third = await createProduct(admin, 'BUSCA-C', { name: fixtureName + ' natural' })
  const inactive = await createProduct(admin, 'BUSCA-D', { name: fixtureName + ' especial' })
  await admin.post(`/products/${inactive.id}/inactivate`)

  const page1 = await searchProducts(cashier, fixtureName.toUpperCase(), 1, 2)
  const page2 = await searchProducts(cashier, fixtureName, 2, 2)
  const page3 = await searchProducts(cashier, fixtureName, 3, 2)
  assert.equal(page1.total, 3)
  assert.equal(page1.items.length, 2)
  assert.equal(page2.page, 2)
  assert.equal(page2.total, 3)
  assert.equal(page2.items.length, 1)
  assert.equal(page3.items.length, 0)
  assert.deepEqual(new Set([...page1.items, ...page2.items].map(({ id }) => id)), new Set([first.id, second.id, third.id]))
  assert.equal((await searchProducts(cashier, second.sku.toLowerCase())).items[0].id, second.id)
  assert.equal((await searchProducts(cashier, first.barcode)).items[0].id, first.id)
  assert.equal((await searchProducts(cashier, inactive.sku)).total, 0)
  assert.equal((await searchProducts(cashier, '%' + suffix)).total, 0)
  assert.equal((await searchProducts(cashier, '_' + suffix)).total, 0)
  await cashier.get('/products/search?q=produto&pageSize=101', 400)
})

await verify('E06', 'abrir estoque em 10 e preservar um único movimento rastreável', async () => {
  const admin = await adminSession()
  const { session, user } = await signInAs(admin, 'estoquista', 'estoque')
  const product = await createProduct(admin, 'ESTOQUE')
  const operationId = randomUUID()
  const requested = await Promise.all([
    stockOpening(session, product.id, 10, operationId),
    stockOpening(session, product.id, 10, operationId),
  ])
  assert.deepEqual(requested[0], requested[1])
  assert.equal(requested[0].originId, operationId)
  assert.equal(requested[0].kind, 'opening')
  assert.equal(requested[0].quantity, 10)
  assert.equal(requested[0].balanceAfter, 10)
  assert.equal(requested[0].actorId, user.id)
  assert.equal(requested[0].actorName, user.name)
  assert.ok(Date.parse(requested[0].createdAt))
  await stockOpening(session, product.id, 9, operationId, 409)
  await stockOpening(session, product.id, 10, randomUUID(), 409)
  const journal = await session.get(`/products/${product.id}/stock`)
  assert.equal(journal.onHand, 10)
  assert.equal(journal.movements.length, 1)
  assert.equal(journal.movements[0].id, requested[0].id)

  const other = await createProduct(admin, 'ESTOQUE-OUTRO')
  await stockOpening(session, other.id, 0, randomUUID(), 400)
  await stockOpening(session, other.id, 1, operationId, 409)
  await admin.post(`/products/${other.id}/inactivate`)
  await stockOpening(session, other.id, 1, randomUUID(), 409)
  const cashier = (await signInAs(admin, 'estoque-proibido')).session
  await stockOpening(cashier, product.id, 10, operationId, 403)
})

await verify('E08', 'montar rascunho, recalcular o total e autorizar desconto sem mexer no estoque', async () => {
  const admin = await adminSession()
  const cashier = (await signInAs(admin, 'rascunho')).session
  const manager = (await signInAs(admin, 'gerente', 'gerente')).session
  const first = await createProduct(admin, 'RASCUNHO-A', { price: 12.5 })
  const second = await createProduct(admin, 'RASCUNHO-B', { price: 2.1 })
  const inactive = await createProduct(admin, 'RASCUNHO-INATIVO')
  await stockOpening(admin, first.id, 10)
  await admin.post(`/products/${inactive.id}/inactivate`)
  const initial = await saveSale(cashier, [{ productId: first.id, quantity: 1 }])
  assert.equal(initial.status, 'draft')
  assert.equal(initial.total, 12.5)
  assert.equal(initial.items[0].productId, first.id)
  const cart = [{ productId: first.id, quantity: 2 }, { productId: second.id, quantity: 3 }]
  const edited = await cashier.put(`/sales/${initial.id}`, { items: cart, discount: 0, total: 0.01 })
  assert.equal(edited.id, initial.id)
  assert.equal(edited.total, 31.3)
  assert.equal(edited.subtotal, 31.3)
  assert.equal(edited.items.length, 2)
  assert.equal((await cashier.get(`/sales/${initial.id}`)).total, 31.3)
  assert.ok((await cashier.get('/sales')).some(({ id }) => id === initial.id))

  await saveSale(cashier, cart, 1, initial.id, 403)
  await saveSale(cashier, [{ productId: inactive.id, quantity: 1 }], 0, randomUUID(), 409)
  await saveSale(cashier, [{ productId: first.id, quantity: 0 }], 0, randomUUID(), 400)
  await saveSale(cashier, [{ productId: first.id, quantity: 1 }, { productId: first.id, quantity: 2 }], 0, randomUUID(), 400)
  await saveSale(manager, cart, 32, randomUUID(), 400)
  const discounted = await saveSale(manager, cart, 1.2)
  assert.equal(discounted.discount, 1.2)
  assert.equal(discounted.total, 30.1)
  const balance = await admin.get(`/products/${first.id}/stock`)
  assert.equal(balance.onHand, 10)
  assert.deepEqual(balance.movements.map(({ kind }) => kind), ['opening'])
})

await verify('E09', 'uma venda baixa 2 de 10, replay é único e só uma sessão leva a última unidade', async () => {
  const database = process.env.ERP_TEST_PROJECT ? postgresForTest(process.env.ERP_TEST_PROJECT, baseUrl) : null
  const admin = await adminSession()
  const first = (await signInAs(admin, 'vendedor-a')).session
  const second = (await signInAs(admin, 'vendedor-b')).session
  const cashA = await openCash(first)
  const cashB = await openCash(second)

  const product = await createProduct(admin, 'VENDA-10')
  await stockOpening(admin, product.id, 10)
  const stale = await saveSale(first, [{ productId: product.id, quantity: 1 }])
  const draft = await saveSale(first, [{ productId: product.id, quantity: 2 }], 0, stale.id)
  await confirmSale(first, stale, cashA.id, 409)
  await confirmSale(second, draft, cashB.id, [403, 404])
  await confirmSale(first, draft, cashB.id, [403, 404, 409])
  const [confirmed, replay] = await Promise.all([
    confirmSale(first, draft, cashA.id),
    confirmSale(first, draft, cashA.id),
  ])
  await confirmSale(first, stale, cashA.id, 409)
  assert.equal(confirmed.status, 'confirmed')
  assert.equal(confirmed.total, 25)
  assert.equal(confirmed.cashSessionId, cashA.id)
  assert.equal(replay.id, confirmed.id)
  assert.equal(replay.confirmedAt, confirmed.confirmedAt)
  const stock = await admin.get(`/products/${product.id}/stock`)
  assert.equal(stock.onHand, 8)
  const saleMovements = stock.movements.filter(({ kind, originId }) => kind === 'sale' && originId === draft.id)
  assert.equal(saleMovements.length, 1)
  assert.equal(saleMovements[0].quantity, -2)
  const till = await first.get(`/cash/sessions/${cashA.id}`)
  const receipts = till.movements.filter(({ kind, saleId }) => kind === 'receipt' && saleId === draft.id)
  assert.equal(receipts.length, 1)
  assert.equal(receipts[0].amount, 25)
  if (database) {
    assert.equal(database.sql(`SELECT COUNT(*) FROM sale_events WHERE "SaleId" = '${draft.id}' AND "Kind" = 'confirmation';`), '1')
  }
  console.log('  Estoque 10 − 2 = 8. Duas confirmações da mesma venda geraram uma baixa e um recebimento de R$ 25,00.')

  const none = await createProduct(admin, 'SEM-SALDO')
  const cannotConfirm = await saveSale(first, [{ productId: product.id, quantity: 1 }, { productId: none.id, quantity: 1 }])
  await confirmSale(first, cannotConfirm, cashA.id, 409)
  assert.equal((await first.get(`/sales/${cannotConfirm.id}`)).status, 'draft')
  assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 8)
  assert.equal((await first.get(`/cash/sessions/${cashA.id}`)).movements.length, 1)

  if (database) {
    const doomed = await saveSale(first, [{ productId: product.id, quantity: 1 }])
    const routine = `erp_test_${suffix}`
    assert.match(doomed.id, /^[0-9a-f-]{36}$/i)
    try {
      database.sql(`
        CREATE FUNCTION ${routine}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Falha proposital no commit do teste'; END; $$;
        CREATE CONSTRAINT TRIGGER ${routine} AFTER INSERT ON sale_events
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
          WHEN (NEW."SaleId" = '${doomed.id}' AND NEW."Kind" = 'confirmation') EXECUTE FUNCTION ${routine}();
      `)
      await confirmSale(first, doomed, cashA.id, 500)
      assert.equal((await first.get(`/sales/${doomed.id}`)).status, 'draft')
      const intactStock = await admin.get(`/products/${product.id}/stock`)
      assert.equal(intactStock.onHand, 8)
      assert.ok(intactStock.movements.every(({ originId }) => originId !== doomed.id))
      const intactCash = await first.get(`/cash/sessions/${cashA.id}`)
      assert.ok(intactCash.movements.every(({ saleId }) => saleId !== doomed.id))
      assert.equal(database.sql(`SELECT COUNT(*) FROM sale_events WHERE "SaleId" = '${doomed.id}';`), '0')
      console.log('  Falha forçada no commit PostgreSQL. Venda continuou em rascunho, sem efeitos de estoque, caixa ou auditoria.')
    } finally {
      database.sql(`DROP TRIGGER IF EXISTS ${routine} ON sale_events; DROP FUNCTION IF EXISTS ${routine}();`)
    }
  }

  const demoted = await signInAs(admin, 'desconto-revogado', 'gerente')
  const demotedDraft = await saveSale(demoted.session, [{ productId: product.id, quantity: 1 }], 1)
  const demotedCash = await openCash(demoted.session)
  await admin.put(`/admin/users/${demoted.user.id}/access`, { role: 'caixa', active: true })
  await demoted.session.signIn(demoted.credentials)
  await confirmSale(demoted.session, demotedDraft, demotedCash.id, 403)
  assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 8)

  const hidden = await createProduct(admin, 'INATIVADO-NO-RASCUNHO')
  await stockOpening(admin, hidden.id, 1)
  const hiddenDraft = await saveSale(first, [{ productId: hidden.id, quantity: 1 }])
  await admin.post(`/products/${hidden.id}/inactivate`)
  await confirmSale(first, hiddenDraft, cashA.id, 409)
  assert.equal((await admin.get(`/products/${hidden.id}/stock`)).onHand, 1)

  const last = await createProduct(admin, 'ULTIMA')
  await stockOpening(admin, last.id, 1)
  const drafts = await Promise.all([
    saveSale(first, [{ productId: last.id, quantity: 1 }]),
    saveSale(second, [{ productId: last.id, quantity: 1 }]),
  ])
  const release = database ? await database.holdProduct(last.id) : null
  const requests = Promise.all([
    first.call('POST', `/sales/${drafts[0].id}/confirm`, confirmationRequest(drafts[0], cashA.id), [200, 409]),
    second.call('POST', `/sales/${drafts[1].id}/confirm`, confirmationRequest(drafts[1], cashB.id), [200, 409]),
  ])
  if (release) {
    try {
      await database.waitForProductLocks()
      console.log('  PostgreSQL registrou os dois pedidos aguardando bloqueio do mesmo produto.')
    } finally {
      await release()
    }
  }
  const outcomes = await requests
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 409])
  const winner = outcomes.findIndex(({ status }) => status === 200)
  const loser = 1 - winner
  const operators = [first, second]
  const sessions = [cashA.id, cashB.id]
  assert.equal((await operators[loser].get(`/sales/${drafts[loser].id}`)).status, 'draft')
  const lastStock = await admin.get(`/products/${last.id}/stock`)
  assert.equal(lastStock.onHand, 0)
  const lastMovements = lastStock.movements.filter(({ kind }) => kind === 'sale')
  assert.equal(lastMovements.length, 1)
  assert.equal(lastMovements[0].originId, drafts[winner].id)
  const allMovements = (await Promise.all(operators.map((operator, index) =>
    operator.get(`/cash/sessions/${sessions[index]}`)))).flatMap(({ movements }) => movements)
  const competingReceipts = allMovements.filter(({ kind, saleId }) =>
    kind === 'receipt' && drafts.some(({ id }) => id === saleId))
  assert.deepEqual(competingReceipts.map(({ saleId }) => saleId), [drafts[winner].id])
  console.log('  Disputa em duas sessões. HTTP 200 e 409, saldo 0 e um recebimento para a venda vencedora.')

  await admin.put(`/products/${product.id}`, productInput(product.sku, { name: 'Descrição nova', price: 40 }))
  await admin.post(`/products/${product.id}/inactivate`)
  const historic = await first.get(`/sales/${draft.id}`)
  assert.equal(historic.items[0].productName, product.name)
  assert.equal(historic.items[0].unitPrice, 12.5)
  assert.equal(historic.items[0].productId, product.id)
  assert.equal(historic.total, 25)
  evidence.sale = { productId: product.id, saleId: draft.id, cashId: cashA.id, expectedStock: 8 }
  evidence.race = { productId: last.id, winner: drafts[winner].id, loser: drafts[loser].id }
})

await verify('E10', 'fechar caixa com valores conciliados e recusar novas operações comuns', async () => {
  const admin = await adminSession()
  const { session, user } = await signInAs(admin, 'fechamento')
  const outsider = (await signInAs(admin, 'fechamento-outro')).session
  const cash = await openCash(session, 100)
  const movementsPath = `/cash/sessions/${cash.id}/movements`
  const movement = { kind: 'supply', amount: 30.25, reason: 'Troco adicional', operationId: randomUUID() }
  await session.post(movementsPath, movement, 201)
  await addCashMovement(session, cash.id, 'withdrawal', 5.25, 'Retirada de caixa')
  const product = await createProduct(admin, 'FECHA')
  await stockOpening(admin, product.id, 10)
  const sale = await saveSale(session, [{ productId: product.id, quantity: 2 }])
  await confirmSale(session, sale, cash.id)

  await closeCash(outsider, cash.id, 147, [403, 404])
  await closeCash(session, cash.id, -1, 400)
  const closed = await closeCash(session, cash.id, 147)
  assert.equal(closed.openingAmount, 100)
  assert.equal(closed.expectedAmount, 150)
  assert.equal(closed.countedAmount, 147)
  assert.equal(closed.difference, -3)
  assert.equal(closed.closedById, user.id)
  assert.ok(Date.parse(closed.closedAt))
  assert.equal((await closeCash(session, cash.id, 147)).closedAt, closed.closedAt)
  assert.equal((await confirmSale(session, sale, cash.id)).id, sale.id)
  await closeCash(session, cash.id, 148, 409)
  await session.get('/cash/sessions/current', 204)
  await session.post(movementsPath, { ...movement, operationId: randomUUID() }, 409)
  assert.equal((await session.post(movementsPath, movement)).id, movement.operationId)
  const late = await saveSale(session, [{ productId: product.id, quantity: 1 }])
  await confirmSale(session, late, cash.id, 409)
  assert.equal((await session.get(`/sales/${late.id}`)).status, 'draft')
  assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, 8)
  assert.equal((await session.get(`/cash/sessions/${cash.id}`)).movements.length, 3)
  console.log('  Caixa esperado R$ 150,00. Contado R$ 147,00. Diferença de −R$ 3,00 preservada.')

  const next = await openCash(session, 10)
  const nextSale = await saveSale(session, [{ productId: product.id, quantity: 1 }])
  const [ended, competingSale] = await Promise.all([
    closeCash(session, next.id, 10),
    session.call('POST', `/sales/${nextSale.id}/confirm`, confirmationRequest(nextSale, next.id), [200, 409]),
  ])
  const received = competingSale.status === 200
  assert.equal(ended.expectedAmount, received ? 22.5 : 10)
  assert.equal((await admin.get(`/products/${product.id}/stock`)).onHand, received ? 7 : 8)
  assert.equal((await session.get(`/cash/sessions/${next.id}`)).movements.length, received ? 1 : 0)
})

await verify('E11', 'estornar com autorização, compensar e manter fechamento e histórico', async () => {
  const database = process.env.ERP_TEST_PROJECT ? postgresForTest(process.env.ERP_TEST_PROJECT, baseUrl) : null
  const admin = await adminSession()
  const { session, user } = await signInAs(admin, 'estorno-caixa')
  const manager = await signInAs(admin, 'estorno-gerente', 'gerente')
  const cash = await openCash(session, 100)
  const product = await createProduct(admin, 'ESTORNO')
  await stockOpening(admin, product.id, 10)
  const draft = await saveSale(session, [{ productId: product.id, quantity: 2 }])
  const confirmed = await confirmSale(session, draft, cash.id)
  const closed = await closeCash(session, cash.id, 124)
  await admin.post(`/products/${product.id}/inactivate`)
  const reason = 'Produto lançado por engano na demonstração'
  await cancelSale(session, draft.id, reason, 403)
  await cancelSale(manager.session, draft.id, '    ', 400)
  await cancelSale(manager.session, draft.id, '\u0000', 400)
  const [cancelled, replay] = await Promise.all([
    cancelSale(manager.session, draft.id, reason),
    cancelSale(manager.session, draft.id, reason),
  ])
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.id, confirmed.id)
  assert.equal(cancelled.createdById, user.id)
  assert.equal(cancelled.cancellationReason, reason)
  assert.equal(cancelled.cancelledById, manager.user.id)
  assert.equal(cancelled.cancelledAt, replay.cancelledAt)
  assert.ok(Date.parse(cancelled.cancelledAt))
  assert.equal(cancelled.confirmedAt, confirmed.confirmedAt)
  assert.equal(cancelled.total, confirmed.total)
  assert.deepEqual(cancelled.items, confirmed.items)

  const ledger = await admin.get(`/products/${product.id}/stock`)
  assert.equal(ledger.onHand, 10)
  const reversals = ledger.movements.filter(({ kind }) => kind === 'reversal')
  assert.equal(reversals.length, 1)
  assert.equal(reversals[0].quantity, 2)
  assert.equal(reversals[0].originId, confirmed.id)
  assert.equal(reversals[0].reason, reason)
  assert.equal(reversals[0].actorId, manager.user.id)
  const preserved = await manager.session.get(`/cash/sessions/${cash.id}`)
  for (const field of ['closedAt', 'expectedAmount', 'countedAmount', 'difference', 'closedById']) {
    assert.equal(preserved[field], closed[field])
  }
  const financial = preserved.movements.filter(({ saleId }) => saleId === confirmed.id)
  assert.deepEqual(financial.map(({ kind }) => kind).sort(), ['receipt', 'reversal'])
  const reversal = financial.find(({ kind }) => kind === 'reversal')
  assert.equal(reversal.amount, 25)
  assert.equal(reversal.postClose, true)
  assert.equal(reversal.reason, reason)
  assert.equal(reversal.actorId, manager.user.id)
  await cancelSale(manager.session, draft.id, 'Motivo divergente', 409)
  await confirmSale(session, draft, cash.id, 409)
  if (database) {
    assert.equal(database.sql(`SELECT COUNT(*) FROM sale_events WHERE "SaleId" = '${draft.id}' AND "Kind" = 'cancellation';`), '1')
  }

  const open = await openCash(session, 40)
  const beforeClose = await saveSale(session, [{ productId: (await createProduct(admin, 'ESTORNO-ABERTO')).id, quantity: 1 }])
  await stockOpening(admin, beforeClose.items[0].productId, 1)
  await cancelSale(manager.session, beforeClose.id, reason, 409)
  await confirmSale(session, beforeClose, open.id)
  await cancelSale(manager.session, beforeClose.id, reason)
  const reconciled = await closeCash(session, open.id, 40)
  assert.equal(reconciled.expectedAmount, 40)
  assert.equal(reconciled.difference, 0)
  assert.equal(reconciled.movements.find(({ kind }) => kind === 'reversal').postClose, false)

  const overlap = await openCash(session, 100)
  const overlapProduct = await createProduct(admin, 'ESTORNO-CONCORRENTE')
  await stockOpening(admin, overlapProduct.id, 1)
  const overlapSale = await saveSale(session, [{ productId: overlapProduct.id, quantity: 1 }])
  await confirmSale(session, overlapSale, overlap.id)
  const [, overlapClosing] = await Promise.all([
    cancelSale(manager.session, overlapSale.id, reason),
    closeCash(session, overlap.id, 100),
  ])
  const overlapCash = await session.get(`/cash/sessions/${overlap.id}`)
  const overlapMovement = overlapCash.movements.find(({ kind }) => kind === 'reversal')
  assert.equal(overlapCash.expectedAmount, overlapMovement.postClose ? 112.5 : 100)
  assert.equal(overlapCash.expectedAmount, overlapClosing.expectedAmount)
  assert.equal((await admin.get(`/products/${overlapProduct.id}/stock`)).onHand, 1)
  evidence.cancellation = { saleId: confirmed.id, productId: product.id, cashId: cash.id, stockMovementId: reversals[0].id, cashMovementId: reversal.id }
  console.log('  O estorno repetido recompôs 8 → 10 com uma compensação de estoque e uma de caixa. Fechamento anterior preservado.')
})

await verify('E12', 'cadastrar, localizar, usar e inativar fornecedor com histórico preservado', async () => {
  const admin = await adminSession()
  const { session: stock, user: stockUser } = await signInAs(admin, 'fornecedor-estoque', 'estoque')
  const { session: finance } = await signInAs(admin, 'fornecedor-financeiro', 'financeiro')
  const { session: cashier } = await signInAs(admin, 'fornecedor-caixa')
  const tag = `E12-${suffix.toUpperCase()}`
  const originalName = `Distribuidora São Bento ${tag}`
  const created = await admin.post('/suppliers', { code: ` ${tag.toLowerCase()}-a `, name: ` ${originalName} ` }, 201)
  const second = await admin.post('/suppliers', { code: tag + '-B', name: 'Fornecedor para disputa' }, 201)
  const supplierPath = `/suppliers/${created.id}`
  assert.equal(created.code, tag + '-A')
  assert.equal(created.name, originalName)
  assert.equal(created.active, true)
  await admin.post('/suppliers', { code: ' ' + created.code.toLowerCase(), name: 'Duplicado' }, 409)
  await admin.post('/suppliers', { code: 'INVÁLIDO', name: '\u0000' }, 400)
  await admin.put(supplierPath, { code: second.code, name: 'Código em uso' }, 409)
  assert.deepEqual(await admin.get(supplierPath), created)
  await cashier.get('/suppliers', 403)
  await stock.post('/suppliers', { code: tag, name: 'Acesso indevido' }, 403)
  await finance.post(supplierPath + '/inactivate', undefined, 403)

  const search = (session, q, status = 'all', page = 1, pageSize = 20) =>
    session.get('/suppliers?' + new URLSearchParams({ q, status, page, pageSize }))
  const byName = await search(stock, originalName.toLowerCase())
  assert.deepEqual(byName.items.map(({ id }) => id), [created.id])
  const [firstPage, nextPage] = await Promise.all([
    search(finance, tag.toLowerCase(), 'active', 1, 1),
    search(finance, tag.toLowerCase(), 'active', 2, 1),
  ])
  assert.equal(firstPage.total, 2)
  assert.equal(nextPage.total, 2)
  assert.deepEqual(firstPage.items.map(({ id }) => id), [created.id])
  assert.deepEqual(nextPage.items.map(({ id }) => id), [second.id])
  assert.equal((await search(stock, '%' + tag)).total, 0)
  assert.equal((await search(stock, tag + '_')).total, 0)

  const draftPath = `/purchases/${randomUUID()}`
  const request = { supplierId: created.id, reference: `Nota fictícia ${tag}` }
  await finance.put(draftPath, request, 403)
  await stock.put(draftPath, { ...request, reference: '   ' }, 400)
  const attempts = await Promise.all([
    stock.call('PUT', draftPath, request, [200, 201]),
    stock.call('PUT', draftPath, request, [200, 201]),
  ])
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 201])
  const document = attempts[0].body
  assert.deepEqual(attempts[1].body, document)
  assert.equal(document.status, 'draft')
  assert.equal(document.supplierId, created.id)
  assert.equal(document.supplierCode, created.code)
  assert.equal(document.supplierName, created.name)
  assert.equal(document.createdById, stockUser.id)
  await stock.put(draftPath, { ...request, reference: 'Outra referência' }, 409)
  await stock.put(draftPath, { ...request, supplierId: second.id }, 409)

  const edited = await admin.put(supplierPath, { code: tag + '-V2', name: 'Cadastro revisado ' + tag })
  assert.equal(edited.id, created.id)
  assert.equal(edited.code, tag + '-V2')
  assert.equal(edited.name, 'Cadastro revisado ' + tag)
  const inactive = await admin.post(supplierPath + '/inactivate')
  assert.equal(inactive.id, created.id)
  assert.equal(inactive.active, false)
  assert.ok(inactive.inactivatedById && Date.parse(inactive.inactivatedAt))
  assert.deepEqual(await admin.post(supplierPath + '/inactivate'), inactive)
  assert.deepEqual(await finance.get(supplierPath), inactive)
  assert.equal((await search(stock, inactive.code, 'active')).total, 0)
  assert.deepEqual((await search(finance, inactive.code, 'inactive')).items, [inactive])
  await stock.put(`/purchases/${randomUUID()}`, { ...request, reference: 'Novo documento' }, 409)
  assert.deepEqual(await stock.put(draftPath, request), document)
  assert.deepEqual(await finance.get(draftPath), document)
  const history = await finance.get(`/purchases?supplierId=${created.id}`)
  assert.equal(history.total, 1)
  assert.deepEqual(history.items, [document])

  const [racingDraft, stopped] = await Promise.all([
    stock.call('PUT', `/purchases/${randomUUID()}`, { supplierId: second.id, reference: 'Documento concorrente' }, [201, 409]),
    admin.post(`/suppliers/${second.id}/inactivate`),
  ])
  assert.equal(stopped.active, false)
  assert.equal((await stock.get(`/purchases?supplierId=${second.id}`)).total, racingDraft.status === 201 ? 1 : 0)
  await stock.put(`/purchases/${randomUUID()}`, { supplierId: second.id, reference: 'Depois da inativação' }, 409)

  evidence.supplier = { registry: inactive, document }
  console.log('  Fornecedor inativo recusou nova compra e preservou código, nome e vínculo do documento anterior.')
})

const helpers = { adminSession, signInAs, createProduct, stockOpening, openCash, saveSale, confirmSale, closeCash }
for (const [id, description, check] of pilotChecks) {
  await verify(id, description, () => check(helpers, evidence))
}
await verify('E25', 'executar o ensaio fictício com operação, estoque, financeiro e gerência', async () => {
  evidence.pilot = await runPilotRehearsal(helpers)
})

if (persistedMode) {
  const previous = JSON.parse(await readFile(statePath, 'utf8'))
  assert.equal(previous.baseUrl, baseUrl, 'o estado salvo deve corresponder à mesma stack Compose')
  const admin = await adminSession()
  const firstStock = await admin.get(`/products/${previous.sale.productId}/stock`)
  assert.equal(firstStock.onHand, previous.sale.expectedStock)
  const sale = await admin.get(`/sales/${previous.sale.saleId}`)
  assert.equal(sale.status, 'confirmed')
  const cash = await admin.get(`/cash/sessions/${previous.sale.cashId}`)
  assert.equal(cash.movements.filter(({ kind, saleId }) => kind === 'receipt' && saleId === sale.id).length, 1)
  assert.equal((await admin.get(`/products/${previous.race.productId}/stock`)).onHand, 0)
  assert.equal((await admin.get(`/sales/${previous.race.winner}`)).status, 'confirmed')
  assert.equal((await admin.get(`/sales/${previous.race.loser}`)).status, 'draft')
  const correction = previous.cancellation
  assert.equal((await admin.get(`/sales/${correction.saleId}`)).status, 'cancelled')
  const restored = await admin.get(`/products/${correction.productId}/stock`)
  assert.equal(restored.onHand, 10)
  assert.ok(restored.movements.some(({ id }) => id === correction.stockMovementId))
  const closing = await admin.get(`/cash/sessions/${correction.cashId}`)
  assert.equal(closing.expectedAmount, 125)
  assert.equal(closing.countedAmount, 124)
  assert.equal(closing.difference, -1)
  assert.ok(closing.movements.some(({ id, postClose }) => id === correction.cashMovementId && postClose))
  console.log('PASS E02 persistência após reinício de venda, disputa, estorno, estoque e fechamento.')
  assert.ok(previous.supplier, 'execute a suíte completa para preparar os dados de E12')
  const { registry, document } = previous.supplier
  assert.deepEqual(await admin.get(`/suppliers/${registry.id}`), registry)
  assert.deepEqual(await admin.get(`/purchases/${document.id}`), document)
  assert.deepEqual((await admin.get(`/purchases?supplierId=${registry.id}`)).items, [document])
  console.log('PASS E12 persistência do fornecedor inativo e do documento vinculado após reinício.')
  const pilot = previous.pilot
  assert.ok(pilot, 'execute a suíte completa para preparar os dados do ensaio')
  assert.equal((await admin.get('/products/' + pilot.ids.product + '/stock')).onHand, pilot.balances.stock)
  assert.equal((await admin.get('/purchases/' + pilot.ids.purchase)).status, 'received')
  assert.equal((await admin.get('/finance/payables/' + pilot.ids.payable)).outstanding, pilot.balances.payable)
  assert.equal((await admin.get('/finance/receivables/' + pilot.ids.card)).settlement.netAmount, 72)
  assert.equal((await admin.get('/sales/' + pilot.ids.card + '/returns')).find(({ id }) => id === pilot.ids.returned).refundStatus, 'confirmed')
  assert.equal((await admin.get('/stock-counts/' + pilot.ids.count)).status, 'approved')
  assert.equal((await admin.get('/opening-loads/' + pilot.ids.opening)).receivableTotal, 30)
  const rehearsalCash = await admin.get('/cash/sessions/' + pilot.ids.cash)
  assert.deepEqual([rehearsalCash.expectedAmount, rehearsalCash.countedAmount], [pilot.balances.expectedCash, pilot.balances.countedCash])
  console.log('PASS E25 persistência de estoque, compra, pagamento, liquidação, devolução, contagem, abertura e fechamento.')
} else {
  if (!chosenCards) {
    await mkdir(dirname(statePath), { recursive: true })
    await writeFile(statePath, JSON.stringify({ baseUrl, ...evidence }, null, 2))
  }
  console.log(`${passed} cartão(ões) verificado(s).`)
}
