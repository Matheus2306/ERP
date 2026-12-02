import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

async function signIn(page, email, password) {
  await page.goto('/')
  await page.getByLabel('E-mail', { exact: true }).fill(email)
  await page.getByLabel('Senha', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible()
}

async function signInAdmin(page) {
  await signIn(
    page,
    process.env.ERP_DEMO_ADMIN_EMAIL ?? 'admin@erp.local',
    process.env.ERP_DEMO_ADMIN_PASSWORD ?? 'VarejoDemo2026!',
  )
}

async function openArea(page, name) {
  const menu = page.getByRole('button', { name: /^Menu/ })
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') === 'false') await menu.click()
  await page.getByRole('navigation', { name: 'Áreas do ERP' }).getByRole('link', { name, exact: true }).click()
}

async function createBrowserUser(page, role) {
  const credentials = { email: `liberar.${randomUUID().slice(0, 8)}@teste.local`, password: 'NavegadorTeste2026!' }
  const response = await page.request.post('/api/admin/users', {
    headers: { 'X-ERP-Request': '1' }, data: { name: 'Pessoa de teste no navegador', role, ...credentials },
  })
  expect(response.status()).toBe(201)
  return credentials
}

async function createBrowserProduct(page, name, overrides = {}) {
  const sku = `UI-${randomUUID().slice(0, 8).toUpperCase()}`
  const response = await page.request.post('/api/products', {
    headers: { 'X-ERP-Request': '1' },
    data: { sku, name, category: 'Mercearia', unit: 'UN', price: 12.5, ...overrides },
  })
  expect(response.status()).toBe(201)
  return response.json()
}

test('E03 cria um usuário e bloqueia o acesso pela interface', async ({ page, browser }) => {
  const suffix = randomUUID().slice(0, 8)
  const email = `browser.${suffix}@teste.local`
  const password = 'NavegadorTeste2026!'
  const profile = `Caixa ${suffix}`
  await signInAdmin(page)
  await openArea(page, 'Loja e usuários')
  const profilePanel = page.getByRole('region', { name: 'Novo perfil' })
  await profilePanel.getByLabel('Nome do perfil').fill(profile)
  await profilePanel.getByLabel('Permissão base').selectOption('caixa')
  await profilePanel.getByRole('button', { name: 'Criar perfil' }).click()
  await expect(profilePanel.getByRole('status')).toContainText('Perfil criado')
  const userPanel = page.getByRole('region', { name: 'Novo usuário' })
  await userPanel.getByLabel('Nome', { exact: true }).fill(`Pessoa ${suffix}`)
  await userPanel.getByLabel('E-mail', { exact: true }).fill(email)
  await userPanel.getByLabel('Senha inicial').fill(password)
  await userPanel.getByRole('combobox', { name: 'Perfil', exact: true }).selectOption({ label: profile })
  await userPanel.getByRole('button', { name: 'Criar usuário' }).click()
  await expect(page.getByRole('row', { name: new RegExp(email) })).toContainText('Ativo')
  await expect(page.getByRole('row', { name: new RegExp(email) })).toContainText(profile)

  const cashier = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  try {
    await signIn(cashier, email, password)
    await expect(cashier.getByRole('link', { name: 'Loja e usuários' })).toHaveCount(0)
    await page.getByRole('button', { name: `Editar acesso de ${email}` }).click()
    const edit = page.getByRole('region', { name: 'Editar acesso' })
    await edit.getByRole('combobox', { name: 'Situação' }).selectOption('false')
    await edit.getByRole('button', { name: 'Salvar acesso' }).click()
    await expect(page.getByRole('row', { name: new RegExp(email) })).toContainText('Bloqueado')
    await cashier.reload()
    await expect(cashier.getByRole('heading', { name: 'Entrar no ERP' })).toBeVisible()
  } finally {
    await cashier.close()
  }
})

test('E04 cadastra, altera e inativa um produto pela interface', async ({ page }) => {
  const sku = `0-UI-${randomUUID().slice(0, 8).toUpperCase()}`
  await signInAdmin(page)
  await openArea(page, 'Produtos')
  await page.getByRole('button', { name: 'Novo produto' }).click()
  const form = page.getByRole('region', { name: 'Cadastrar produto' })
  await form.getByLabel('SKU').fill(sku)
  await form.getByLabel('Nome', { exact: true }).fill('Chá de demonstração')
  await form.getByLabel('Categoria').fill('Bebidas')
  await form.getByLabel('Preço (R$)').fill('12.50')
  await form.getByRole('button', { name: 'Salvar produto' }).click()
  const row = page.getByRole('row').filter({ has: page.getByText(sku, { exact: true }) })
  await expect(row).toContainText('Chá de demonstração')

  await row.getByRole('button', { name: `Editar ${sku}` }).click()
  const edit = page.getByRole('region', { name: 'Editar produto' })
  await edit.getByLabel('Nome', { exact: true }).fill('Chá de demonstração revisado')
  await edit.getByRole('button', { name: 'Salvar produto' }).click()
  await expect(row).toContainText('Chá de demonstração revisado')
  await row.getByRole('button', { name: `Inativar ${sku}` }).click()
  await page.getByRole('button', { name: 'Confirmar inativação' }).click()
  await expect(row).toContainText('Inativo')
})

test('E07 abre caixa e registra suprimento e sangria pela interface', async ({ page, browser }) => {
  await signInAdmin(page)
  const credentials = await createBrowserUser(page, 'caixa')
  const cashier = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  try {
    await signIn(cashier, credentials.email, credentials.password)
    await openArea(cashier, 'Caixa')
    await cashier.getByLabel('Valor de abertura (R$)').fill('100')
    await cashier.getByLabel('Motivo da abertura').fill('Fundo para demonstração')
    await cashier.getByRole('button', { name: 'Abrir caixa' }).click()
    const movement = cashier.getByRole('region', { name: 'Registrar movimento' })
    await movement.getByRole('combobox', { name: 'Tipo de movimento' }).selectOption('supply')
    await movement.getByLabel('Valor (R$)', { exact: true }).fill('20')
    await movement.getByLabel('Motivo', { exact: true }).fill('Suprimento fictício')
    await movement.getByRole('button', { name: 'Registrar movimento' }).click()
    const ledger = cashier.getByRole('table', { name: 'Movimentos da sessão' })
    await expect(ledger.getByRole('row', { name: /Suprimento fictício/ })).toContainText('Suprimento')
    await movement.getByRole('combobox', { name: 'Tipo de movimento' }).selectOption('withdrawal')
    await movement.getByLabel('Valor (R$)', { exact: true }).fill('5')
    await movement.getByLabel('Motivo', { exact: true }).fill('Sangria fictícia')
    await movement.getByRole('button', { name: 'Registrar movimento' }).click()
    await expect(ledger.getByRole('row', { name: /Sangria fictícia/ })).toContainText('Pessoa de teste no navegador')
  } finally {
    await cashier.close()
  }
})

test('E05 localiza um produto pelo código de barras e omite a versão inativa', async ({ page }) => {
  await signInAdmin(page)
  const code = `BARRA-${randomUUID().slice(0, 8)}`
  const active = await createBrowserProduct(page, 'Biscoito fictício ativo', { barcode: code })
  const inactive = await createBrowserProduct(page, 'Biscoito fictício inativo', { barcode: code })
  const hidden = await page.request.post(`/api/products/${inactive.id}/inactivate`, { headers: { 'X-ERP-Request': '1' } })
  expect(hidden.status()).toBe(200)
  await openArea(page, 'Buscar produtos')
  await page.getByRole('searchbox', { name: 'Nome, SKU ou código de barras' }).fill(code)
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  const results = page.getByRole('region', { name: 'Resultados da busca' })
  await expect(results.getByRole('row', { name: new RegExp(active.sku) })).toBeVisible()
  await expect(results.getByRole('row', { name: new RegExp(inactive.sku) })).toHaveCount(0)
})

test('E06 registra dez unidades e mostra a origem do saldo', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Estoque fictício do navegador', {
    sku: `00-EST-${randomUUID().slice(0, 8).toUpperCase()}`,
  })
  await openArea(page, 'Estoque')
  await page.getByRole('combobox', { name: 'Produto', exact: true }).selectOption(product.id)
  await page.getByLabel('Quantidade', { exact: true }).fill('10')
  await page.getByRole('button', { name: 'Confirmar abertura' }).click()
  await expect(page.getByText('10 unidades', { exact: true })).toBeVisible()
  const ledger = page.getByRole('table', { name: 'Histórico de estoque' })
  await expect(ledger.getByRole('row', { name: /Abertura/ })).toContainText('Administrador da Loja')
})

