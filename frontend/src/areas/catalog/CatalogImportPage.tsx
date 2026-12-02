import { useState, type FormEvent } from 'react'
import { api, errorMessage } from '../../api'
import { Notice, PageHeader } from '../../ui'
import './catalog-import.css'

const maximumFileBytes = 256 * 1024
const columns = 'sku;nome;categoria;unidade;preco;codigo_barras'
const template = '\ufeff' + columns + '\r\nEXEMPLO-001;Café de demonstração;Mercearia;UN;14,90;\r\n'
const templateUrl = 'data:text/csv;charset=utf-8,' + encodeURIComponent(template)

type RowStatus = 'valid' | 'existing' | 'error'
type PreviewRow = {
  line: number
  sku: string | null
  name: string | null
  status: RowStatus
  message: string | null
}
type Preview = {
  rows: PreviewRow[]
  validCount: number
  existingCount: number
  errorCount: number
  canConfirm: boolean
  errors: string[]
}
type PreparedImport = { id: string; csv: string; preview: Preview }
type Receipt = { id: string; createdCount: number; existingCount: number; confirmedAt: string }

const statusLabels: Record<RowStatus, string> = {
  valid: 'Válido',
  existing: 'Já cadastrado',
  error: 'Erro',
}

export function CatalogImportPage() {
  const [file, setFile] = useState<File | null>(null)
  const [prepared, setPrepared] = useState<PreparedImport | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [pending, setPending] = useState<'preview' | 'confirm' | null>(null)
  const [error, setError] = useState('')

  function selectFile(next: File | null) {
    setFile(next)
    setPrepared(null)
    setReceipt(null)
    setError('')
  }

  async function previewFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file || pending) return

    setError('')
    if (file.size > maximumFileBytes) {
      setError('Selecione um CSV de até 256 KiB.')
      return
    }

    setPending('preview')
    try {
      const bytes = await file.arrayBuffer()
      let csv: string
      try {
        csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        setError('Salve o CSV com codificação UTF-8.')
        return
      }

      const preview = await api<Preview>('/catalog-imports/preview', {
        method: 'POST',
        body: JSON.stringify({ csv }),
      })
      setPrepared({
        id: prepared?.csv === csv ? prepared.id : crypto.randomUUID(),
        csv,
        preview,
      })
      setReceipt(null)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(null)
    }
  }

  async function confirm() {
    if (!prepared?.preview.canConfirm || receipt || pending) return

    setPending('confirm')
    setError('')
    try {
      const result = await api<Receipt>('/catalog-imports/' + prepared.id, {
        method: 'PUT',
        body: JSON.stringify({ csv: prepared.csv }),
      })
      setReceipt(result)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="page">
      <PageHeader title="Importar catálogo" action={
        <a href={templateUrl} download="catalogo-modelo.csv" className="button button--secondary">Baixar modelo CSV</a>
      } />
      <section className="panel stack" aria-labelledby="catalog-import-file">
        <h2 id="catalog-import-file">Selecionar arquivo</h2>
        <form className="catalog-import-file" onSubmit={(event) => void previewFile(event)}>
          <label className="field"><span>Arquivo CSV</span>
            <input type="file" accept=".csv,text/csv" aria-describedby="catalog-import-limits"
              disabled={pending !== null} required
              onChange={(event) => selectFile(event.currentTarget.files?.[0] ?? null)} />
          </label>
          <button className="button" type="submit" disabled={!file || pending !== null || receipt !== null}>
            {pending === 'preview' ? 'Gerando prévia…' : 'Gerar prévia'}
          </button>
        </form>
        <p className="muted" id="catalog-import-limits">CSV em UTF-8 com até 1.000 produtos e 256 KiB.</p>
        <details className="catalog-import-format">
          <summary>Formato do arquivo</summary>
          <code>{columns}</code>
          <p>Use UN ou deixe a unidade em branco. O código de barras é opcional.</p>
          <p>Informe o preço com vírgula ou ponto decimal e até duas casas. Use aspas ao redor de valores que contêm o separador.</p>
        </details>
      </section>
      {error && <Notice tone="error">{error}</Notice>}
      {receipt && (
        <Notice tone="success">
          Importação concluída. Novos produtos cadastrados {receipt.createdCount}. Produtos já cadastrados {receipt.existingCount}.
        </Notice>
      )}
      {prepared && (
        <section className="panel stack" aria-labelledby="catalog-import-preview">
          <div className="panel-header">
            <div>
              <h2 id="catalog-import-preview">Prévia da importação</h2>
              <p className="muted">
                Novos {prepared.preview.validCount} · Já cadastrados {prepared.preview.existingCount} · Erros {prepared.preview.errorCount}
              </p>
            </div>
            <button type="button" className="button"
              disabled={!prepared.preview.canConfirm || pending !== null || receipt !== null} onClick={() => void confirm()}>
              {pending === 'confirm' ? 'Confirmando…' : 'Confirmar importação'}
            </button>
          </div>
          {prepared.preview.errors.map((message) => <Notice key={message} tone="error">{message}</Notice>)}
          {prepared.preview.errorCount > 0 && (
            <Notice tone="error">Corrija as linhas em erro no CSV e selecione o arquivo atualizado.</Notice>
          )}
          {prepared.preview.rows.length > 0 && (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Linhas do CSV">
              <table aria-labelledby="catalog-import-preview">
                <thead><tr>
                  <th scope="col">Linha</th><th scope="col">SKU</th><th scope="col">Produto</th><th scope="col">Resultado</th>
                </tr></thead>
                <tbody>{prepared.preview.rows.map((row) => (
                  <tr key={row.line}>
                    <td>{row.line}</td><td>{row.sku || '—'}</td><td>{row.name || '—'}</td>
                    <td>
                      <span className={'badge catalog-import-' + row.status}>{statusLabels[row.status]}</span>
                      {row.message && <span className="catalog-import-detail">{row.message}</span>}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
