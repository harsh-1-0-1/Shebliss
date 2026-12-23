export type ProfitMargin = { profit: number; margin: number };

export function calcProfitMargin(price: number | null | undefined, cost: number | null | undefined): ProfitMargin | null {
  if (price == null || cost == null || !Number.isFinite(price) || !Number.isFinite(cost) || price <= 0) return null;
  const profit = Math.round((price - cost) * 100) / 100;
  return { profit, margin: Math.round((profit / price) * 1000) / 10 };
}

export function formatInr(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
