import { trustFeatures } from '@/lib/trust';
import { useFreeShippingThreshold } from '@/hooks/useFreeShippingThreshold';

export default function TrustFeatureGrid() {
  const threshold = useFreeShippingThreshold();
  const sub =
    threshold === null ? 'On eligible orders' : threshold <= 0 ? 'On all orders' : `On orders of ₹${threshold.toLocaleString('en-IN')}+`;
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {trustFeatures(sub).map((item) => (
        <div key={item.label} className="flex items-start gap-2.5 border border-card bg-bone p-3">
          <span className="text-gold shrink-0 mt-0.5">
            <item.icon size={17} strokeWidth={1.5} />
          </span>
          <div>
            <p className="text-[12px] font-semibold text-espresso leading-tight">{item.label}</p>
            <p className="text-[11px] text-slate mt-0.5">{item.sub}</p>
          </div>
        </div>
      ))}
    </div>
  );
}