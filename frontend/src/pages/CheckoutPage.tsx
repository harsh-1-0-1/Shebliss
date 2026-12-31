import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BadgeCheck, BadgePercent, Banknote, ChevronDown, ChevronUp, CreditCard, Gift, LockKeyhole, PackageCheck, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { getApiErrorDetail } from '@/lib/apiError';
import { clearDirectCheckoutSession, readDirectCheckoutSession } from '@/lib/directCheckout';
import type { Address, CheckoutDetails, CheckoutResponse } from '@/types';
import { useAddresses, useCreateAddress } from '@/hooks/useAddresses';
import { INDIAN_STATES, usePublicDeliveryAreas, usePublicPaymentOptions, usePublicReturnPolicy } from '@/hooks/useSettings';
import { computePaymentTerms } from '@/lib/paymentTerms';
import type { PaymentMethod } from '@/lib/paymentTerms';
import { fetchDiscountQuote, useDiscountQuote } from '@/hooks/useDiscounts';
import type { DiscountLine } from '@/hooks/useDiscounts';
import { useAuthStore } from '@/store/authStore';
import { useCartStore } from '@/store/cartStore';
import { LOGO_TAGLINE, LOGO_WORDMARK } from '@/lib/branding';
import { formatSelectedOptions } from '@/lib/variantDisplay';
import { metaContents, trackMeta } from '@/lib/metaPixel';
import OptimizedImage from '@/components/common/OptimizedImage';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

const states = INDIAN_STATES;

const BLOCKED_PIN_RANGES: [number, number, string][] = [
  [180, 193, 'Jammu and Kashmir'],
  [194, 194, 'Ladakh'],
  [737, 737, 'Sikkim'],
  [780, 789, 'Assam'],
  [790, 792, 'Arunachal Pradesh'],
  [793, 794, 'Meghalaya'],
  [795, 795, 'Manipur'],
  [796, 796, 'Mizoram'],
  [797, 798, 'Nagaland'],
  [799, 799, 'Tripura'],
];

function blockedRegion(blocked: Set<string>, state: string | null | undefined, pincode: string | null | undefined): string | null {
  if (blocked.size === 0) return null;
  if (state && blocked.has(state)) return state;
  const prefix = Number((pincode ?? '').slice(0, 3));
  if ((pincode ?? '').length >= 3 && Number.isFinite(prefix)) {
    const hit = BLOCKED_PIN_RANGES.find(([low, high, region]) => blocked.has(region) && prefix >= low && prefix <= high);
    if (hit) return hit[2];
  }
  return null;
}

function notDeliverable(region: string): string {
  return `Sorry, we don't deliver to ${region} yet.`;
}

const STATE_ALIASES: Record<string, string> = {
  chattisgarh: 'Chhattisgarh',
  orissa: 'Odisha',
  pondicherry: 'Puducherry',
  'new delhi': 'Delhi',
  'nct of delhi': 'Delhi',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
};

function matchState(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ').replace(/&/g, 'and');
  return STATE_ALIASES[key] ?? states.find((s) => s.toLowerCase() === key) ?? null;
}

function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

const PHONE_RE = /^[6-9]\d{9}$/;
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

type PincodeLookup = { pincode: string; checked: boolean; found: boolean; serviceable?: boolean; city?: string | null; state?: string | null };

const ADDRESS_TYPES: { value: AddressFormState['addressType']; label: string }[] = [
  { value: 'home', label: 'Home' },
  { value: 'work', label: 'Work' },
  { value: 'other', label: 'Other' },
];

function money(value: number) {
  return `₹${value.toFixed(2)}`;
}

