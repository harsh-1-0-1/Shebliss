import type { PublicPaymentOptions } from '@/hooks/useSettings';

export type PaymentMethod = 'razorpay' | 'cod';

export interface PaymentTerms {
  paymentDiscount: number;
  total: number;
  advance: number;
  discountPercent: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computePaymentTerms(
  options: PublicPaymentOptions | undefined,
  method: PaymentMethod,
  discountedSubtotal: number,
  shipping: number,
): PaymentTerms {
  const advanceRequired = method === 'cod' && Boolean(options?.cod_advance_enabled);
  const rawPercent = method === 'cod'
    ? (advanceRequired ? options?.cod_advance_discount_percent ?? 0 : 0)
    : options?.prepaid_discount_percent ?? 0;
  const percent = Math.min(Math.max(rawPercent, 0), 100);
  const paymentDiscount = round2((discountedSubtotal * percent) / 100);
  const total = round2(Math.max(discountedSubtotal - paymentDiscount, 0) + shipping);

  let advance = 0;
  if (advanceRequired && total > 0 && options) {
    const threshold = Math.max(options.cod_advance_threshold || 0, 0);
    const value = Math.max(options.cod_advance_value || 0, 0);
    const raw = threshold > 0 && total > threshold
      ? Math.max(options.cod_advance_above_amount || 0, 0)
      : options.cod_advance_type === 'fixed' ? value : (total * value) / 100;
    advance = raw > 0 ? Math.min(Math.ceil(round2(raw)), total) : 0;
  }
  return { paymentDiscount, total, advance, discountPercent: percent };
}
