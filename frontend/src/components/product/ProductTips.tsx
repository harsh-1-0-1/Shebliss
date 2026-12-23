import ProductInfoDropdown from '@/components/product/ProductInfoDropdown';

const DEFAULT_CARE_TIPS = [
  'Keep it away from water, sweat, perfume and lotions.',
  'Put it on last and take it off first when you get ready.',
  'Wipe gently with a soft, dry cloth after each wear.',
  'Store it in an airtight pouch or box, away from other pieces.',
];

const DEFAULT_SHIPPING_INFO = [
  'Orders are packed and dispatched within 1 to 2 business days.',
  'Delivery usually takes 3 to 7 business days, and metro cities often get it in 2 to 4.',
  'You will get tracking details by email and WhatsApp once your order ships.',
  'If a piece arrives damaged, send us a photo through the Damage Replacement form within 48 hours and we will replace it free.',
].join('\n');

interface ProductTipsProps {
  careTips?: string[];
  stylingTips?: string[];
  shippingInfo?: string | null;
  moreInfo?: string | null;
}

function SubHeading({ children }: { children: string }) {
  return <div className="px-4 py-3 bg-gray-100 text-sm font-semibold text-gray-800">{children}</div>;
}

function TipList({ tips }: { tips: string[] }) {
  return (
    <ul className="px-4 py-3 space-y-2">
      {tips.map((tip, index) => (
        <li key={index} className="flex gap-2.5 text-sm leading-relaxed text-gray-700">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C6A15E]" />
          <span>{tip}</span>
        </li>
      ))}
    </ul>
  );
}

function TextBlock({ text }: { text: string }) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length > 1 ? <TipList tips={lines} /> : <p className="px-4 py-3 text-sm leading-relaxed text-gray-700">{text}</p>;
}

export default function ProductTips({ careTips, stylingTips, shippingInfo, moreInfo }: ProductTipsProps) {
  const care = careTips && careTips.length > 0 ? careTips : DEFAULT_CARE_TIPS;
  const styling = stylingTips ?? [];

  return (
    <>
      <ProductInfoDropdown title="Care & Styling Tips">
        <SubHeading>How to care for it</SubHeading>
        <TipList tips={care} />
        {styling.length > 0 && (
          <>
            <SubHeading>How to style it</SubHeading>
            <TipList tips={styling} />
          </>
        )}
      </ProductInfoDropdown>

      <ProductInfoDropdown title="Shipping Information">
        <TextBlock text={shippingInfo?.trim() || DEFAULT_SHIPPING_INFO} />
      </ProductInfoDropdown>

      {moreInfo?.trim() && (
        <ProductInfoDropdown title="More Information">
          <TextBlock text={moreInfo.trim()} />
        </ProductInfoDropdown>
      )}
    </>
  );
}