async function openBrowserStock(page, productId, quantity) {
  const response = await page.request.put(`/api/products/${productId}/stock/opening`, {
    headers: { 'X-ERP-Request': '1' }, data: { operationId: randomUUID(), quantity },
  })
  expect(response.status()).toBe(200)
}

async function addProductToSale(page, sku, quantity) {
  await page.getByRole('searchbox', { name: 'Nome, SKU ou código de barras' }).fill(sku)
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('list', { name: 'Resultados da busca' }).getByRole('listitem')
    .filter({ hasText: sku }).getByRole('button', { name: /^Adicionar/ }).click()
  await page.getByRole('spinbutton', { name: `Quantidade de ${sku}` }).fill(String(quantity))
}

async function openBrowserCash(page, amount = 100) {
  await openArea(page, 'Caixa')
  await page.getByLabel('Valor de abertura (R$)').fill(String(amount))
  await page.getByLabel('Motivo da abertura').fill('Fundo de troco de demonstração')
  await page.getByRole('button', { name: 'Abrir caixa', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Registrar movimento' })).toBeVisible()
}

async function confirmBrowserSale(page, sku, quantity) {
  await openArea(page, 'Vendas')
  await addProductToSale(page, sku, quantity)
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  const request = page.waitForResponse((response) => response.url().endsWith('/confirm'))
  await page.getByRole('button', { name: 'Confirmar em dinheiro' }).click()
  const response = await request
  expect(response.status()).toBe(200)
  return response.json()
}

async function registerBrowserCashMovement(page, kind, amount, reason) {
  const movement = page.getByRole('region', { name: 'Registrar movimento' })
  await movement.getByRole('combobox', { name: 'Tipo de movimento' }).selectOption(kind)
  await movement.getByLabel('Valor (R$)', { exact: true }).fill(String(amount))
  await movement.getByLabel('Motivo', { exact: true }).fill(reason)
  await movement.getByRole('button', { name: 'Registrar movimento' }).click()
  await expect(page.getByRole('table', { name: 'Movimentos da sessão' })
    .getByRole('row').filter({ hasText: reason })).toBeVisible()
}

async function closeBrowserCash(page, amount) {
  await page.getByLabel('Valor contado (R$)').fill(String(amount))
  const request = page.waitForResponse((response) => response.url().endsWith('/close'))
  await page.getByRole('button', { name: 'Fechar caixa', exact: true }).click()
  const result = await request
  expect(result.status()).toBe(200)
  return result.json()
}

test('E08 confere quantidade, desconto e total de um rascunho no PDV', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Café fictício para rascunho')
  await openBrowserStock(page, product.id, 10)
  await openArea(page, 'Vendas')
  await addProductToSale(page, product.sku, 2)
  await page.getByLabel('Desconto (R$)').fill('1')
  const request = page.waitForResponse((response) =>
    response.url().includes('/api/sales/') && response.request().method() === 'PUT')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  const saved = await (await request).json()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  const document = page.getByRole('region', { name: 'Itens da venda' })
  await expect(document.getByText(/R\$\s*24,00/)).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(saved.id.slice(0, 8).toUpperCase()) })).toContainText('Rascunho')
  const stock = await page.request.get(`/api/products/${product.id}/stock`)
  expect((await stock.json()).onHand).toBe(10)
})

test('E09 confirma em dinheiro no PDV e exibe a baixa e o recebimento', async ({ page, browser }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Café fictício para venda')
  await openBrowserStock(page, product.id, 10)
  const credentials = await createBrowserUser(page, 'caixa')
  const cashier = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  try {
    await signIn(cashier, credentials.email, credentials.password)
    await openBrowserCash(cashier)
    const sale = await confirmBrowserSale(cashier, product.sku, 2)
    await expect(cashier.getByRole('row', { name: new RegExp(sale.id.slice(0, 8).toUpperCase()) })).toContainText('Confirmada')
    const stock = await page.request.get(`/api/products/${product.id}/stock`)
    expect((await stock.json()).onHand).toBe(8)
    await openArea(cashier, 'Caixa')
    const ledger = cashier.getByRole('table', { name: 'Movimentos da sessão' })
    await expect(ledger.getByRole('row', { name: /Recebimento/ })).toContainText(/25,00/)
  } finally {
    await cashier.close()
  }
})

