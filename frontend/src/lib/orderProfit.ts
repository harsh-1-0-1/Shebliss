import type { Order } from '@/types';

export function orderProductSales(order: Order): number {
  return Math.max(order.total_amount - (order.shipping_amount ?? 0) - (order.partial_refund_amount ?? 0), 0);
}

export function orderProfit(order: Order): number | null {
  if (order.cost_total == null || order.items_missing_cost || order.status === 'cancelled') return null;
  return Math.round((orderProductSales(order) - order.cost_total) * 100) / 100;
}
