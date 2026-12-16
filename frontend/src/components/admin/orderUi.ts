import type { Order } from '@/types';

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const ORDER_STATUS_COLORS: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800 border-amber-200',
  confirmed: 'bg-sky-100 text-sky-800 border-sky-200',
  shipped: 'bg-purple-100 text-purple-800 border-purple-200',
  delivered: 'bg-green-100 text-green-800 border-green-200',
  cancelled: 'bg-red-100 text-red-800 border-red-200',
};

export function paymentLabel(order: Order): string {
  if (order.payment_method === 'cod') {
    if (order.payment_status === 'paid') return 'COD collected';
    return 'COD pending';
  }
  return order.payment_status.replace('_', ' ');
}

export function paymentBadgeClass(order: Order): string {
  if (order.payment_status === 'paid') return 'bg-green-50 text-green-700 border-green-200';
  if (order.payment_status === 'refunded' || order.payment_status === 'partially_refunded') return 'bg-gray-100 text-gray-700 border-gray-200';
  if (order.payment_status === 'failed') return 'bg-red-50 text-red-700 border-red-200';
  if (order.payment_method === 'cod') return 'bg-orange-50 text-orange-700 border-orange-200';
  return 'bg-amber-50 text-amber-700 border-amber-200';
}

export function customerName(order: Order): string {
  return order.address?.full_name || order.user?.full_name || 'Customer';
}

export function formatMoney(n: number | null | undefined): string {
  return `₹${(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function orderSubtotal(order: Order): number {
  if (order.subtotal) return order.subtotal;
  return order.items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
}

export function shippingCharge(order: Order): number {
  if (order.shipping_amount != null) return order.shipping_amount;
  const diff = order.total_amount - (orderSubtotal(order) - (order.discount_amount ?? 0));
  return Math.max(0, Math.round(diff * 100) / 100);
}
