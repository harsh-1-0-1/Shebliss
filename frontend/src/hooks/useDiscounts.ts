import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';

export interface DiscountLine {
  coupon_id: number;
  label: string;
  code: string | null;
  amount: number;
  free_shipping: boolean;
  automatic: boolean;
}

export interface DiscountQuote {
  subtotal: number;
  discounts: DiscountLine[];
  discount_total: number;
  free_shipping: boolean;
  shipping: number;
  free_shipping_threshold: number;
  total: number;
  code_applied: boolean;
  code_error: string | null;
  message: string | null;
}

export interface QuoteItem {
  product_id: number;
  quantity: number;
  selected_options?: unknown;
}

export async function fetchDiscountQuote(items: QuoteItem[], couponCode: string | null = null) {
  const { data } = await api.post<DiscountQuote>('/coupons/quote', {
    items: items.map((i) => ({ product_id: i.product_id, quantity: i.quantity, selected_options: i.selected_options ?? null })),
    coupon_code: couponCode,
  });
  return data;
}

export function useDiscountQuote(items: QuoteItem[], couponCode: string | null = null) {
  const key = items.map((i) => [i.product_id, i.quantity, JSON.stringify(i.selected_options ?? null)]);
  return useQuery({
    queryKey: ['discount-quote', key, couponCode],
    queryFn: () => fetchDiscountQuote(items, couponCode),
    enabled: items.length > 0,
    staleTime: 30 * 1000,
    placeholderData: (prev) => prev,
  });
}