test('E10 fecha a sessão e mostra o resultado da contagem no caixa', async ({ page, browser }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Café fictício para fechamento')
  await openBrowserStock(page, product.id, 10)
  const credentials = await createBrowserUser(page, 'caixa')
  const cashier = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  try {
    await signIn(cashier, credentials.email, credentials.password)
    await openBrowserCash(cashier)
    await registerBrowserCashMovement(cashier, 'supply', 30, 'Troco adicional do teste')
    await registerBrowserCashMovement(cashier, 'withdrawal', 5, 'Retirada do teste')
    await confirmBrowserSale(cashier, product.sku, 2)
    await openArea(cashier, 'Caixa')
    const closed = await closeBrowserCash(cashier, 147)
    expect(closed.expectedAmount).toBe(150)
    expect(closed.countedAmount).toBe(147)
    expect(closed.difference).toBe(-3)
    await expect(cashier.getByText(/R\$\s*150,00/)).toBeVisible()
    await expect(cashier.getByText(/R\$\s*147,00/)).toBeVisible()
    await expect(cashier.getByRole('region', { name: 'Registrar movimento' })).toHaveCount(0)
  } finally {
    await cashier.close()
  }
})

test('E11 estorna após o fechamento e preserva a contagem original no caixa', async ({ page, browser }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Café fictício para estorno')
  await openBrowserStock(page, product.id, 10)
  const credentials = await createBrowserUser(page, 'caixa')
  const cashier = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  try {
    await signIn(cashier, credentials.email, credentials.password)
    await openBrowserCash(cashier)
    const sale = await confirmBrowserSale(cashier, product.sku, 2)
    await openArea(cashier, 'Caixa')
    const closed = await closeBrowserCash(cashier, 123)
    const reason = 'Item lançado por engano no teste'

    await openArea(page, 'Vendas')
    const row = page.getByRole('row', { name: new RegExp(sale.id.slice(0, 8).toUpperCase()) })
    await row.getByRole('button', { name: 'Abrir venda' }).click()
    await page.getByLabel('Motivo do estorno').fill(reason)
    await page.getByRole('button', { name: 'Estornar venda', exact: true }).click()
    await expect(row).toContainText('Estornada')
    await expect(page.getByText(reason, { exact: true })).toBeVisible()
    const stock = await page.request.get(`/api/products/${product.id}/stock`)
    expect((await stock.json()).onHand).toBe(10)

    await cashier.reload()
    await expect(cashier.getByText(/R\$\s*125,00/)).toBeVisible()
    await expect(cashier.getByText(/R\$\s*123,00/)).toBeVisible()
    const ledger = cashier.getByRole('table', { name: 'Movimentos da sessão' })
    await expect(ledger.getByRole('row').filter({ hasText: reason })).toContainText(/Estorno/)
    const snapshot = await cashier.request.get(`/api/cash/sessions/${closed.id}`)
    const cash = await snapshot.json()
    expect(cash.difference).toBe(closed.difference)
    expect(cash.movements.find(({ kind }) => kind === 'reversal').postClose).toBe(true)
  } finally {
    await cashier.close()
  }
})

test('E12 localiza e inativa fornecedor com compra anterior preservada', async ({ page }) => {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const code = `FOR-${suffix}`
  const name = `Distribuidora de demonstração ${suffix}`
  const revised = `Distribuidora revisada ${suffix}`
  const reference = `Compra de teste ${suffix}`
  await signInAdmin(page)
  await openArea(page, 'Compras e fornecedores')
  await page.getByRole('button', { name: 'Novo fornecedor' }).click()
  const create = page.getByRole('region', { name: 'Cadastrar fornecedor' })
  await create.getByLabel('Código', { exact: true }).fill(code.toLowerCase())
  await create.getByLabel('Nome do fornecedor').fill(name)
  await create.getByRole('button', { name: 'Salvar fornecedor' }).click()
  await expect(page.getByText('Fornecedor cadastrado.', { exact: true })).toBeVisible()

  const list = page.getByRole('region', { name: 'Lista de fornecedores' })
  const search = list.getByRole('searchbox', { name: 'Nome ou código' })
  const matchingSupplier = list.getByRole('row').filter({ hasText: code })
  await search.fill(name)
  await list.getByRole('button', { name: 'Buscar', exact: true }).click()
  await expect(matchingSupplier).toContainText(name)
  await list.getByRole('button', { name: `Abrir ${code}` }).click()
  const purchases = page.getByRole('region', { name: 'Compras vinculadas' })
  await purchases.getByLabel('Referência da compra').fill(reference)
  await purchases.getByRole('button', { name: 'Criar rascunho de compra' }).click()
  const document = purchases.getByRole('row').filter({ hasText: reference })
  await expect(document).toContainText('Rascunho')
  await expect(document).toContainText(name)

  await page.getByRole('button', { name: 'Editar fornecedor' }).click()
  const edit = page.getByRole('region', { name: 'Editar fornecedor', exact: true })
  await edit.getByLabel('Nome do fornecedor').fill(revised)
  await edit.getByRole('button', { name: 'Salvar fornecedor' }).click()
  await expect(page.getByRole('heading', { name: revised, exact: true })).toBeVisible()
  await expect(document).toContainText(name)
  await page.getByRole('button', { name: 'Inativar fornecedor' }).click()
  await page.getByRole('button', { name: 'Confirmar inativação' }).click()
  await expect(page.getByText('Fornecedor inativado.', { exact: true })).toBeVisible()

  await page.reload()
  await search.fill(code)
  const status = list.getByRole('combobox', { name: 'Situação' })
  await status.selectOption('active')
  await list.getByRole('button', { name: 'Buscar', exact: true }).click()
  await expect(list.getByText('Nenhum fornecedor encontrado.', { exact: true })).toBeVisible()
  await status.selectOption('inactive')
  await list.getByRole('button', { name: 'Buscar', exact: true }).click()
  await expect(matchingSupplier).toContainText('Inativo')
  await list.getByRole('button', { name: `Abrir ${code}` }).click()
  await expect(document).toContainText(name)
  await expect(purchases.getByRole('button', { name: 'Criar rascunho de compra' })).toHaveCount(0)
})

