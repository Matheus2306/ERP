import { useState, type FormEvent } from 'react'
import { CashConfirmation } from './CashConfirmation'
import { salePaymentLabels, type SaleConfirmation, type SalePaymentMethod } from './types'

const referencePattern = '(?!(?:[._\\-]*[0-9]){13}[0-9._\\-]*$)[A-Za-z0-9._\\-]+'

export function SalePaymentConfirmation({ busy, confirming, saleId, onConfirm }: {
  busy: boolean
  confirming: boolean
  saleId: string
  onConfirm: (payment: SaleConfirmation) => void
}) {
  const [method, setMethod] = useState<SalePaymentMethod>('cash')
  const isPix = method === 'pix'

  function submitExternalPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const reference = String(data.get('reference') ?? '').trim()
    if (isPix) {
      if (!data.has('creditConfirmed')) return
      onConfirm({ paymentMethod: 'pix', accountId: 'bank', reference, creditConfirmed: true })
    } else {
      onConfirm({ paymentMethod: 'card', reference, dueDate: String(data.get('dueDate') ?? '') })
    }
  }

  return (
    <section className="stack sale-payment" aria-label="Confirmação de pagamento">
      <label className="field"><span>Forma de pagamento</span>
        <select value={method} disabled={busy}
          onChange={(event) => setMethod(event.currentTarget.value as SalePaymentMethod)}>
          <option value="cash">{salePaymentLabels.cash}</option>
          <option value="pix">{salePaymentLabels.pix}</option>
          <option value="card">{salePaymentLabels.card}</option>
        </select>
      </label>
      {method === 'cash' ? (
        <CashConfirmation busy={busy} confirming={confirming} saleId={saleId}
          onConfirm={(cashSessionId) => onConfirm({ paymentMethod: 'cash', cashSessionId })} />
      ) : (
        <form key={method} className="stack" onSubmit={submitExternalPayment}>
          <label className="field">
            <span>{isPix ? 'Referência do Pix' : 'Referência de autorização ou NSU'}</span>
            <input name="reference" type="text" required disabled={busy} maxLength={80} pattern={referencePattern}
              autoComplete="off" spellCheck={false} aria-describedby="sale-payment-reference-limit" />
          </label>
          <p id="sale-payment-reference-limit" className="muted sale-payment-hint">
            Use letras, números, ponto, hífen ou sublinhado em uma referência operacional.
          </p>
          {isPix ? (
            <label className="sale-payment-credit">
              <input name="creditConfirmed" type="checkbox" required disabled={busy} />
              Confirmei o crédito na conta bancária
            </label>
          ) : (
            <label className="field"><span>Vencimento do recebível</span>
              <input name="dueDate" type="date" required disabled={busy} />
            </label>
          )}
          <div>
            <button type="submit" className="button" disabled={busy}>
              {confirming ? 'Confirmando…' : isPix ? 'Confirmar Pix externo' : 'Confirmar cartão'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
