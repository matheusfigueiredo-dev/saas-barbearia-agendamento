export type ServicePriceType = 'fixed' | 'from'

export function normalizePriceType(value: unknown): ServicePriceType {
  if (value === true) return 'from'
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase()
    if (norm === 'from' || norm === 'starting' || norm === 'starting_from' || norm === 'a_partir_de' || norm === 'a partir de') {
      return 'from'
    }
  }
  return 'fixed'
}

export function formatServicePrice(price: number, priceType?: ServicePriceType | null): string {
  const formatted = `R$ ${Number(price || 0).toFixed(2)}`
  return priceType === 'from' ? `A partir de ${formatted}` : formatted
}

export function hasStartingPrice(items?: Array<{ priceType?: ServicePriceType | null; price_type?: unknown }> | null): boolean {
  if (!Array.isArray(items) || items.length === 0) return false
  return items.some((item) => normalizePriceType(item?.priceType ?? item?.price_type) === 'from')
}

export function formatTotalPrice(
  totalPrice: number,
  items?: Array<{ priceType?: ServicePriceType | null; price_type?: unknown }> | null
): string {
  return formatServicePrice(totalPrice, hasStartingPrice(items) ? 'from' : 'fixed')
}

export function getPriceTypeLabel(priceType?: ServicePriceType | null): string {
  return priceType === 'from' ? 'A partir de' : 'Preço fixo'
}