test('E13 recebe uma compra com seis unidades pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto para receber compra')
  await openBrowserStock(page, product.id, 10)
  const code = 'COMPRA-' + randomUUID().slice(0, 8).toUpperCase()
  const response = await page.request.post('/api/suppliers', {
    headers: { 'X-ERP-Request': '1' }, data: { code, name: 'Fornecedor para recebimento' },
  })
  expect(response.status()).toBe(201)
  await openArea(page, 'Compras e fornecedores')
  await page.getByRole('searchbox', { name: 'Nome ou código' }).fill(code)
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('button', { name: `Abrir ${code}` }).click()
  await page.getByLabel('Referência da compra').fill('Recebimento piloto ' + code)
  await page.getByRole('button', { name: 'Criar rascunho de compra' }).click()
  const search = page.getByRole('region', { name: 'Buscar produtos para a compra' })
  await search.getByRole('searchbox').fill(product.sku)
  await search.getByRole('button', { name: 'Buscar produtos' }).click()
  await search.getByRole('button', { name: `Adicionar ${product.sku} à compra` }).click()
  await page.getByLabel(`Quantidade de ${product.sku}`).fill('6')
  await page.getByLabel(`Custo unitário de ${product.sku}`).fill('15')
  await page.getByLabel('Vencimento', { exact: true }).fill('2031-01-16')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Confirmar recebimento' }).click()
  await expect(page.getByText('Recebimento confirmado. Estoque e obrigação a pagar registrados.')).toBeVisible()
  const stock = await page.request.get(`/api/products/${product.id}/stock`)
  expect((await stock.json()).onHand).toBe(16)
})

async function prepareBrowserPayable(page) {
  const product = await createBrowserProduct(page, 'Produto de compra para pagamento')
  const code = 'PAGAR-' + randomUUID().slice(0, 8).toUpperCase()
  const reference = 'Compra para pagamento ' + code
  const headers = { 'X-ERP-Request': '1' }
  const supplier = await page.request.post('/api/suppliers', { headers, data: { code, name: 'Fornecedor ' + code } })
  expect(supplier.status()).toBe(201)
  const path = '/api/purchases/' + randomUUID()
  expect((await page.request.put(path, { headers, data: { supplierId: (await supplier.json()).id, reference } })).status()).toBe(201)
  const draft = await page.request.put(path + '/draft', {
    headers, data: { dueDate: '2031-01-16', items: [{ productId: product.id, quantity: 4, unitCost: 25 }] },
  })
  expect(draft.status()).toBe(200)
  expect((await page.request.post(path + '/confirm', {
    headers, data: { expectedUpdatedAt: (await draft.json()).updatedAt },
  })).status()).toBe(200)
  return { code, reference, path, product }
}

test('E14 baixa parte da obrigação pela conta bancária na interface', async ({ page }) => {
  await signInAdmin(page)
  const { reference } = await prepareBrowserPayable(page)
  await openArea(page, 'Contas a pagar')
  await page.getByRole('button', { name: `Abrir obrigação ${reference}` }).click()
  await page.getByLabel('Valor do pagamento').fill('40')
  await page.getByRole('combobox', { name: 'Conta de saída' }).selectOption('bank')
  await page.getByLabel('Referência do pagamento').fill('PAGAMENTO-PILOTO')
  await page.getByRole('button', { name: 'Registrar pagamento' }).click()
  await expect(page.getByText('Pagamento registrado.', { exact: true })).toBeVisible()
  const history = page.getByRole('region', { name: 'Histórico de pagamentos' })
  await expect(history.getByRole('row').filter({ hasText: 'PAGAMENTO-PILOTO' })).toContainText('Conta bancária')
  await expect(page.getByText(/R\$\s*60,00/).first()).toBeVisible()
})

test('E15 corrige compra e liquida crédito pela interface', async ({ page }) => {
  await signInAdmin(page)
  const { code, reference, path, product } = await prepareBrowserPayable(page)
  const purchaseId = path.split('/').at(-1)
  const [title] = await (await page.request.get('/api/finance/payables?purchaseId=' + purchaseId)).json()
  const headers = { 'X-ERP-Request': '1' }
  const paidOn = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  const payment = await page.request.put('/api/finance/payables/' + title.id + '/payments/' + randomUUID(), {
    headers, data: { amount: 40, accountId: 'bank', reference: 'SAIDA-' + code, paidOn },
  })
  expect(payment.status()).toBe(200)
  await openArea(page, 'Compras e fornecedores')
  await page.getByRole('searchbox', { name: 'Nome ou código' }).fill(code)
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('button', { name: 'Abrir ' + code }).click()
  await page.getByRole('button', { name: 'Abrir compra ' + reference }).click()
  await page.getByRole('button', { name: 'Corrigir recebimento' }).click()
  await page.getByLabel('Motivo da correção').fill('Quantidade do documento fictício divergente')
  await page.getByRole('button', { name: 'Confirmar correção' }).click()
  await expect(page.getByText('Recebimento corrigido. Estoque e obrigação conciliados.')).toBeVisible()
  const stock = await page.request.get('/api/products/' + product.id + '/stock')
  expect((await stock.json()).onHand).toBe(0)
  await openArea(page, 'Contas a pagar')
  const credits = page.getByRole('region', { name: 'Créditos com fornecedores' })
  await credits.getByRole('button', { name: 'Liquidar crédito ' + reference }).click()
  await page.getByLabel('Conta de destino').selectOption('bank')
  await page.getByLabel('Referência da liquidação do fornecedor').fill('CREDITO-' + code)
  await page.getByRole('button', { name: 'Registrar liquidação do crédito' }).click()
  await expect(page.getByText('Liquidação do crédito registrada.')).toBeVisible()
})

