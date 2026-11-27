import assert from 'node:assert/strict'

const baseUrl = (process.env.ERP_URL ?? 'http://127.0.0.1:8080').replace(/\/$/, '')
const cardsArg = process.argv.find((arg) => arg.startsWith('--cards='))
const chosenCards = cardsArg ? new Set(cardsArg.slice('--cards='.length).split(',')) : null
let passed = 0

async function verify(id, description, check) {
  if (chosenCards && !chosenCards.has(id)) return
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

console.log(`${passed} cartão(ões) verificado(s).`)
