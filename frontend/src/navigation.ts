export function currentRoute() {
  const [page = '', query] = window.location.hash.slice(1).split('?', 2)
  const params = new URLSearchParams(query)
  const sale = params.get('venda')
  const saleId = sale && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sale) ? sale.toLowerCase() : undefined
  return { page: page || 'inicio', saleId, newSale: params.get('nova') === '1' }
}

export function saleRoute(area: 'caixa' | 'vendas', saleId: string) {
  return '#' + area + '?' + new URLSearchParams({ venda: saleId })
}