test('E16 vincula cliente ao rascunho de venda pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto para identificação')
  const code = 'CLIENTE-' + randomUUID().slice(0, 8).toUpperCase()
  const name = 'Cliente piloto ' + code
  await openArea(page, 'Clientes')
  await page.getByRole('button', { name: 'Novo cliente' }).click()
  const form = page.getByRole('region', { name: 'Cadastrar cliente' })
  await form.getByLabel('Código', { exact: true }).fill(code)
  await form.getByLabel('Nome do cliente').fill(name)
  await form.getByRole('button', { name: 'Salvar cliente' }).click()
  await openArea(page, 'Vendas')
  await addProductToSale(page, product.sku, 1)
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  const customer = page.getByRole('region', { name: 'Cliente da venda' })
  await customer.getByRole('button', { name: 'Escolher cliente' }).click()
  await customer.getByLabel('Nome ou código do cliente').fill(code)
  await customer.getByRole('button', { name: 'Buscar clientes' }).click()
  await customer.getByRole('button', { name: `Vincular cliente ${code}` }).click()
  await expect(customer.getByText(name, { exact: true })).toBeVisible()
})

test('E17 confirma manualmente crédito Pix pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto para Pix')
  await openBrowserStock(page, product.id, 10)
  await openArea(page, 'Vendas')
  await addProductToSale(page, product.sku, 1)
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await page.getByRole('combobox', { name: 'Forma de pagamento' }).selectOption('pix')
  await page.getByLabel('Referência do Pix').fill('PIX-PILOTO-' + randomUUID().slice(0, 8))
  await page.getByRole('checkbox', { name: 'Confirmei o crédito na conta bancária' }).check()
  await page.getByRole('button', { name: 'Confirmar Pix externo' }).click()
  await expect(page.getByText('Venda confirmada. Crédito Pix registrado.')).toBeVisible()
})

test('E18 liquida um cartão com taxa e valor líquido pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto para liquidação', { price: 25 })
  await openBrowserStock(page, product.id, 10)
  await openArea(page, 'Vendas')
  await addProductToSale(page, product.sku, 4)
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await page.getByRole('combobox', { name: 'Forma de pagamento' }).selectOption('card')
  const reference = 'CARTAO-PILOTO-' + randomUUID().slice(0, 8)
  await page.getByLabel('Referência de autorização ou NSU').fill(reference)
  await page.getByLabel('Vencimento do recebível').fill('2031-01-16')
  await page.getByRole('button', { name: 'Confirmar cartão', exact: true }).click()
  await expect(page.getByText('Venda confirmada. Recebível de cartão registrado.')).toBeVisible()
  await openArea(page, 'Cartões a receber')
  await page.getByRole('button', { name: 'Liquidar recebível ' + reference }).click()
  await page.getByLabel('Taxa (R$)').fill('3')
  await page.getByRole('combobox', { name: 'Conta de destino' }).selectOption('bank')
  await page.getByLabel('Referência da liquidação').fill('LIQ-' + reference)
  await page.getByRole('button', { name: 'Registrar liquidação' }).click()
  await expect(page.getByText('Liquidação registrada.', { exact: true })).toBeVisible()
  const history = page.getByRole('region', { name: 'Histórico de liquidações' })
  await expect(history.getByRole('row').filter({ hasText: reference })).toContainText(/R\$\s*97,00/)
})

test('E19 registra destino e confirma restituição externa pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto para devolução', { price: 25 })
  await openBrowserStock(page, product.id, 10)
  await openArea(page, 'Vendas')
  await addProductToSale(page, product.sku, 3)
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await page.getByRole('combobox', { name: 'Forma de pagamento' }).selectOption('pix')
  const reference = 'PIX-DEV-' + randomUUID().slice(0, 8)
  await page.getByLabel('Referência do Pix').fill(reference)
  await page.getByRole('checkbox', { name: 'Confirmei o crédito na conta bancária' }).check()
  await page.getByRole('button', { name: 'Confirmar Pix externo' }).click()
  const returns = page.getByRole('region', { name: 'Devoluções' })
  await returns.getByRole('button', { name: 'Devolver itens' }).click()
  await returns.getByLabel('Devolver quantidade de ' + product.sku).fill('1')
  await returns.getByLabel('Destino de ' + product.sku).selectOption('damaged')
  await returns.getByLabel('Motivo da devolução').fill('Embalagem danificada')
  await returns.getByRole('button', { name: 'Registrar devolução' }).click()
  await expect(returns.getByText(/Restituição externa pendente/)).toContainText(/R\$\s*25,00/)
  await expect(returns.getByText(/× Produto para devolução/)).toContainText('Avariado')
  await returns.getByRole('button', { name: 'Confirmar restituição externa' }).click()
  await returns.getByLabel('Conta de saída da restituição').selectOption('bank')
  await returns.getByLabel('Referência da restituição').fill('EXT-' + reference)
  await returns.getByRole('checkbox', { name: /Confirmei a restituição/ }).check()
  await returns.getByRole('button', { name: 'Registrar restituição' }).click()
  await expect(returns.getByText('Restituição externa confirmada.')).toBeVisible()
  await expect(returns.getByText('EXT-' + reference.toUpperCase(), { exact: true })).toBeVisible()
  expect((await (await page.request.get('/api/products/' + product.id + '/stock')).json()).onHand).toBe(7)
})

test('E20 inclui produto inativo e aprova ajuste pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto para inventário')
  await openBrowserStock(page, product.id, 10)
  const inactive = await page.request.post('/api/products/' + product.id + '/inactivate', {
    headers: { 'X-ERP-Request': '1' },
  })
  expect(inactive.status()).toBe(200)
  await openArea(page, 'Contagens de estoque')
  await page.getByRole('button', { name: 'Nova contagem', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Nome, SKU ou código de barras' }).fill(product.sku)
  await page.getByRole('button', { name: 'Buscar produto', exact: true }).click()
  await expect(page.getByRole('listitem').filter({ hasText: product.sku })).toContainText('Inativo')
  await page.getByRole('button', { name: 'Iniciar contagem de ' + product.sku }).click()
  await page.getByLabel('Quantidade contada').fill('8')
  await page.getByLabel('Motivo da divergência').fill('Inventário encontrou duas peças a menos')
  await page.getByRole('button', { name: 'Registrar contagem' }).click()
  await page.getByRole('button', { name: 'Aprovar ajuste' }).click()
  await expect(page.getByText('Ajuste de estoque registrado.', { exact: true })).toBeVisible()
  const stock = await (await page.request.get('/api/products/' + product.id + '/stock')).json()
  expect(stock.onHand).toBe(8)
  expect(stock.movements.filter(({ kind }) => kind === 'adjustment')).toHaveLength(1)
})

