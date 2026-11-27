import { PageHeader } from '../../ui'
import { ProductSearch } from './ProductSearch'

export function ProductSearchPage() {
  return (
    <div className="page">
      <PageHeader title="Buscar produtos" />
      <ProductSearch />
    </div>
  )
}
