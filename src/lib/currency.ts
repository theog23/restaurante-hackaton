export const CURRENCIES = [
  { code: "USD", label: "USD — Dólar estadounidense" },
  { code: "COP", label: "COP — Peso colombiano" },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]["code"];

export function formatPrice(price: number, currency: string): string {
  const locale = currency === "COP" ? "es-CO" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "COP" ? 0 : 2,
    }).format(price);
  } catch {
    return `${currency} ${price.toFixed(2)}`;
  }
}