test('E21 abre o documento original a partir do relatório operacional', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto do relatório')
  await openBrowserStock(page, product.id, 10)
  const id = randomUUID()
  const reference = 'PIX-REL-' + randomUUID().slice(0, 8)
  const headers = { 'X-ERP-Request': '1' }
  const saved = await page.request.put('/api/sales/' + id, {
    headers, data: { items: [{ productId: product.id, quantity: 2 }] },
  })
  expect(saved.status()).toBe(200)
  const confirmation = await page.request.post('/api/sales/' + id + '/confirm', {
    headers, data: {
      paymentMethod: 'pix', accountId: 'bank', creditConfirmed: true, reference,
      expectedUpdatedAt: (await saved.json()).updatedAt,
    },
  })
  expect(confirmation.status()).toBe(200)
  await openArea(page, 'Relatórios operacionais')
  const summary = page.getByRole('region', { name: 'Resumo do período' })
  await expect(summary.getByText('Vendas líquidas', { exact: true })).toBeVisible()
  await expect(summary.getByText('Recebimentos líquidos', { exact: true })).toBeVisible()
  await expect(summary.getByText('A receber', { exact: true })).toBeVisible()
  const lines = page.getByRole('region', { name: 'Lançamentos de vendas' })
  await lines.getByRole('button', { name: new RegExp('Ver documento ' + reference) }).click()
  const document = page.getByRole('region', { name: 'Documento de origem' })
  await expect(document.getByText(product.name, { exact: false })).toBeVisible()
  await document.getByRole('button', { name: 'Fechar documento' }).click()
  await page.getByRole('button', { name: 'Recebimentos', exact: true }).click()
  const receipts = page.getByRole('region', { name: 'Lançamentos de recebimentos' })
  await expect(receipts.getByRole('row').filter({ hasText: reference })).toContainText(/R\$\s*25,00/)
})

test('E23 concilia a abertura existente pela interface', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Produto de abertura conciliada')
  await openBrowserStock(page, product.id, 10)
  await openArea(page, 'Saldos de abertura')
  const reference = 'Abertura piloto ' + randomUUID().slice(0, 8)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  await page.getByLabel('Origem dos dados').fill(reference)
  await page.getByLabel('Data de corte').fill(today)
  const line = page.getByRole('group', { name: 'Linha 1' })
  await line.getByLabel('SKU', { exact: true }).fill(product.sku)
  await line.getByLabel('Quantidade', { exact: true }).fill('10')
  await page.getByRole('button', { name: 'Conferir carga' }).click()
  await page.getByRole('button', { name: 'Confirmar carga' }).click()
  await expect(page.getByText('Carga de abertura conciliada.', { exact: true })).toBeVisible()
  const rows = page.getByRole('region', { name: 'Linhas conciliadas' })
  await expect(rows.getByRole('row').filter({ hasText: product.sku })).toContainText('Abertura existente conciliada')
  expect((await (await page.request.get('/api/products/' + product.id + '/stock')).json()).onHand).toBe(10)
})

test('UX 01 mantém a montagem ao navegar e confirma o descarte', async ({ page }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Café Aurora 250 g')
  await openArea(page, 'Vendas')
  await addProductToSale(page, product.sku, 2)
  const quantity = page.getByRole('spinbutton', { name: 'Quantidade de ' + product.sku })
  const discount = page.getByLabel('Desconto (R$)')
  const total = page.locator('.sale-total dd')
  await discount.fill('3')
  await expect(total).toHaveText(/R\$\s*22,00/)

  for (const area of ['Caixa', 'Estoque']) {
    await openArea(page, area)
    await openArea(page, 'Vendas')
    await expect(quantity).toHaveValue('2')
    await expect(discount).toHaveValue('3')
    await expect(total).toHaveText(/R\$\s*22,00/)
  }

  const newSale = page.getByRole('button', { name: 'Nova venda' })
  const dialog = page.getByRole('dialog', { name: 'Descartar alterações da venda?' })
  await newSale.press('Enter')
  const continueSale = dialog.getByRole('button', { name: 'Continuar venda' })
  await expect(continueSale).toBeFocused()
  await continueSale.press('Enter')
  await expect(dialog).toBeHidden()
  await expect(newSale).toBeFocused()
  await expect(total).toHaveText(/R\$\s*22,00/)

  await openArea(page, 'Visão geral')
  await page.getByRole('link', { name: 'Nova venda', exact: true }).click()
  await dialog.getByRole('button', { name: 'Descartar e iniciar nova venda' }).click()
  await expect(quantity).toHaveCount(0)
  await expect(discount).toHaveValue('0')
  await expect(total).toHaveText(/R\$\s*0,00/)
  await newSale.click()
  await expect(dialog).toBeHidden()
})

for (const width of [320, 390]) {
  test('UX 02 mantém preço, saldo e ação juntos em ' + width + ' px', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, viewport: { width, height: 844 }, hasTouch: true })
    try {
      await signInAdmin(page)
      const product = await createBrowserProduct(page, 'Café Aurora 250 g para a consulta no celular')
      await openBrowserStock(page, product.id, 7)
      await openArea(page, 'Vendas')
      await page.getByRole('searchbox', { name: 'Nome, SKU ou código de barras' }).fill(product.sku)
      await page.getByRole('button', { name: 'Buscar', exact: true }).click()
      const result = page.getByRole('list', { name: 'Resultados da busca' }).getByRole('listitem')
      const add = result.getByRole('button', { name: 'Adicionar ' + product.name + ' (' + product.sku + ') à venda' })
      await expect(result.getByText(product.name, { exact: true })).toBeVisible()
      await expect(result.getByText('7 UN', { exact: true })).toBeVisible()
      await expect(result.getByText(/R\$\s*12,50/)).toBeVisible()
      await expect(add).toBeInViewport()
      expect(await result.evaluate((entry) =>
        entry.scrollWidth <= entry.clientWidth && document.documentElement.scrollWidth === innerWidth)).toBe(true)
      await add.tap()
      await expect(page.getByRole('spinbutton', { name: 'Quantidade de ' + product.sku })).toHaveValue('1')
      await expect(page.locator('.sale-total dd')).toHaveText(/R\$\s*12,50/)
      await add.press('Enter')
      await expect(page.getByRole('spinbutton', { name: 'Quantidade de ' + product.sku })).toHaveValue('2')
      await expect(page.locator('.sale-total dd')).toHaveText(/R\$\s*25,00/)
    } finally {
      await page.close()
    }
  })
}

