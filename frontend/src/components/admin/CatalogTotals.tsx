import { Link } from 'react-router-dom';
import { useInventoryValue } from '@/hooks/useAdmin';
import { formatInr } from '@/lib/margin';

export default function CatalogTotals() {
  const { data } = useInventoryValue();
  if (!data) return null;

  const costed = data.product_count - data.catalog_missing_cost;
  const items = [
    {
      label: 'Selling price, all products',
      value: formatInr(data.catalog_price_total),
      hint: `1 of each of ${data.product_count} products`,
    },
    {
      label: 'Cost price, all products',
      value: formatInr(data.catalog_cost_total),
      hint: data.catalog_missing_cost
        ? `${costed} of ${data.product_count} products have a cost price`
        : `1 of each of ${data.product_count} products`,
      warn: data.catalog_missing_cost > 0,
    },
    {
      label: 'Stock in hand at selling price',
      value: formatInr(data.retail_value),
      hint: `${data.units.toLocaleString('en-IN')} pieces × selling price`,
    },
    {
      label: 'Stock in hand at cost',
      value: formatInr(data.cost_value),
      hint: data.missing_cost_units
        ? `${data.missing_cost_units.toLocaleString('en-IN')} pieces have no cost price`
        : `${data.units.toLocaleString('en-IN')} pieces × cost price`,
      warn: data.missing_cost_units > 0,
    },
  ];

  return (
    <div className="bg-white border rounded-xl shadow-sm">
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0">
        {items.map((it) => (
          <div key={it.label} className="p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{it.label}</p>
            <p className="text-lg font-bold text-gray-900 mt-0.5">{it.value}</p>
            <p className={`text-[11px] mt-0.5 ${it.warn ? 'text-amber-700' : 'text-gray-400'}`}>{it.hint}</p>
          </div>
        ))}
      </div>
      <div className="px-3.5 py-2 border-t text-[11px] text-gray-500 flex flex-wrap justify-between gap-2">
        <span>
          {data.product_count} products{data.hidden_products ? `, including ${data.hidden_products} hidden` : ''}.
          {' '}Products with colours or sizes use their first option's price.
        </span>
        <Link to="/admin/reports" className="font-semibold text-primary hover:underline">Profit & stock details →</Link>
      </div>
    </div>
  );
}
