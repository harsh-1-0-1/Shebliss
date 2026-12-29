import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { useInventory, useUpdateStock } from '@/hooks/useAdmin';
import type { InventoryItem } from '@/hooks/useAdmin';
import { getApiErrorDetail } from '@/lib/apiError';
import { PLACEHOLDER_IMAGE } from '@/lib/branding';
import Spinner from '@/components/ui/Spinner';
import OptimizedImage from '@/components/common/OptimizedImage';
import InventoryValueSummary from '@/components/admin/InventoryValueSummary';

function StockInput({
  value,
  threshold,
  onSave,
}: {
  value: number;
  threshold: number;
  onSave: (quantity: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState(String(value));
  const [saving, setSaving] = useState(false);
  const [synced, setSynced] = useState(value);

  if (synced !== value) {
    setSynced(value);
    setDraft(String(value));
  }

  async function commit() {
    const quantity = Number.parseInt(draft, 10);
    if (!Number.isFinite(quantity) || quantity < 0) {
      toast.error('Stock must be 0 or more');
      setDraft(String(value));
      return;
    }
    if (quantity === value) return;
    setSaving(true);
    try {
      await onSave(quantity);
    } catch {
      setDraft(String(value));
    } finally {
      setSaving(false);
    }
  }

  const tone = value === 0 ? 'border-red-300 bg-red-50' : value <= threshold ? 'border-amber-300 bg-amber-50' : 'border-gray-200';
  return (
    <input
      type="number"
      min={0}
      value={draft}
      disabled={saving}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(String(value));
      }}
      className={`w-24 border rounded-lg px-2 py-1 text-sm text-right font-semibold ${tone} disabled:opacity-50`}
      aria-label="Stock quantity"
    />
  );
}

function InventoryRow({ item, threshold }: { item: InventoryItem; threshold: number }) {
  const update = useUpdateStock();

  async function save(quantity: number, variantKey?: string) {
    try {
      await update.mutateAsync({ id: item.id, quantity, variant_key: variantKey });
      toast.success('Stock updated');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not update stock'));
      throw err;
    }
  }

  return (
    <>
      <tr className="border-b last:border-0 align-top">
        <td className="px-4 py-3">
          <div className="flex items-center gap-3">
            <OptimizedImage widths={[400]} sizes="40px" src={item.image || PLACEHOLDER_IMAGE} alt="" className="w-10 h-10 rounded-lg object-cover border bg-gray-100" />
            <div className="min-w-0">
              <p className="font-semibold text-gray-900 truncate">{item.name}</p>
              <p className="text-[11px] text-gray-400">
                {item.category ?? 'Uncategorised'}
                {!item.is_active && <span className="ml-1.5 text-red-600 font-semibold">Hidden</span>}
              </p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-xs text-gray-500">{item.variants.length ? `${item.variants.length} variants` : 'Single'}</td>
        <td className="px-4 py-3 text-right">
          {item.variants.length ? (
            <span className="text-sm font-semibold text-gray-700">{item.stock_qty}</span>
          ) : (
            <StockInput value={item.stock_qty} threshold={threshold} onSave={(q) => save(q)} />
          )}
        </td>
      </tr>
      {item.variants.map((v) => (
        <tr key={v.key} className="border-b last:border-0 bg-gray-50/50">
          <td className="pl-[4.25rem] pr-4 py-2 text-xs text-gray-700">{v.label}</td>
          <td className="px-4 py-2 text-[11px] text-gray-400">Variant</td>
          <td className="px-4 py-2 text-right">
            <StockInput value={v.stock} threshold={threshold} onSave={(q) => save(q, v.key)} />
          </td>
        </tr>
      ))}
    </>
  );
}

export default function InventoryAdminPage() {
  const [search, setSearch] = useState('');
  const [lowStock, setLowStock] = useState(false);
  const [page, setPage] = useState(1);
  const { data, isLoading, isFetching } = useInventory({ search: search.trim() || undefined, low_stock: lowStock, page });
  const threshold = data?.low_stock_threshold ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <Link to="/admin/products" className="text-xs text-gray-500 hover:text-primary inline-flex items-center gap-1 mb-1">
            <ArrowLeft size={12} /> Products
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Inventory</h1>
          <p className="text-xs text-gray-500 mt-0.5">Edit stock inline. Press Enter or click away to save.</p>
        </div>
      </div>

      <InventoryValueSummary />

      <div className="bg-white p-3 border rounded-xl flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="flex gap-1">
          <button
            onClick={() => { setLowStock(false); setPage(1); }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg ${!lowStock ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            All
          </button>
          <button
            onClick={() => { setLowStock(true); setPage(1); }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 ${lowStock ? 'bg-amber-100 text-amber-800' : 'text-gray-600 hover:bg-amber-50'}`}
          >
            <AlertTriangle size={13} /> Low stock (≤ {threshold})
          </button>
        </div>
        <div className="flex items-center gap-2 w-full md:max-w-xs">
          {isFetching && <Spinner size={14} />}
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              placeholder="Search products..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full pl-9 pr-4 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-light"
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border overflow-x-auto shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 border-b bg-gray-50">
              <th className="px-4 py-3 font-semibold text-xs">Product</th>
              <th className="px-4 py-3 font-semibold text-xs">Type</th>
              <th className="px-4 py-3 font-semibold text-xs text-right">Available</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={3}><Spinner className="py-12" /></td></tr>
            ) : !data?.items.length ? (
              <tr>
                <td colSpan={3} className="px-4 py-12 text-center text-gray-400 text-xs">
                  {lowStock ? 'Nothing is low on stock.' : 'No products found.'}
                </td>
              </tr>
            ) : (
              data.items.map((item) => <InventoryRow key={item.id} item={item} threshold={threshold} />)
            )}
          </tbody>
        </table>
      </div>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Prev</button>
          <span className="text-xs text-gray-500">Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Next</button>
        </div>
      )}
    </div>
  );
}