test('UX 03 volta ao topo e foca o novo título com teclado e mouse', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await signInAdmin(page)
  await Promise.all(Array.from({ length: 11 }, (_, index) =>
    createBrowserProduct(page, 'Produto fictício de navegação ' + (index + 1))))

  const stock = page.getByRole('navigation', { name: 'Áreas do ERP' }).getByRole('link', { name: 'Estoque', exact: true })
  const title = page.getByRole('heading', { name: 'Estoque', exact: true })
  async function scrollSales() {
    await openArea(page, 'Vendas')
    await expect(page.getByRole('list', { name: 'Resultados da busca' })).toBeVisible()
    await page.evaluate(() => scrollTo(0, 250))
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200)
  }

  await scrollSales()
  let release
  const waitForProducts = new Promise((resolve) => { release = resolve })
  const stockProducts = /\/api\/products\?page=1&/
  await page.route(stockProducts, async (route) => {
    await waitForProducts
    await route.continue()
  })
  try {
    await stock.press('Enter')
    await expect(title).toBeFocused()
    await expect(title).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => scrollY)).toBe(0)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('combobox', { name: 'Produto', exact: true })).toBeFocused()
  } finally {
    release()
  }
  await expect(page.getByRole('combobox', { name: 'Produto', exact: true })).toHaveAttribute('aria-busy', 'false')
  await page.unroute(stockProducts)

  await scrollSales()
  await stock.click()
  await expect(title).toBeFocused()
  await expect(title).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => scrollY)).toBe(0)
})

test('UX 04 retoma o rascunho pelo link e pelo histórico do navegador', async ({ page, browser, baseURL }) => {
  await signInAdmin(page)
  const product = await createBrowserProduct(page, 'Café para retomar depois do caixa')
  const credentials = await createBrowserUser(page, 'gerente')
  const manager = await browser.newPage({ baseURL })
  try {
    await signIn(manager, credentials.email, credentials.password)
    await openArea(manager, 'Vendas')
    await addProductToSale(manager, product.sku, 2)
    await manager.getByLabel('Desconto (R$)').fill('3')
    const request = manager.waitForResponse((response) =>
      response.url().includes('/api/sales/') && response.request().method() === 'PUT')
    await manager.getByRole('button', { name: 'Salvar rascunho' }).click()
    const draft = await (await request).json()
    const goToCash = manager.getByRole('link', { name: 'Ir para o caixa' })
    const returnToSale = manager.getByRole('link', { name: 'Voltar à venda' })
    async function verifyDraft() {
      await expect(manager.getByRole('spinbutton', { name: 'Quantidade de ' + product.sku })).toHaveValue('2')
      await expect(manager.getByLabel('Desconto (R$)')).toHaveValue('3')
      await expect(manager.locator('.sale-total dd')).toHaveText(/R\$\s*22,00/)
    }

    await goToCash.click()
    await expect(returnToSale).toHaveAttribute('href', '#vendas?venda=' + draft.id)
    await manager.reload()
    await returnToSale.click()
    await verifyDraft()
    await goToCash.click()
    await expect(returnToSale).toBeVisible()
    await manager.reload()
    await expect(returnToSale).toBeVisible()
    await manager.goBack()
    await verifyDraft()
    await expect(goToCash).toBeVisible()

    await goToCash.click()
    await manager.getByLabel('Valor de abertura (R$)').fill('100')
    await manager.getByLabel('Motivo da abertura').fill('Caixa aberto para retomar a venda')
    await manager.getByRole('button', { name: 'Abrir caixa', exact: true }).click()
    await expect(manager.getByRole('region', { name: 'Registrar movimento' })).toBeVisible()
    await returnToSale.click()
    await verifyDraft()
    await expect(manager.getByRole('button', { name: 'Confirmar em dinheiro' })).toBeEnabled()
    await expect(goToCash).toBeHidden()
  } finally {
    await manager.close()
  }
})

test('UX 05 limpa o filtro com Esc e aceita uma nova busca', async ({ page }) => {
  await signInAdmin(page)
  const barcode = 'UXB-' + randomUUID().slice(0, 8)
  const product = await createBrowserProduct(page, 'Produto da busca ' + barcode, { barcode })
  await openArea(page, 'Buscar produtos')
  const consultation = page.getByRole('region', { name: 'Consulta de produtos ativos' })
  const search = consultation.getByRole('searchbox', { name: 'Nome, SKU ou código de barras' })
  const noResults = consultation.getByText('Nenhum produto ativo encontrado.', { exact: true })
  const results = consultation.getByRole('region', { name: 'Resultados da busca' })
  await search.fill('Termo inexistente ' + randomUUID())
  await search.press('Enter')
  await expect(noResults).toBeVisible()

  let release
  const waitForResults = new Promise((resolve) => { release = resolve })
  const unfiltered = /\/api\/products\/search\?q=&/
  await page.route(unfiltered, async (route) => {
    await waitForResults
    await route.continue()
  })
  try {
    await search.press('Escape')
    await expect(search).toHaveValue('')
    await expect(noResults).toBeHidden()
    await expect(consultation.getByRole('status')).toHaveText('Buscando produtos…')
  } finally {
    release()
  }
  await expect(results).toBeVisible()
  await page.unroute(unfiltered)
  for (const term of [product.name, product.sku, barcode]) {
    await search.fill(term)
    await search.press('Enter')
    await expect(results.getByRole('row').filter({ hasText: product.sku })).toBeVisible()
  }
})

