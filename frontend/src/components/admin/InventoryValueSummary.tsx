import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useInventoryValue } from '@/hooks/useAdmin';
import { formatInr } from '@/lib/margin';
import Spinner from '@/components/ui/Spinner';

export default function InventoryValueSummary() {
  const { data, isLoading } = useInventoryValue();
  const [showMissing, setShowMissing] = useState(false);

  if (isLoading) return <Spinner className="py-6" />;
  if (!data) return null;

  const cards = [
    {
      label: 'Stock value at cost',
      value: formatInr(data.cost_value),
      hint: data.missing_cost_units ? `Only products with a cost price (${data.units - data.missing_cost_units} of ${data.units} pieces)` : 'What you paid for the stock in hand',
    },
    {
      label: 'Stock value at selling price',
      value: formatInr(data.retail_value),
      hint: `${data.units.toLocaleString('en-IN')} pieces across ${data.products_in_stock} products`,
    },
    {
      label: 'Profit if all sold',
      value: formatInr(data.potential_profit),
      hint: 'Selling price minus cost, for stock with a cost price',
    },
  ];

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="bg-white border rounded-xl p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{c.label}</p>
            <p className="text-xl sm:text-2xl font-bold text-gray-900 mt-1">{c.value}</p>
            <p className="text-[11px] text-gray-400 mt-1">{c.hint}</p>
          </div>
        ))}
      </div>
      {data.missing_cost_units > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
          <div className="flex flex-wrap items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            <span>
              {data.missing_cost_units.toLocaleString('en-IN')} pieces in {data.missing_cost_products} products have no cost price
              ({formatInr(data.missing_cost_retail_value)} at selling price), so they are left out of the cost value and profit.
            </span>
            <button onClick={() => setShowMissing((v) => !v)} className="font-semibold underline">
              {showMissing ? 'Hide list' : 'Show products'}
            </button>
          </div>
          {showMissing && (
            <ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1">
              {data.missing_cost_items.map((m) => (
                <li key={m.id} className="flex justify-between gap-3">
                  <Link to={`/admin/products?q=${encodeURIComponent(m.name)}`} className="truncate hover:underline">{m.name}</Link>
                  <span className="text-amber-700 shrink-0">{m.units} pcs</span>
                </li>
              ))}
              {data.missing_cost_products > data.missing_cost_items.length && (
                <li className="text-amber-700">…and {data.missing_cost_products - data.missing_cost_items.length} more</li>
              )}
            </ul>
          )}
        </div>
      )}
      {data.hidden_units > 0 && (
        <p className="text-[11px] text-gray-400">Includes {data.hidden_units.toLocaleString('en-IN')} pieces of hidden products.</p>
      )}
    </div>
  );
}
