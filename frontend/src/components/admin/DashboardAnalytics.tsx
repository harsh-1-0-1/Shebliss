import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useAdminDashboard } from '@/hooks/useAdmin';
import type { AdminDashboard, DashboardMetric, DashboardRange } from '@/hooks/useAdmin';
import { formatMoney } from '@/components/admin/orderUi';
import Spinner from '@/components/ui/Spinner';
import OptimizedImage from '@/components/common/OptimizedImage';

const RANGES: { value: DashboardRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'custom', label: 'Custom' },
];

const METRICS: { key: keyof AdminDashboard['metrics']; label: string; money?: boolean }[] = [
  { key: 'revenue', label: 'Revenue', money: true },
  { key: 'orders', label: 'Orders' },
  { key: 'average_order_value', label: 'Avg. order value', money: true },
  { key: 'items_sold', label: 'Items sold' },
  { key: 'new_customers', label: 'New customers' },
];

function formatDay(iso: string, withYear = false): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

function formatValue(n: number, money?: boolean): string {
  return money ? formatMoney(n) : n.toLocaleString('en-IN');
}

function Change({ metric }: { metric: DashboardMetric }) {
  if (metric.change_pct === null) {
    return <span className="text-[11px] text-gray-400">No data for previous period</span>;
  }
  const up = metric.change_pct > 0;
  const down = metric.change_pct < 0;
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  const color = up ? 'text-green-700 bg-green-50' : down ? 'text-red-700 bg-red-50' : 'text-gray-600 bg-gray-100';
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded ${color}`}>
      <Icon size={12} />
      {Math.abs(metric.change_pct)}%
    </span>
  );
}

function RevenueChart({ series }: { series: AdminDashboard['series'] }) {
  const max = Math.max(...series.map((d) => d.revenue), 0);
  const ticks = series.length > 2 ? [series[0], series[Math.floor(series.length / 2)], series[series.length - 1]] : series;
  return (
    <div>
      <div className="h-40 flex items-end gap-px sm:gap-0.5">
        {series.map((d) => (
          <div
            key={d.date}
            title={`${formatDay(d.date, true)}: ${formatMoney(d.revenue)} · ${d.orders} orders`}
            className="flex-1 h-full flex items-end group"
          >
            <div
              className="w-full rounded-t bg-[#0e4d3a]/80 group-hover:bg-[#0e4d3a] transition-colors"
              style={{ height: max ? `${Math.max((d.revenue / max) * 100, d.revenue ? 2 : 0)}%` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-gray-400 mt-1.5 border-t pt-1.5">
        {ticks.map((d) => (
          <span key={d.date}>{formatDay(d.date)}</span>
        ))}
      </div>
    </div>
  );
}

export default function DashboardAnalytics() {
  const [range, setRange] = useState<DashboardRange>('30d');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const params = range === 'custom' ? { range, date_from: dateFrom, date_to: dateTo } : { range };
  const { data, isLoading, isFetching, isError } = useAdminDashboard(params);
  const customInvalid = range === 'custom' && !!dateFrom && !!dateTo && dateFrom > dateTo;

  return (
    <div className="bg-white rounded-xl border shadow-sm p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm text-gray-800">Store performance</h3>
          {data && (
            <p className="text-[11px] text-gray-400">
              {formatDay(data.date_from, true)} – {formatDay(data.date_to, true)} vs {formatDay(data.previous_from, true)} –{' '}
              {formatDay(data.previous_to, true)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as DashboardRange)}
            className="border rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-700 bg-white"
          >
            {RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          {range === 'custom' && (
            <>
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
                className="border rounded-lg px-2 py-1 text-xs"
                aria-label="From date"
              />
              <span className="text-xs text-gray-400">to</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
                className="border rounded-lg px-2 py-1 text-xs"
                aria-label="To date"
              />
            </>
          )}
          {isFetching && <Spinner size={14} />}
        </div>
      </div>

      {range === 'custom' && (!dateFrom || !dateTo) && !data && (
        <p className="text-xs text-gray-400">Pick a start and end date.</p>
      )}
      {customInvalid && <p className="text-xs text-red-600">The start date must be on or before the end date.</p>}
      {isError && <p className="text-xs text-red-600">Could not load the dashboard for this range.</p>}
      {isLoading && range !== 'custom' && <Spinner className="py-10" />}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {METRICS.map((m) => {
              const metric = data.metrics[m.key];
              return (
                <div key={m.key} className="p-3 bg-gray-50/60 border border-gray-100 rounded-xl space-y-1">
                  <span className="text-[11px] text-gray-500 font-bold uppercase tracking-wider block">{m.label}</span>
                  <p className="text-lg sm:text-xl font-bold text-gray-900">{formatValue(metric.value, m.money)}</p>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Change metric={metric} />
                    {metric.change_pct !== null && (
                      <span className="text-[10px] text-gray-400">from {formatValue(metric.previous, m.money)}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 border border-gray-100 rounded-xl p-3">
              <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Daily revenue</h4>
              <RevenueChart series={data.series} />
            </div>
            <div className="border border-gray-100 rounded-xl p-3">
              <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Top products</h4>
              {data.top_products.length ? (
                <ul className="space-y-2.5">
                  {data.top_products.map((p) => (
                    <li key={`${p.id ?? 'deleted'}-${p.name}`} className="flex items-center gap-2.5">
                      {p.image ? (
                        <OptimizedImage widths={[400]} sizes="36px" src={p.image} alt="" className="w-9 h-9 rounded-lg object-cover border" />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-gray-100 border" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-gray-800 truncate">{p.name}</p>
                        <p className="text-[11px] text-gray-400">{p.quantity} sold</p>
                      </div>
                      <span className="text-xs font-bold text-gray-900">{formatMoney(p.revenue)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-gray-400 italic py-6 text-center">No paid sales in this range.</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