test('UX 06 explica a data inválida junto ao campo correspondente', async ({ page }) => {
  await signInAdmin(page)
  await openArea(page, 'Relatórios operacionais')
  const storeDate = (days) =>
    new Date(Date.now() + days * 86400000).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  const today = storeDate(0)
  const yesterday = storeDate(-1)
  const tomorrow = storeDate(1)
  const first = page.getByLabel('Data inicial', { exact: true })
  const last = page.getByLabel('Data final', { exact: true })
  const apply = page.getByRole('button', { name: 'Aplicar período' })
  const summary = page.getByRole('region', { name: 'Resumo do período' })
  await expect(summary).toBeVisible()
  await last.fill(yesterday)
  await apply.click()
  await expect(last).toBeFocused()
  await expect(last).toHaveAccessibleDescription('A data final deve ser igual ou posterior à data inicial')
  await expect(last).toHaveAttribute('aria-invalid', 'true')
  await last.fill(tomorrow)
  await apply.click()
  await expect(last).toHaveAccessibleDescription('A data final não pode ser futura.')
  await first.fill(tomorrow)
  await apply.click()
  await expect(first).toHaveAccessibleDescription('A data inicial não pode ser futura.')
  await first.fill(storeDate(-367))
  await last.fill(today)
  await apply.click()
  await expect(last).toHaveAccessibleDescription('Escolha um período de até 366 dias.')
  await first.fill(yesterday)
  await apply.click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(summary.locator('time').first()).toHaveAttribute('datetime', yesterday)
  await expect(summary.locator('time').last()).toHaveAttribute('datetime', today)
})

test('UX 07 destaca as ações por perfil e permite recolher o menu', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true })
  try {
    await signInAdmin(page)
    const tasks = page.getByRole('region', { name: 'Ações da loja' })
    for (const name of ['Abrir caixa', 'Nova venda', 'Consultar estoque']) {
      await expect(tasks.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 })
    }
    const menu = page.getByRole('button', { name: /^Menu/ })
    const navigation = page.getByRole('navigation', { name: 'Áreas do ERP' })
    await expect(menu).toHaveAccessibleName(/Menu.*Visão geral/)
    await expect(navigation).toBeHidden()
    await menu.tap()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await expect(navigation.getByRole('list', { name: 'Estoque e compras' })).toBeVisible()
    const overview = navigation.getByRole('link', { name: 'Visão geral', exact: true })
    await expect(overview).toHaveAttribute('aria-current', 'page')
    await overview.press('Escape')
    await expect(menu).toBeFocused()
    await expect(navigation).toBeHidden()
    await menu.press('Enter')
    await navigation.getByRole('link', { name: 'Estoque', exact: true }).tap()
    await expect(page.getByRole('heading', { name: 'Estoque', exact: true })).toBeFocused()
    await expect(menu).toHaveAccessibleName(/Menu.*Estoque/)
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await page.setViewportSize({ width: 768, height: 844 })
    await menu.tap()
    await expect(navigation.getByRole('link', { name: 'Estoque', exact: true })).toHaveAttribute('aria-current', 'page')

    for (const [role, visible] of [['caixa', ['Abrir caixa', 'Nova venda']], ['estoque', ['Consultar estoque']]]) {
      const credentials = await createBrowserUser(page, role)
      const operator = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } })
      try {
        await signIn(operator, credentials.email, credentials.password)
        const actions = operator.getByRole('region', { name: 'Ações da loja' }).getByRole('link')
        await expect(actions).toHaveText(visible.map((label) => new RegExp(label)))
      } finally {
        await operator.close()
      }
    }
  } finally {
    await page.close()
  }
})

test('UX 08 orienta a primeira compra e aponta os documentos vinculados', async ({ page }) => {
  await signInAdmin(page)
  const suppliers = '**/api/suppliers?*'
  await page.route(suppliers, (route) => route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } }))
  await openArea(page, 'Compras e fornecedores')
  await expect(page.getByRole('heading', { name: 'Compras e fornecedores', exact: true })).toBeVisible()
  const list = page.getByRole('region', { name: 'Lista de fornecedores' })
  await expect(list.getByText('Cadastre um fornecedor para começar a registrar compras.')).toBeVisible()
  await list.getByRole('button', { name: 'Novo fornecedor', exact: true }).click()
  const form = page.getByRole('region', { name: 'Cadastrar fornecedor' })
  const code = 'UX-COMPRA-' + randomUUID().slice(0, 8).toUpperCase()
  await expect(form.getByLabel('Código', { exact: true })).toBeFocused()
  await page.unroute(suppliers)
  await form.getByLabel('Código', { exact: true }).fill(code)
  await form.getByLabel('Nome do fornecedor').fill('Fornecedor do primeiro pedido')
  await form.getByRole('button', { name: 'Salvar fornecedor' }).click()
  await expect(list.getByText('Abra um fornecedor ativo para iniciar uma compra em Compras vinculadas.')).toBeVisible()
  await list.getByRole('searchbox', { name: 'Nome ou código' }).fill(code)
  await list.getByRole('button', { name: 'Buscar', exact: true }).click()
  await list.getByRole('button', { name: 'Abrir ' + code }).click()
  const purchases = page.getByRole('region', { name: 'Compras vinculadas' })
  await expect(purchases.getByLabel('Referência da compra')).toBeVisible()
  await expect(purchases.getByRole('button', { name: 'Criar rascunho de compra' })).toBeVisible()
})

test('E22 mostra prévia do catálogo e confirma o CSV pela interface', async ({ page }) => {
  await signInAdmin(page)
  await openArea(page, 'Importar catálogo')
  const sku = 'CSV-' + randomUUID().slice(0, 8).toUpperCase()
  await page.getByLabel('Arquivo CSV').setInputFiles({
    name: 'catalogo-ficticio.csv', mimeType: 'text/csv',
    buffer: Buffer.from('sku;nome;categoria;unidade;preco;codigo_barras\n' + sku + ';Café do CSV;Mercearia;UN;12,50;'),
  })
  await page.getByRole('button', { name: 'Gerar prévia' }).click()
  const preview = page.getByRole('region', { name: 'Prévia da importação' })
  await expect(preview.getByText(sku, { exact: true })).toBeVisible()
  expect((await (await page.request.get(`/api/products/search?q=${sku}`)).json()).total).toBe(0)
  await page.getByRole('button', { name: 'Confirmar importação' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Importação concluída.' })).toContainText('Novos produtos cadastrados 1.')
  expect((await (await page.request.get(`/api/products/search?q=${sku}`)).json()).total).toBe(1)
})
