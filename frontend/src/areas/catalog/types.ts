export type Product = {
  id: string
  sku: string
  name: string
  category: string
  unit: 'UN'
  price: number
  barcode: string | null
  active: boolean
  onHand: number
}

export type ProductPage = {
  items: Product[]
  total: number
  page: number
  pageSize: number
}
