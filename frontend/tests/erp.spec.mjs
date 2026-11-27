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
  await page.getByRole('button', { name: `Adicionar ${sku} à venda` }).click()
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
