import { useShop } from '../context/shop'
import { Icon } from './Icon'

/** Takes a product id so history rows can show the product's current photo. */
export function ProductImage({ productId }: { productId?: string }) {
  const { data, images } = useShop()
  const path = data?.products.find((p) => p.id === productId)?.image_path
  const url = path ? images[path] : undefined
  return <div className="thumb">{url ? <img src={url} alt="" /> : <Icon name="box" />}</div>
}