function loadRazorpayScript() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function Field({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="sr-only">{label}</span>
      {children}
    </label>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-xs text-red-600">{message}</p>;
}

function inputClass(hasError?: boolean) {
  return `h-11 w-full border bg-white px-3.5 text-sm outline-none transition placeholder:text-[#767676] focus:ring-2 ${
    hasError ? 'border-red-400 focus:border-red-400 focus:ring-red-100' : 'border-[#EFECE6] focus:border-[#C6A15E] focus:ring-[#C6A15E]/15'
  }`;
}

type PaymentSummary = {
  discount: number;
  discountLabel: string;
  advance: number;
};

function PaymentLines({ payment }: { payment: PaymentSummary }) {
  if (payment.discount <= 0) return null;
  return (
    <div className="flex justify-between text-emerald-700"><span>{payment.discountLabel}</span><span>-{money(payment.discount)}</span></div>
  );
}

function AdvanceLines({ payment, total }: { payment: PaymentSummary; total: number }) {
  if (payment.advance <= 0) return null;
  return (
    <div className="space-y-1 rounded-lg bg-white/70 p-2.5 text-xs">
      <div className="flex justify-between font-semibold text-gray-900"><span>Pay now (online advance)</span><span>{money(payment.advance)}</span></div>
      <div className="flex justify-between text-gray-600"><span>Pay on delivery (cash)</span><span>{money(Math.max(total - payment.advance, 0))}</span></div>
    </div>
  );
}

function optionSummary(item: CheckoutItem) {
  if (!item.selected_options) return null;
  return formatSelectedOptions(item.selected_options, item.product.variants) || null;
}

type CheckoutItem = {
  id?: number;
  product_id: number;
  quantity: number;
  selected_options: import('@/types').SelectedOptions;
  product: import('@/types').CartItemProduct;
  unit_price: number;
  line_total: number;
  resolved_image_url: string;
};

type AddressFormState = {
  contact: string;
  newsletter: boolean;
  country: string;
  firstName: string;
  lastName: string;
  address: string;
  apartment: string;
  landmark: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  altPhone: string;
  addressType: 'home' | 'work' | 'other';
  saveInfo: boolean;
  whatsappUpdates: boolean;
  isGift: boolean;
  giftMessage: string;
  hidePrices: boolean;
  deliveryNote: string;
  wantGst: boolean;
  gstin: string;
  businessName: string;
};

const emptyForm: AddressFormState = {
  contact: '',
  newsletter: false,
  country: 'India',
  firstName: '',
  lastName: '',
  address: '',
  apartment: '',
  landmark: '',
  city: '',
  state: '',
  pincode: '',
  phone: '',
  altPhone: '',
  addressType: 'home',
  saveInfo: false,
  whatsappUpdates: true,
  isGift: false,
  giftMessage: '',
  hidePrices: true,
  deliveryNote: '',
  wantGst: false,
  gstin: '',
  businessName: '',
};

function addressSummary(a: Address): string {
  return [a.line1, a.line2, a.landmark, `${a.city}, ${a.state} ${a.pincode}`].filter(Boolean).join(', ');
}

function OrderSummary({
  items,
  subtotal,
  shipping,
  total,
  discount,
  discountLines,
  couponCode,
  couponInput,
  couponApplying,
  onCouponInputChange,
  onApplyCoupon,
  onRemoveCoupon,
  payment,
  mobileOpen,
  setMobileOpen,
}: {
  items: CheckoutItem[];
  subtotal: number;
  shipping: number;
  total: number;
  discount: number;
  discountLines: DiscountLine[];
  couponCode: string | null;
  couponInput: string;
  couponApplying: boolean;
  onCouponInputChange: (value: string) => void;
  onApplyCoupon: () => void;
  onRemoveCoupon: () => void;
  payment: PaymentSummary;
  mobileOpen: boolean;
  setMobileOpen: (value: boolean) => void;
}) {
  const body = (
    <div className="space-y-4">
      <div className="space-y-3">
        {items.map((item) => (
          <div key={`${item.product_id}-${JSON.stringify(item.selected_options)}`} className="flex gap-3 items-center">
            <div className="relative h-12 w-12 shrink-0 rounded-lg border border-gray-200 bg-white">
              <OptimizedImage src={item.resolved_image_url || item.product.images?.[0] || ''} widths={[400]} sizes="48px" alt={item.product.name} className="h-full w-full rounded-lg object-cover" />
              <span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-gray-950 text-[11px] font-bold text-white">{item.quantity}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-gray-950 truncate">{item.product.name}</p>
              {optionSummary(item) && <p className="mt-0.5 text-[11px] text-gray-500 truncate">{optionSummary(item)}</p>}
            </div>
            <p className="text-xs font-semibold text-gray-950">{money(item.line_total)}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        {couponCode ? (
          <div className="flex h-11 flex-1 items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3">
            <span className="text-xs font-bold text-emerald-700">{couponCode} · -{money(discount)}</span>
            <button type="button" onClick={onRemoveCoupon} className="text-xs font-semibold text-emerald-700 hover:underline">Remove</button>
          </div>
        ) : (
          <>
            <input className={inputClass()} placeholder="Discount code or gift card" value={couponInput} onChange={(e) => onCouponInputChange(e.target.value)} />
            <button onClick={onApplyCoupon} disabled={couponApplying} className="h-11 rounded-lg border border-gray-200 bg-[#f8f4ec] px-4 text-xs sm:text-sm font-semibold text-gray-600 transition hover:border-primary disabled:opacity-50">
              {couponApplying ? '...' : 'Apply'}
            </button>
          </>
        )}
      </div>

      <div className="space-y-2 text-xs">
        <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
        <div className="flex justify-between"><span>Shipping</span><span className="text-right text-gray-500">{shipping === 0 ? 'Free' : money(shipping)}</span></div>
        {discountLines.filter((d) => d.amount > 0).map((d) => (
          <div key={d.coupon_id} className="flex justify-between text-emerald-700"><span>{d.automatic ? d.label : `Discount (${d.code})`}</span><span>-{money(d.amount)}</span></div>
        ))}
        <PaymentLines payment={payment} />
        <div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-900"><span>Total</span><span><span className="mr-1.5 text-[11px] font-medium text-gray-500">INR</span>{money(total)}</span></div>
        <AdvanceLines payment={payment} total={total} />
      </div>
    </div>
  );

  return (
    <div className="lg:hidden">
      <button onClick={() => setMobileOpen(!mobileOpen)} className="flex w-full items-center justify-between border-y border-gray-200 bg-gray-50 px-4 py-3.5 text-left text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-primary">Order summary {mobileOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>
        <span className="text-base font-bold text-gray-900">{money(total)}</span>
      </button>
      {mobileOpen && <div className="border-b border-gray-200 bg-[#f8f4ec] px-4 py-4">{body}</div>}
    </div>
  );
}

function DesktopSummary({ items, subtotal, shipping, total, discount, discountLines, couponCode, couponInput, couponApplying, onCouponInputChange, onApplyCoupon, onRemoveCoupon, payment }: {
  items: CheckoutItem[];
  subtotal: number;
  shipping: number;
  total: number;
  discount: number;
  discountLines: DiscountLine[];
  couponCode: string | null;
  couponInput: string;
  couponApplying: boolean;
  onCouponInputChange: (value: string) => void;
  onApplyCoupon: () => void;
  onRemoveCoupon: () => void;
  payment: PaymentSummary;
}) {
  return (
    <aside className="sticky top-0 min-h-screen border-l border-gray-200 bg-[#f8f4ec] px-4 py-6 sm:px-6 lg:pl-10 lg:pr-4 lg:py-8">
      <h2 className="mb-4 text-base font-bold text-gray-900">Order Summary</h2>
      <div className="space-y-4">
        {items.map((item) => (
          <div key={`${item.product_id}-${JSON.stringify(item.selected_options)}`} className="flex gap-3 items-center">
            <div className="relative h-12 w-12 shrink-0 rounded-lg border border-gray-200 bg-white">
              <OptimizedImage src={item.resolved_image_url || item.product.images?.[0] || ''} widths={[400]} sizes="48px" alt={item.product.name} className="h-full w-full rounded-lg object-cover" />
              <span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-gray-950 text-[11px] font-bold text-white">{item.quantity}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-gray-950 truncate">{item.product.name}</p>
              {optionSummary(item) && <p className="mt-0.5 text-[11px] text-gray-500 truncate">{optionSummary(item)}</p>}
            </div>
            <p className="text-xs font-semibold text-gray-950">{money(item.line_total)}</p>
          </div>
        ))}
        <div className="flex gap-2">
          {couponCode ? (
            <div className="flex h-11 flex-1 items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3">
              <span className="text-xs font-bold text-emerald-700">{couponCode} · -{money(discount)}</span>
              <button onClick={onRemoveCoupon} className="text-xs font-semibold text-emerald-700 hover:underline">Remove</button>
            </div>
          ) : (
            <>
              <input className={inputClass()} placeholder="Discount code or gift card" value={couponInput} onChange={(e) => onCouponInputChange(e.target.value)} />
              <button onClick={onApplyCoupon} disabled={couponApplying} className="h-11 rounded-lg border border-gray-200 bg-[#f8f4ec] px-4 text-xs sm:text-sm font-semibold text-gray-600 transition hover:border-primary disabled:opacity-50">
                {couponApplying ? '...' : 'Apply'}
              </button>
            </>
          )}
        </div>
        <div className="space-y-2 text-xs">
          <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
          <div className="flex justify-between"><span>Shipping</span><span className="text-right text-gray-500">{shipping === 0 ? 'Free' : money(shipping)}</span></div>
          {discountLines.filter((d) => d.amount > 0).map((d) => (
          <div key={d.coupon_id} className="flex justify-between text-emerald-700"><span>{d.automatic ? d.label : `Discount (${d.code})`}</span><span>-{money(d.amount)}</span></div>
        ))}
          <PaymentLines payment={payment} />
          <div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-900"><span>Total</span><span><span className="mr-1.5 text-[11px] font-medium text-gray-500">INR</span>{money(total)}</span></div>
          <AdvanceLines payment={payment} total={total} />
        </div>
      </div>
    </aside>
  );
}

function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

export default function CheckoutPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const firstInputRef = useRef<HTMLInputElement>(null);
  const orderPlacedRef = useRef(false);
  const { user, openAuthModal } = useAuthStore();
  const cart = useCartStore();
  const createAddress = useCreateAddress();

  const [form, setForm] = useState<AddressFormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [chosenMethod, setPaymentMethod] = useState<PaymentMethod>('razorpay');
  const [savedChoice, setSavedChoice] = useState<number | 'new' | null>(null);
  const [pinLookup, setPinLookup] = useState<PincodeLookup | null>(null);
  const [pinChecking, setPinChecking] = useState(false);
  const [paying, setPaying] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [couponApplying, setCouponApplying] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const policyRef = useRef<HTMLElement>(null);
  const { data: returnPolicy, isError: returnPolicyError } = usePublicReturnPolicy();
  const policyRequired = Boolean(returnPolicy?.enabled);
  const policyLoading = !returnPolicy && !returnPolicyError;

  const isBuyNow = new URLSearchParams(location.search).get('mode') === 'buy-now';
  // eslint suppression: readDirectCheckoutSession reads sessionStorage, not location.search
  // directly — but we want to re-derive when the URL changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const directSession = useMemo(() => readDirectCheckoutSession(), [location.search]);
  const items: CheckoutItem[] = isBuyNow ? directSession?.items ?? [] : cart.items;
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const { data: quote } = useDiscountQuote(items, appliedCode);
  const discountLines = quote?.discounts ?? [];
  const discount = quote?.discount_total ?? 0;
  const couponCode = quote?.code_applied ? appliedCode : null;
  const shipping = quote?.shipping ?? 0;
  const quoteTotal = quote ? quote.total : subtotal;
  const { data: paymentOptions } = usePublicPaymentOptions();
  const codAvailable = Boolean(paymentOptions?.cod_enabled);
  const paymentMethod: PaymentMethod = codAvailable ? chosenMethod : 'razorpay';
  const terms = computePaymentTerms(paymentOptions, paymentMethod, Math.max(quoteTotal - shipping, 0), shipping);
  const total = terms.total;
  const codAdvanceOn = Boolean(paymentOptions?.cod_advance_enabled);
  const codPreview = computePaymentTerms(paymentOptions, 'cod', Math.max(quoteTotal - shipping, 0), shipping);
  const prepaidPercent = paymentOptions?.prepaid_discount_percent ?? 0;
  const codDiscountPercent = codAdvanceOn ? paymentOptions?.cod_advance_discount_percent ?? 0 : 0;
  const payment: PaymentSummary = {
    discount: terms.paymentDiscount,
    discountLabel: paymentMethod === 'cod' ? `COD advance discount (${terms.discountPercent}%)` : `Prepaid discount (${terms.discountPercent}%)`,
    advance: terms.advance,
  };
  const { data: deliveryAreas } = usePublicDeliveryAreas();
  const blockedStates = useMemo(() => new Set(deliveryAreas?.blocked_states ?? []), [deliveryAreas]);
  const { data: savedAddresses = [] } = useAddresses(Boolean(user));
  const defaultSaved = savedAddresses.find((a) => a.is_default) ?? savedAddresses[0];
  const selectedSavedId = savedChoice === 'new' ? null : savedChoice ?? defaultSaved?.id ?? null;
  const selectedSaved = savedAddresses.find((a) => a.id === selectedSavedId) ?? null;
  const addressReady = selectedSaved
    ? true
    : Boolean(form.address && form.city && form.state && /^\d{6}$/.test(form.pincode) && form.phone);

  useEffect(() => {
    firstInputRef.current?.focus();
  }, []);

  const checkoutTrackedRef = useRef(false);
  useEffect(() => {
    if (checkoutTrackedRef.current || items.length === 0) return;
    checkoutTrackedRef.current = true;
    trackMeta('InitiateCheckout', { ...metaContents(items), value: subtotal });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);

  function trackPurchase(orderId: number) {
    trackMeta('Purchase', { ...metaContents(items), value: total }, `order-${orderId}`);
  }

  useEffect(() => {
    if (orderPlacedRef.current) return;
    if (isBuyNow && !directSession) navigate('/cart', { replace: true });
    if (!isBuyNow && cart.isLoaded && cart.items.length === 0) navigate('/cart', { replace: true });
  }, [cart.isLoaded, cart.items.length, directSession, isBuyNow, navigate]);

  useEffect(() => {
    if (user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((prev) => ({
        ...prev,
        contact: prev.contact || user.email,
        firstName: prev.firstName || user.full_name?.split(' ')[0] || '',
        lastName: prev.lastName || user.full_name?.split(' ').slice(1).join(' ') || '',
        phone: prev.phone || user.phone || '',
      }));
    }
  }, [user]);

  useEffect(() => {
    const pin = form.pincode.trim();
    if (!/^[1-9]\d{5}$/.test(pin)) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setPinChecking(true);
      try {
        const { data } = await api.get<PincodeLookup>(`/addresses/pincode/${pin}`);
        if (cancelled) return;
        setPinLookup(data);
        if (data.found) {
          const state = matchState(data.state);
          setForm((prev) => ({
            ...prev,
            city: data.city ? data.city : prev.city,
            state: state ?? prev.state,
          }));
          setErrors((prev) => ({ ...prev, city: '', state: '', pincode: '' }));
        }
      } catch {
        if (!cancelled) setPinLookup(null);
      } finally {
        if (!cancelled) setPinChecking(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.pincode]);

  function set(field: keyof AddressFormState, value: string | boolean) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  }

  function validate() {
    const next: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact.trim())) next.contact = 'Enter a valid email address';
    if (selectedSaved) {
      const region = blockedRegion(blockedStates, matchState(selectedSaved.state) ?? selectedSaved.state, selectedSaved.pincode);
      if (region) next.savedAddress = notDeliverable(region);
    } else {
      const region = blockedRegion(blockedStates, form.state, form.pincode.trim());
      if (region) next.pincode = notDeliverable(region);
      if (!form.firstName.trim()) next.firstName = 'Enter first name';
      if (!form.lastName.trim()) next.lastName = 'Enter last name';
      if (!form.address.trim()) next.address = 'Enter house / flat number and building';
      if (!form.city.trim()) next.city = 'Enter city';
      if (!form.state.trim()) next.state = 'Select state';
      if (!/^[1-9]\d{5}$/.test(form.pincode.trim())) next.pincode = 'Enter a valid 6 digit PIN code';
      else if (region) next.pincode = notDeliverable(region);
      else if (pinLookup && pinLookup.pincode === form.pincode.trim() && pinLookup.checked && !pinLookup.found) {
        next.pincode = 'We could not find this PIN code. Please check it';
      }
      if (!PHONE_RE.test(normalizePhone(form.phone))) next.phone = 'Enter a valid 10 digit mobile number';
      if (form.altPhone.trim() && !PHONE_RE.test(normalizePhone(form.altPhone))) next.altPhone = 'Enter a valid 10 digit mobile number';
      if (form.altPhone.trim() && normalizePhone(form.altPhone) === normalizePhone(form.phone)) next.altPhone = 'Use a different number from the main one';
    }
    if (form.wantGst && !GSTIN_RE.test(form.gstin.trim().toUpperCase())) next.gstin = 'Enter a valid 15 character GSTIN';
    if (form.wantGst && !form.businessName.trim()) next.businessName = 'Enter the registered business name';
    if (policyRequired && !policyAccepted) next.returnPolicy = 'Please read and accept the return policy to continue';
    setErrors(next);
    if (Object.keys(next).length === 1 && next.returnPolicy) {
      policyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return Object.keys(next).length === 0;
  }

  async function openRazorpay(response: CheckoutResponse) {
    const data = response.razorpay_order_data;
    if (!data) return;
    if (!(import.meta.env.VITE_RAZORPAY_KEY_ID || data.key_id) || !data.order_id) {
      toast.error('Razorpay is not configured yet. Add VITE_RAZORPAY_KEY_ID in frontend or RAZORPAY_KEY_ID in backend.');
      navigate(`/orders/${response.order_id}`);
      return;
    }
    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      toast.error('Could not load Razorpay. Please try again.');
      return;
    }
    new window.Razorpay({
      key: import.meta.env.VITE_RAZORPAY_KEY_ID || data.key_id,
      amount: data.amount,
      currency: data.currency,
      name: data.name,
      description: data.description,
      order_id: data.order_id,
      prefill: data.prefill,
      notes: data.notes,
      theme: { color: '#a34a2f' },
      handler: () => {
        orderPlacedRef.current = true;
        trackPurchase(response.order_id);
        clearDirectCheckoutSession();
        if (!isBuyNow) cart.clearLocal();
        toast.success(paymentMethod === 'cod' ? 'Advance paid. Your COD order is confirmed' : 'Payment completed');
        navigate(`/orders/${response.order_id}`);
      },
      modal: {
        ondismiss: () => toast.error(
          paymentMethod === 'cod'
            ? 'Advance not paid. Your COD order is confirmed only after the advance is paid'
            : 'Payment was cancelled',
        ),
      },
    }).open();
  }

  function completeCodOrder(orderId: number) {
    orderPlacedRef.current = true;
    trackPurchase(orderId);
    clearDirectCheckoutSession();
    if (!isBuyNow) cart.clearLocal();
    toast.success('COD order placed successfully');
    navigate(`/orders/${orderId}`);
  }

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponApplying(true);
    try {
      const data = await fetchDiscountQuote(items, code);
      if (data.code_error) {
        toast.error(data.code_error);
        return;
      }
      if (!data.code_applied) {
        toast.error(data.message || 'This code cannot be used with your current discount');
        return;
      }
      setAppliedCode(code);
      const saved = data.discounts.find((d) => d.code === code)?.amount ?? data.discount_total;
      toast.success(`Coupon "${code}" applied! You save ${money(saved)}`);
    } catch {
      toast.error('Could not validate coupon. Please try again.');
    } finally {
      setCouponApplying(false);
    }
  }

  function removeCoupon() {
    setAppliedCode(null);
    setCouponInput('');
  }

  async function handlePay(e: FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setPaying(true);
    try {
      let currentUser = user;
      if (!currentUser) {
        const email = form.contact;
        const firstName = form.firstName;
        const lastName = form.lastName;
        const fullName = `${firstName} ${lastName}`.trim();
        const phone = normalizePhone(form.phone);
        
        await useAuthStore.getState().guestCheckoutAuth(email, fullName, phone);
        currentUser = useAuthStore.getState().user;
      }

      if (form.newsletter && form.contact.trim()) {
        api.post('/newsletter/subscribe', { email: form.contact.trim(), source: 'checkout' }).catch(() => undefined);
      }

      const savedAddress = selectedSaved ?? await createAddress.mutateAsync({
        full_name: `${form.firstName} ${form.lastName}`.trim(),
        phone: normalizePhone(form.phone),
        line1: form.address.trim(),
        line2: form.apartment.trim() || null,
        landmark: form.landmark.trim() || null,
        city: form.city.trim(),
        state: form.state,
        pincode: form.pincode.trim(),
        alt_phone: form.altPhone.trim() ? normalizePhone(form.altPhone) : null,
        address_type: form.addressType,
        is_default: form.saveInfo,
      });
      const details: CheckoutDetails = {
        whatsapp_updates: form.whatsappUpdates,
        is_gift: form.isGift,
        gift_message: form.isGift ? form.giftMessage.trim() : undefined,
        hide_prices: form.isGift ? form.hidePrices : false,
        delivery_instructions: form.deliveryNote.trim() || undefined,
        gstin: form.wantGst ? form.gstin.trim().toUpperCase() : undefined,
        business_name: form.wantGst ? form.businessName.trim() : undefined,
      };

      if (isBuyNow) {
        const { data } = await api.post<CheckoutResponse>('/orders/direct-checkout', {
          address_id: savedAddress.id,
          items: items.map((item) => ({
            product_id: item.product_id,
            quantity: item.quantity,
            selected_options: item.selected_options,
          })),
          payment_method: paymentMethod,
          coupon_code: couponCode,
          accepted_return_policy: policyAccepted,
          details,
        });
        if (data.razorpay_order_data) await openRazorpay(data);
        else completeCodOrder(data.order_id);
      } else {
        const currentCartId = useCartStore.getState().cartId;
        if (!currentCartId) throw new Error('Cart not found');
        const { data } = await api.post<CheckoutResponse>('/orders/checkout', {
          address_id: savedAddress.id,
          cart_id: currentCartId,
          payment_method: paymentMethod,
          coupon_code: couponCode,
          accepted_return_policy: policyAccepted,
          details,
        });
        if (data.razorpay_order_data) await openRazorpay(data);
        else completeCodOrder(data.order_id);
      }
    } catch (err: unknown) {
      toast.error(getApiErrorDetail(err, 'Checkout failed'));
    } finally {
      setPaying(false);
    }
  }

  return (
    <div className="min-h-screen text-gray-950" style={{ backgroundColor: '#F9F8F6' }}>
      <header className="border-b border-[#EFECE6] px-4 py-4 text-center lg:py-5" style={{ backgroundColor: '#F9F8F6' }}>
        <Link to="/" className="inline-flex flex-col items-center">
          <span
            className="font-display text-2xl leading-none tracking-[0.12em] text-[#1A1A1A]"
            style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontWeight: 600, letterSpacing: '0.12em' }}
          >
            {LOGO_WORDMARK.toUpperCase()}
          </span>
          <span
            className="mt-1 text-[8px] uppercase tracking-[0.35em] text-[#767676]"
            style={{ fontFamily: "'Poppins', sans-serif" }}
          >
            {LOGO_TAGLINE}
          </span>
        </Link>
      </header>

      <OrderSummary items={items} subtotal={subtotal} shipping={shipping} total={total} discount={discount} discountLines={discountLines} couponCode={couponCode} couponInput={couponInput} couponApplying={couponApplying} onCouponInputChange={setCouponInput} onApplyCoupon={applyCoupon} onRemoveCoupon={removeCoupon} payment={payment} mobileOpen={summaryOpen} setMobileOpen={setSummaryOpen} />

      <main className="mx-auto grid max-w-5xl lg:grid-cols-[minmax(0,1fr)_400px]">
        <form onSubmit={handlePay} className="px-4 py-6 sm:px-6 lg:pl-8 lg:pr-12 lg:py-8">
          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h1 className="text-base sm:text-lg font-bold text-gray-900">Contact</h1>
              {!user && (
                <button type="button" onClick={openAuthModal} className="text-xs sm:text-sm font-medium text-primary underline hover:text-primary-light">Sign in</button>
              )}
            </div>
            <Field label="Email">
              <input ref={firstInputRef} type="email" autoComplete="email" inputMode="email" value={form.contact} onChange={(e) => set('contact', e.target.value)} className={inputClass(Boolean(errors.contact))} placeholder="Email (for your order confirmation)" />
            </Field>
            <FieldError message={errors.contact} />
            <label className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-700 select-none cursor-pointer">
              <input type="checkbox" checked={form.whatsappUpdates} onChange={(e) => set('whatsappUpdates', e.target.checked)} className="h-4 w-4 rounded accent-primary border-gray-300 text-primary" />
              Send me order and delivery updates on WhatsApp
            </label>
            <label className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-700 select-none cursor-pointer">
              <input type="checkbox" checked={form.newsletter} onChange={(e) => set('newsletter', e.target.checked)} className="h-4 w-4 rounded accent-primary border-gray-300 text-primary" />
              Email me with news and offers
            </label>
          </section>

          <section className="mt-7 space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-gray-900">Delivery</h2>
            {blockedStates.size > 0 && (
              <p className="text-xs text-gray-500">We don&apos;t deliver to {Array.from(blockedStates).join(', ')} yet.</p>
            )}
            {savedAddresses.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-gray-200">
                {savedAddresses.map((a) => (
                  <label key={a.id} className={`flex cursor-pointer items-start gap-3 border-b border-gray-200 p-3 text-sm ${selectedSavedId === a.id ? 'bg-primary/5' : 'bg-white'}`}>
                    <input type="radio" name="saved_address" checked={selectedSavedId === a.id} onChange={() => setSavedChoice(a.id)} className="mt-0.5 h-4 w-4 accent-primary" />
                    <span className="flex-1">
                      <span className="font-semibold text-gray-950">{a.full_name}</span>
                      {a.address_type && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gray-600">{a.address_type}</span>}
                      <span className="mt-0.5 block text-xs text-gray-600">{addressSummary(a)}</span>
                      <span className="block text-xs text-gray-500">{a.phone}{a.alt_phone ? ` / ${a.alt_phone}` : ''}</span>
                    </span>
                  </label>
                ))}
                {errors.savedAddress && <p className="border-b border-gray-200 bg-red-50 p-3 text-xs text-red-600">{errors.savedAddress}</p>}
                <label className={`flex cursor-pointer items-center gap-3 p-3 text-sm ${selectedSavedId === null ? 'bg-primary/5' : 'bg-white'}`}>
                  <input type="radio" name="saved_address" checked={selectedSavedId === null} onChange={() => setSavedChoice('new')} className="h-4 w-4 accent-primary" />
                  <span className="font-semibold text-gray-950">Deliver to a new address</span>
                </label>
              </div>
            )}
            {!selectedSaved && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <input autoComplete="given-name" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} className={inputClass(Boolean(errors.firstName))} placeholder="First name" />
                    <FieldError message={errors.firstName} />
                  </div>
                  <div>
                    <input autoComplete="family-name" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} className={inputClass(Boolean(errors.lastName))} placeholder="Last name" />
                    <FieldError message={errors.lastName} />
                  </div>
                </div>
                <div>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-gray-500">+91</span>
                    <input type="tel" inputMode="tel" autoComplete="tel-national" value={form.phone} onChange={(e) => set('phone', e.target.value)} className={`${inputClass(Boolean(errors.phone))} pl-12`} placeholder="Mobile number (for delivery updates)" maxLength={14} />
                  </div>
                  <FieldError message={errors.phone} />
                </div>
                <div>
                  <input inputMode="numeric" autoComplete="postal-code" value={form.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} className={inputClass(Boolean(errors.pincode))} placeholder="PIN code" maxLength={6} />
                  {errors.pincode ? (
                    <FieldError message={errors.pincode} />
                  ) : pinChecking ? (
                    <p className="mt-1 text-xs text-gray-500">Checking PIN code...</p>
                  ) : pinLookup && pinLookup.pincode === form.pincode && pinLookup.checked ? (
                    blockedRegion(blockedStates, matchState(pinLookup.state), form.pincode) ? (
                      <p className="mt-1 text-xs font-medium text-red-600">{notDeliverable(blockedRegion(blockedStates, matchState(pinLookup.state), form.pincode) as string)}</p>
                    ) : pinLookup.found ? (
                      <p className="mt-1 text-xs font-medium text-emerald-700">Delivering to {[pinLookup.city, pinLookup.state].filter(Boolean).join(', ')}</p>
                    ) : (
                      <p className="mt-1 text-xs text-amber-700">We could not find this PIN code. Please check it.</p>
                    )
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <input autoComplete="address-level2" value={form.city} onChange={(e) => set('city', e.target.value)} className={inputClass(Boolean(errors.city))} placeholder="City / District" />
                    <FieldError message={errors.city} />
                  </div>
                  <div>
                    <select autoComplete="address-level1" value={form.state} onChange={(e) => set('state', e.target.value)} className={inputClass(Boolean(errors.state))}>
                      <option value="">Select state</option>
                      {states.map((state) => (
                        <option key={state} value={state} disabled={blockedStates.has(state)}>
                          {blockedStates.has(state) ? `${state} (not available)` : state}
                        </option>
                      ))}
                    </select>
                    <FieldError message={errors.state} />
                  </div>
                </div>
                <div>
                  <input autoComplete="address-line1" value={form.address} onChange={(e) => set('address', e.target.value)} className={inputClass(Boolean(errors.address))} placeholder="House / Flat no., Building, Company" />
                  <FieldError message={errors.address} />
                </div>
                <input autoComplete="address-line2" value={form.apartment} onChange={(e) => set('apartment', e.target.value)} className={inputClass()} placeholder="Area, Street, Sector, Village (optional)" />
                <input value={form.landmark} onChange={(e) => set('landmark', e.target.value)} className={inputClass()} placeholder="Landmark, e.g. near Apollo Hospital (optional)" maxLength={255} />
                <div>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-gray-500">+91</span>
                    <input type="tel" inputMode="tel" value={form.altPhone} onChange={(e) => set('altPhone', e.target.value)} className={`${inputClass(Boolean(errors.altPhone))} pl-12`} placeholder="Alternate mobile number (optional)" maxLength={14} />
                  </div>
                  <FieldError message={errors.altPhone} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                  <span className="text-gray-600">Address type:</span>
                  {ADDRESS_TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => set('addressType', t.value)}
                      className={`rounded-full border px-3 py-1 font-semibold transition ${form.addressType === t.value ? 'border-primary bg-primary text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-primary'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                {user && (
                  <label className="flex items-center gap-2.5 text-xs sm:text-sm text-gray-700 select-none cursor-pointer">
                    <input type="checkbox" checked={form.saveInfo} onChange={(e) => set('saveInfo', e.target.checked)} className="h-4 w-4 rounded accent-primary border-gray-300 text-primary" />
                    Save this as my default address
                  </label>
                )}
              </>
            )}
          </section>

          <section className="mt-7 space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-gray-900">Gift &amp; order notes</h2>
            <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <label className="flex cursor-pointer items-center gap-3 p-3 text-sm">
                <input type="checkbox" checked={form.isGift} onChange={(e) => set('isGift', e.target.checked)} className="h-4 w-4 accent-primary" />
                <span className="flex-1 font-semibold text-gray-950">This order is a gift</span>
                <Gift className="h-5 w-5 text-primary" />
              </label>
              {form.isGift && (
                <div className="space-y-3 border-t border-gray-100 p-3">
                  <div>
                    <textarea value={form.giftMessage} onChange={(e) => set('giftMessage', e.target.value)} rows={3} maxLength={300} className={`${inputClass()} h-auto resize-none py-2.5`} placeholder="Gift message for the card (optional)" />
                    <p className="mt-1 text-right text-[11px] text-gray-400">{form.giftMessage.length}/300</p>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2.5 text-xs sm:text-sm text-gray-700">
                    <input type="checkbox" checked={form.hidePrices} onChange={(e) => set('hidePrices', e.target.checked)} className="h-4 w-4 accent-primary" />
                    Don&apos;t put the invoice or prices inside the package
                  </label>
                </div>
              )}
              <div className="border-t border-gray-100 p-3">
                <textarea value={form.deliveryNote} onChange={(e) => set('deliveryNote', e.target.value)} rows={2} maxLength={300} className={`${inputClass()} h-auto resize-none py-2.5`} placeholder="Delivery instructions, e.g. call before delivery, leave with security (optional)" />
              </div>
              <label className="flex cursor-pointer items-center gap-3 border-t border-gray-100 p-3 text-sm">
                <input type="checkbox" checked={form.wantGst} onChange={(e) => set('wantGst', e.target.checked)} className="h-4 w-4 accent-primary" />
                <span className="flex-1 font-semibold text-gray-950">I need a GST invoice <span className="ml-1 text-xs font-normal text-gray-500">(for business purchases)</span></span>
              </label>
              {form.wantGst && (
                <div className="grid gap-3 border-t border-gray-100 p-3 sm:grid-cols-2">
                  <div>
                    <input value={form.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase().replace(/\s/g, ''))} maxLength={15} className={inputClass(Boolean(errors.gstin))} placeholder="GSTIN" />
                    <FieldError message={errors.gstin} />
                  </div>
                  <div>
                    <input value={form.businessName} onChange={(e) => set('businessName', e.target.value)} maxLength={255} className={inputClass(Boolean(errors.businessName))} placeholder="Registered business name" />
                    <FieldError message={errors.businessName} />
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="mt-7 space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-gray-900">Shipping method</h2>
            {addressReady ? (
              <div className="overflow-hidden rounded-lg border border-primary bg-primary/5">
                <div className="flex items-center gap-3 p-3 text-sm">
                  <span className="flex-1"><span className="block font-semibold text-gray-950">Standard Delivery</span><span className="text-xs text-gray-500">3-5 Days</span></span>
                  <span className="font-semibold text-gray-950">{shipping === 0 ? 'Free' : money(shipping)}</span>
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">Enter your shipping address to view available shipping methods.</div>
            )}
          </section>

          <section className="mt-7 space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-gray-900">Payment</h2>
            <p className="text-xs sm:text-sm text-gray-500">All transactions are secure and encrypted.</p>
            <div className="overflow-hidden rounded-lg border border-gray-200">
              <label className={`flex cursor-pointer items-start gap-3 border-b border-gray-200 p-3 text-sm ${paymentMethod === 'razorpay' ? 'border-primary bg-primary/5' : 'bg-white'}`}>
                <input type="radio" name="payment_method" checked={paymentMethod === 'razorpay'} onChange={() => setPaymentMethod('razorpay')} className="mt-0.5 h-4 w-4 accent-primary" />
                <span className="flex-1 font-bold text-gray-950">
                  Razorpay Secure <span className="text-xs text-gray-500 font-normal ml-1.5">(UPI, Cards, NetBanking, Wallets)</span>
                  {prepaidPercent > 0 && (
                    <span className="mt-1 block text-xs font-semibold text-emerald-700">Pay online and save {prepaidPercent}%</span>
                  )}
                </span>
                <CreditCard className="text-primary h-5 w-5" />
              </label>
              {codAvailable && (
                <label className={`flex cursor-pointer items-start gap-3 p-3 text-sm ${paymentMethod === 'cod' ? 'border-primary bg-primary/5' : 'bg-white'}`}>
                  <input type="radio" name="payment_method" checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')} className="mt-0.5 h-4 w-4 accent-primary" />
                  <span className="flex-1 font-bold text-gray-950">
                    Cash on Delivery{' '}
                    <span className="text-xs text-gray-500 font-normal ml-1.5">
                      {codAdvanceOn && codPreview.advance > 0
                        ? `(Pay ${money(codPreview.advance)} advance online, rest on delivery)`
                        : '(Pay when your order arrives)'}
                    </span>
                    {codDiscountPercent > 0 && (
                      <span className="mt-1 block text-xs font-semibold text-emerald-700">Save {codDiscountPercent}% when you pay the advance</span>
                    )}
                  </span>
                  <Banknote className="text-primary h-5 w-5" />
                </label>
              )}
              <div className="bg-gray-50 p-4 text-center text-xs text-gray-600">
                {paymentMethod === 'razorpay'
                  ? 'You’ll be redirected to Razorpay Secure to complete your purchase.'
                  : terms.advance > 0
                    ? `Pay ${money(terms.advance)} now on Razorpay Secure to confirm your order. Pay the remaining ${money(Math.max(total - terms.advance, 0))} in cash at delivery.`
                    : 'Your order will be placed now. Payment will be collected at delivery.'}
              </div>
            </div>
          </section>

          {returnPolicy?.enabled && (
            <section ref={policyRef} className="mt-7 space-y-3">
              <h2 className="text-base sm:text-lg font-bold text-gray-900">Return policy</h2>
              <div className={`rounded-lg border p-4 ${errors.returnPolicy ? 'border-red-400' : 'border-gray-200'} bg-white`}>
                <p className="max-h-48 overflow-y-auto whitespace-pre-line text-xs sm:text-sm leading-relaxed text-gray-700">{returnPolicy.text}</p>
                {(returnPolicy.support_phone || returnPolicy.support_email) && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-primary">
                    {returnPolicy.support_phone && (
                      <a href={`https://wa.me/${whatsappNumber(returnPolicy.support_phone)}`} target="_blank" rel="noopener noreferrer" className="hover:underline">
                        WhatsApp: {returnPolicy.support_phone}
                      </a>
                    )}
                    {returnPolicy.support_email && (
                      <a href={`mailto:${returnPolicy.support_email}`} className="hover:underline">Email: {returnPolicy.support_email}</a>
                    )}
                  </div>
                )}
              </div>
              <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-800">
                <input
                  type="checkbox"
                  checked={policyAccepted}
                  onChange={(e) => {
                    setPolicyAccepted(e.target.checked);
                    if (e.target.checked) setErrors((prev) => ({ ...prev, returnPolicy: '' }));
                  }}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span>I have read and accept the return policy.</span>
              </label>
              {errors.returnPolicy && <p className="text-xs text-red-600">{errors.returnPolicy}</p>}
            </section>
          )}

          <button disabled={paying || createAddress.isPending || policyLoading} className="mt-6 h-12 w-full bg-[#1A1A1A] text-[12px] font-bold tracking-[0.16em] uppercase text-[#F9F8F6] transition hover:bg-[#2B2421] disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.99]">
            {paying || createAddress.isPending
              ? 'Processing...'
              : paymentMethod === 'cod'
                ? terms.advance > 0 ? `Pay ${money(terms.advance)} advance` : 'Place COD Order'
                : 'Pay Now'}
          </button>

          <section className="mt-8 space-y-4 border-t border-gray-100 pt-6">
            <h2 className="text-sm sm:text-base font-bold text-gray-950">10 Million+ Happy Customers Trust Us!</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                [ShieldCheck, '14-Day Replacement Guarantee', 'If an item arrives damaged, we’ll replace it.'],
                [BadgeCheck, 'Quality You Can Trust', 'Every product is checked before it ships.'],
                [PackageCheck, 'Safe Secure Packaging', 'Every order is packed with care and reaches you safely.'],
                [LockKeyhole, 'Secure Payments', 'Your transactions are always protected.'],
              ].map(([Icon, title, text]) => (
                <div key={title as string} className="flex gap-3">
                  <Icon className="h-7 w-7 shrink-0 text-primary/70 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-semibold text-gray-900">{title as string}</h3>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-gray-500">{text as string}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>


        </form>

        <div className="hidden lg:block">
          <DesktopSummary items={items} subtotal={subtotal} shipping={shipping} total={total} discount={discount} discountLines={discountLines} couponCode={couponCode} couponInput={couponInput} couponApplying={couponApplying} onCouponInputChange={setCouponInput} onApplyCoupon={applyCoupon} onRemoveCoupon={removeCoupon} payment={payment} />
        </div>
      </main>

      <button type="button" className="fixed bottom-5 left-4 z-20 hidden rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs font-semibold shadow-sm hover:border-primary transition lg:inline-flex">
        <BadgePercent size={16} className="mr-1.5" /> Add discount
      </button>
    </div>
  );
}
