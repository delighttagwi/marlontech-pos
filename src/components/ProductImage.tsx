import { useShop } from '../context/shop'
import type { Product } from '../lib/types'
import { Icon } from './Icon'

export function ProductImage({ product }: { product?: Product }) {
  const { images } = useShop()
  const url = product?.image_path ? images[product.image_path] : undefined
  return <div className="thumb">{url ? <img src={url} alt="" /> : <Icon name="box" />}</div>
}
