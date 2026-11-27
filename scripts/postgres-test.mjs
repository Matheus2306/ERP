import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { setTimeout } from 'node:timers/promises'

export function postgresForTest(project, baseUrl) {
  const compose = ['compose', '-p', project]
  const port = execFileSync('docker', [...compose, 'port', 'web', '80'], { encoding: 'utf8', timeout: 10000 }).trim()
  assert.equal(port, new URL(baseUrl).host, 'a pilha de teste deve servir a mesma URL usada nos testes HTTP')
  const psql = [...compose, 'exec', '-T', 'db', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-qAt', '-U', 'erp', '-d', 'erp']
  const sql = (input) => execFileSync('docker', psql, { input, encoding: 'utf8', timeout: 10000 }).trim()

  async function holdProduct(productId) {
    assert.match(productId, /^[0-9a-f-]{36}$/i)
    const proc = spawn('docker', psql, { timeout: 15000 })
    const reader = createInterface({ input: proc.stdout })
    const finished = once(proc, 'close')
    let error = ''
    proc.stderr.on('data', (data) => { error += data })
    proc.stdin.on('error', () => { /* o código de saída do psql é verificado abaixo */ })
    const ready = new Promise((resolve, reject) => {
      reader.on('line', (line) => { if (line === 'ERP_LOCK_READY') resolve() })
      void finished.then(() => reject(new Error(`Não foi possível segurar a linha do produto. ${error}`)), reject)
    })
    proc.stdin.write(`BEGIN;
SELECT "Id" FROM products WHERE "Id" = '${productId}' FOR UPDATE;
\\echo ERP_LOCK_READY
`)
    await ready
    return async () => {
      proc.stdin.end('ROLLBACK;\n')
      const [code] = await finished
      assert.equal(code, 0, error)
    }
  }

  async function waitForProductLocks() {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const waiting = Number(sql(`SELECT COUNT(*) FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND query LIKE '%FROM products WHERE "Id" = ANY%';`))
      if (waiting === 2) return
      await setTimeout(100)
    }
    assert.fail('Os dois operadores não chegaram ao bloqueio de estoque.')
  }

  return { sql, holdProduct, waitForProductLocks }
}
