import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useMonthlyProfit } from '@/hooks/useAdmin';
import type { MonthlyProfitRow } from '@/hooks/useAdmin';
import { formatInr } from '@/lib/margin';
import Spinner from '@/components/ui/Spinner';
import InventoryValueSummary from '@/components/admin/InventoryValueSummary';

const PERIODS = [6, 12, 24];

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function Row({ row, max, total = false }: { row: MonthlyProfitRow; max: number; total?: boolean }) {
  const label = total ? 'Total' : monthLabel(row.month);
  return (
    <tr className={total ? 'bg-gray-50 font-bold border-t-2' : 'border-b last:border-0'}>
      <td className="px-4 py-2.5 whitespace-nowrap">
        <div>{label}</div>
        {!total && max > 0 && (
          <div className="mt-1 h-1.5 w-28 bg-gray-100 rounded-full overflow-hidden flex">
            <div className="bg-emerald-600" style={{ width: `${(Math.max(row.profit, 0) / max) * 100}%` }} />
            <div className="bg-emerald-200" style={{ width: `${(Math.max(row.net_sales - Math.max(row.profit, 0), 0) / max) * 100}%` }} />
          </div>
        )}
      </td>
      <td className="px-4 py-2.5 text-right">{row.orders}</td>
      <td className="px-4 py-2.5 text-right">{row.items}</td>
      <td className="px-4 py-2.5 text-right">{formatInr(row.net_sales)}</td>
      <td className="px-4 py-2.5 text-right text-gray-500">{row.refunds ? `−${formatInr(row.refunds)}` : '—'}</td>
      <td className="px-4 py-2.5 text-right text-gray-500">{formatInr(row.cost_of_goods)}</td>
      <td className={`px-4 py-2.5 text-right ${row.profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{formatInr(row.profit)}</td>
      <td className="px-4 py-2.5 text-right">{row.margin_pct == null ? '—' : `${row.margin_pct}%`}</td>
      <td className="px-4 py-2.5 text-right text-gray-500">{formatInr(row.shipping)}</td>
      <td className="px-4 py-2.5 text-right">
        {row.items_missing_cost > 0 ? (
          <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle size={12} />{row.items_missing_cost}</span>
        ) : '—'}
      </td>
    </tr>
  );
}

export default function ReportsAdminPage() {
  const [months, setMonths] = useState(12);
  const { data, isLoading, isFetching } = useMonthlyProfit(months);
  const max = data ? Math.max(0, ...data.months.map((m) => m.net_sales)) : 0;
  const refundedOrders = data?.totals.refunded_orders ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Profit & stock</h1>
        <p className="text-xs text-gray-500 mt-0.5">Value of the stock in hand, and sales and profit month by month (India time).</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-gray-800">Stock in hand</h2>
        <InventoryValueSummary />
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-gray-800">Monthly sales and profit</h2>
          <div className="flex items-center gap-2">
            {isFetching && <Spinner size={14} />}
            {PERIODS.map((p) => (
              <button
                key={p}
                onClick={() => setMonths(p)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${months === p ? 'bg-primary/10 text-primary border-primary/30' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                {p} months
              </button>
            ))}
          </div>
        </div>

        {data && data.totals.items_missing_cost > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>
              {data.totals.items_missing_cost} pieces sold have no cost price, so their sales are left out of profit and margin.
              Add a cost per item to those products and the report updates.
            </span>
          </div>
        )}

        <div className="bg-white rounded-xl border overflow-x-auto shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-gray-500 border-b bg-gray-50 text-xs">
                <th className="px-4 py-3 font-semibold text-left">Month</th>
                <th className="px-4 py-3 font-semibold text-right">Orders</th>
                <th className="px-4 py-3 font-semibold text-right">Pieces</th>
                <th className="px-4 py-3 font-semibold text-right">Net sales</th>
                <th className="px-4 py-3 font-semibold text-right">Refunds</th>
                <th className="px-4 py-3 font-semibold text-right">Cost of goods</th>
                <th className="px-4 py-3 font-semibold text-right">Profit</th>
                <th className="px-4 py-3 font-semibold text-right">Margin</th>
                <th className="px-4 py-3 font-semibold text-right">Shipping charged</th>
                <th className="px-4 py-3 font-semibold text-right">No cost price</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={10}><Spinner className="py-12" /></td></tr>
              ) : data ? (
                <>
                  {data.months.map((row) => <Row key={row.month} row={row} max={max} />)}
                  <Row row={data.totals} max={max} total />
                </>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] text-gray-500 space-y-1 leading-relaxed">
          <p><b>Net sales</b>: what customers paid for products after coupons and prepaid / COD-advance discounts, minus refunds. Shipping charges are shown separately and not counted.</p>
          <p><b>Profit</b>: net sales minus cost of goods, for pieces that have a cost price. Courier, packaging, ads and payment gateway fees are not taken off. <b>Margin</b> is profit as a share of those sales.</p>
          <p>Counts orders placed in the month that are not cancelled, including COD orders not yet paid. Unpaid online orders are left out.{refundedOrders > 0 && ` ${refundedOrders} fully refunded orders are left out too.`}</p>
          <p>Cost of goods uses the cost at the time of the order. Older orders, placed before this was recorded, use the product's current cost.</p>
        </div>
      </section>
    </div>
  );
}
