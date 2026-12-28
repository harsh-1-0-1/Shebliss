import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';

export function useFreeShippingThreshold(): number | null {
  const { data } = useQuery({
    queryKey: ['free-shipping-threshold'],
    queryFn: async () => {
      const { data } = await api.post<{ free_shipping_threshold: number }>('/coupons/quote', { items: [] });
      return data.free_shipping_threshold;
    },
    staleTime: 10 * 60 * 1000,
  });
  return data ?? null;
}

export function freeShippingText(threshold: number | null): string {
  if (threshold === null) return 'Free Shipping available';
  if (threshold <= 0) return 'Free Shipping on all orders';
  return `Free Shipping on orders of ₹${threshold.toLocaleString('en-IN')}+`;
}
