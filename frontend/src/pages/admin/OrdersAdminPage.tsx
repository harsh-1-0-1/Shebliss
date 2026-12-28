import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Loader2, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { downloadOrdersCsv, useAdminOrders, type AdminOrderFilters } from '@/hooks/useAdmin';
import type { Order } from '@/types';
import { orderProfit } from '@/lib/orderProfit';
import {
  ORDER_STATUS_COLORS,
  customerName,
  formatMoney,
  paymentBadgeClass,
  paymentLabel,
} from '@/components/admin/orderUi';

const TABS: { key: string; label: string }[] = [
  { key: '', label: 'All' },
  { key: 'to_fulfil', label: 'To fulfil' },
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'archived', label: 'Archived' },
];

const PAYMENT_FILTERS: { value: string; label: string; filters: Partial<AdminOrderFilters> }[] = [
  { value: '', label: 'Any payment', filters: {} },
  { value: 'online_paid', label: 'Paid online', filters: { payment_method: 'razorpay', payment_status: 'paid' } },
  { value: 'cod_pending', label: 'COD to collect', filters: { payment_method: 'cod', payment_status: 'pending' } },
  { value: 'cod_paid', label: 'COD collected', filters: { payment_method: 'cod', payment_status: 'paid' } },
  { value: 'refunded', label: 'Refunded', filters: { payment_status: 'refunded' } },
  { value: 'partially_refunded', label: 'Partly refunded', filters: { payment_status: 'partially_refunded' } },
];

export default function OrdersAdminPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const legacyOrderId = Number(searchParams.get('order')) || null;
  const [status, setStatus] = useState(() => searchParams.get('status') ?? '');
  const [search, setSearch] = useState('');
  const [payment, setPayment] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const archived = status === 'archived';
  const filters: AdminOrderFilters = {
    status: archived ? undefined : status || undefined,
    archived: archived || undefined,
    search: search.trim() || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    ...(PAYMENT_FILTERS.find((p) => p.value === payment)?.filters ?? {}),
  };
  const { data, isLoading } = useAdminOrders(filters, page);

  if (legacyOrderId) return <Navigate to={`/admin/orders/${legacyOrderId}`} replace />;

  const hasFilters = !!(search || payment || dateFrom || dateTo);

  async function handleExport() {
    setExporting(true);
    try {
      await downloadOrdersCsv(filters);
    } catch {
      toast.error('Export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  }

  function resetFilters() {
    setSearch('');
    setPayment('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  const open = (o: Order) => navigate(`/admin/orders/${o.id}`);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Orders</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            {data ? `${data.total} order${data.total === 1 ? '' : 's'}` : 'Loading'}
            {' · '}
            <Link to="/admin/abandoned-checkouts" className="text-primary hover:underline">Abandoned checkouts</Link>
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="px-4 py-2 border bg-white hover:bg-gray-50 text-sm rounded-lg font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Export CSV
        </button>
      </div>

      <div className="bg-white border rounded-xl shadow-sm">
        <div className="flex gap-1 overflow-x-auto px-2 pt-2 border-b">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => { setStatus(t.key); setPage(1); }}
              className={`px-3.5 py-2 text-xs font-semibold whitespace-nowrap border-b-2 -mb-px transition ${
                status === t.key ? 'border-primary text-primary' : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-3 flex flex-col lg:flex-row gap-2 lg:items-center">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search order #, customer, phone, email or tracking number"
              className="w-full pl-9 pr-3 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-light"
            />
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={payment}
              onChange={(e) => { setPayment(e.target.value); setPage(1); }}
              className="px-2.5 py-2 text-xs border rounded-lg bg-white"
            >
              {PAYMENT_FILTERS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
            <label className="flex items-center gap-1 text-[11px] text-gray-500">
              From
              <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="px-2 py-1.5 text-xs border rounded-lg" />
            </label>
            <label className="flex items-center gap-1 text-[11px] text-gray-500">
              To
              <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="px-2 py-1.5 text-xs border rounded-lg" />
            </label>
            {hasFilters && (
              <button onClick={resetFilters} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 px-2 py-1.5">
                <X size={13} /> Clear
              </button>
            )}
          </div>
        </div>

        <div className="hidden sm:block overflow-x-auto border-t">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500 border-b bg-gray-50">
                <th className="px-4 py-3 font-semibold text-xs">Order</th>
                <th className="px-4 py-3 font-semibold text-xs">Date</th>
                <th className="px-4 py-3 font-semibold text-xs">Customer</th>
                <th className="px-4 py-3 font-semibold text-xs">Total</th>
                <th className="px-4 py-3 font-semibold text-xs">Cost</th>
                <th className="px-4 py-3 font-semibold text-xs">Profit</th>
                <th className="px-4 py-3 font-semibold text-xs">Payment</th>
                <th className="px-4 py-3 font-semibold text-xs">Status</th>
                <th className="px-4 py-3 font-semibold text-xs">Items</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={9} className="px-4 py-12 text-center text-gray-400">Loading orders...</td></tr>
              ) : !data?.items.length ? (
                <tr><td colSpan={9} className="px-4 py-12 text-center text-gray-400">No orders match these filters.</td></tr>
              ) : (
                data.items.map((o) => (
                  <tr key={o.id} onClick={() => open(o)} className="border-b last:border-0 hover:bg-gray-50 cursor-pointer">
                    <td className="px-4 py-3 font-semibold text-gray-900">#{o.id}</td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                      {new Date(o.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-gray-800">{customerName(o)}</span>
                      {o.address?.city && <span className="block text-[11px] text-gray-400">{o.address.city}</span>}
                    </td>
                    <td className="px-4 py-3 font-semibold text-gray-900">{formatMoney(o.total_amount)}</td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {o.cost_total != null ? formatMoney(o.cost_total) : '—'}
                      {!!o.items_missing_cost && <span className="block text-[10px] text-amber-700">{o.items_missing_cost} without cost</span>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {(() => {
                        const profit = orderProfit(o);
                        return profit == null ? <span className="text-gray-400">—</span> : (
                          <span className={profit < 0 ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>{formatMoney(profit)}</span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${paymentBadgeClass(o)}`}>{paymentLabel(o)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${ORDER_STATUS_COLORS[o.status] ?? 'bg-gray-100'}`}>{o.status}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500">{o.items.reduce((n, i) => n + i.quantity, 0)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="sm:hidden border-t divide-y">
          {isLoading ? (
            <p className="text-center text-gray-400 py-8 text-sm">Loading orders...</p>
          ) : !data?.items.length ? (
            <p className="text-center text-gray-400 py-8 text-sm">No orders match these filters.</p>
          ) : (
            data.items.map((o) => (
              <button key={o.id} onClick={() => open(o)} className="w-full p-3 text-left">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-sm font-semibold text-gray-900">#{o.id}</span>
                    <p className="text-xs text-gray-700 mt-0.5">{customerName(o)}</p>
                  </div>
                  <span className="text-sm font-bold text-gray-900">{formatMoney(o.total_amount)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize ${ORDER_STATUS_COLORS[o.status] ?? 'bg-gray-100'}`}>{o.status}</span>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize ${paymentBadgeClass(o)}`}>{paymentLabel(o)}</span>
                  <span className="text-[10px] text-gray-400 ml-auto">{new Date(o.created_at).toLocaleDateString('en-IN')}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Prev</button>
          <span className="text-xs text-gray-500 font-medium">Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Next</button>
        </div>
      )}
    </div>
  );
}
