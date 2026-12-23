import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Inbox, Loader2, Search, Tag, User } from 'lucide-react';
import { useAdminSearch } from '@/hooks/useAdmin';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { PLACEHOLDER_IMAGE } from '@/lib/branding';
import { shortcutsForUser } from './adminNav';
import { useAuthStore } from '@/store/authStore';
import OptimizedImage from '@/components/common/OptimizedImage';

interface ResultItem {
  key: string;
  group: string;
  label: string;
  sub?: string;
  to: string;
  icon: 'page' | 'order' | 'product' | 'customer';
  image?: string | null;
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

const ICONS = { page: ArrowRight, order: Inbox, product: Tag, customer: User };

export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const debounced = useDebounced(query, 250);
  const { data, isFetching } = useAdminSearch(debounced);
  const isAdmin = useAuthStore((st) => !!st.user?.is_admin);

  useBodyScrollLock(true);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const results = useMemo<ResultItem[]>(() => {
    const term = query.trim().toLowerCase();
    const pages = shortcutsForUser(isAdmin).filter(
      (p) => !term || p.label.toLowerCase().includes(term) || p.keywords.includes(term),
    )
      .slice(0, term ? 4 : 8)
      .map<ResultItem>((p) => ({ key: `page-${p.to}`, group: 'Pages', label: p.label, to: p.to, icon: 'page' }));

    if (term.length < 2 || !data) return pages;

    const orders = data.orders.map<ResultItem>((o) => ({
      key: `order-${o.id}`,
      group: 'Orders',
      label: `#${o.id} · ${o.customer ?? 'Customer'}`,
      sub: `₹${o.total_amount} · ${o.status} · ${o.payment_status}`,
      to: `/admin/orders/${o.id}`,
      icon: 'order',
    }));
    const products = data.products.map<ResultItem>((p) => ({
      key: `product-${p.id}`,
      group: 'Products',
      label: p.name,
      sub: `₹${p.price} · ${p.stock_qty} in stock${p.is_active ? '' : ' · Hidden'}`,
      to: `/admin/products?q=${encodeURIComponent(p.name)}`,
      icon: 'product',
      image: p.image,
    }));
    const customers = data.customers.map<ResultItem>((c) => ({
      key: `customer-${c.id}`,
      group: 'Customers',
      label: c.full_name || c.email,
      sub: [c.email, c.phone].filter(Boolean).join(' · '),
      to: `/admin/customers/${c.id}`,
      icon: 'customer',
    }));
    return [...orders, ...products, ...customers, ...pages];
  }, [query, data, isAdmin]);

  const activeIndex = Math.min(cursor, Math.max(results.length - 1, 0));

  function go(item: ResultItem | undefined) {
    if (!item) return;
    onClose();
    navigate(item.to);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[activeIndex]);
    } else if (e.key === 'Escape') {
      onClose();
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-3 pt-[10vh]" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl overflow-hidden border">
        <div className="flex items-center gap-2 px-4 border-b">
          <Search size={16} className="text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            placeholder="Search orders, products, customers or pages"
            className="flex-1 py-3.5 text-sm outline-none bg-transparent"
          />
          {isFetching && <Loader2 size={15} className="animate-spin text-gray-400" />}
          <kbd className="hidden sm:inline text-[10px] text-gray-400 border rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto py-2">
          {results.length === 0 && (
            <p className="px-4 py-8 text-center text-xs text-gray-400">
              {query.trim().length >= 2 && isFetching ? 'Searching...' : 'No results'}
            </p>
          )}
          {results.map((item, i) => {
            const Icon = ICONS[item.icon];
            const header = i === 0 || results[i - 1].group !== item.group ? item.group : null;
            return (
              <div key={item.key}>
                {header && (
                  <p className="px-4 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">{header}</p>
                )}
                <button
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => go(item)}
                  className={`w-full flex items-center gap-3 px-4 py-2 text-left transition ${i === activeIndex ? 'bg-primary/10' : ''}`}
                >
                  {item.icon === 'product' ? (
                    <OptimizedImage widths={[400]} sizes="28px" src={item.image || PLACEHOLDER_IMAGE} alt="" className="w-7 h-7 rounded object-cover border bg-gray-50 shrink-0" />
                  ) : (
                    <span className="w-7 h-7 rounded bg-gray-100 flex items-center justify-center shrink-0">
                      <Icon size={14} className="text-gray-500" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block text-sm text-gray-900 truncate">{item.label}</span>
                    {item.sub && <span className="block text-[11px] text-gray-500 truncate">{item.sub}</span>}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
