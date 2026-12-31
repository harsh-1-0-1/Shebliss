type FbqFn = (...args: unknown[]) => void;

type Line = { product_id: number; quantity: number; unit_price: number };

const pending: unknown[][] = [];

function getFbq(): FbqFn | undefined {
  return (window as Window & { fbq?: FbqFn }).fbq;
}

export function trackMeta(event: string, params: Record<string, unknown>, eventId?: string) {
  const args: unknown[] = ['track', event, params];
  if (eventId) args.push({ eventID: eventId });
  const fbq = getFbq();
  if (fbq) fbq(...args);
  else if (pending.length < 20) pending.push(args);
}

export function flushMetaQueue() {
  const fbq = getFbq();
  if (!fbq) return;
  while (pending.length) fbq(...pending.shift()!);
}

export function metaContents(lines: Line[]) {
  return {
    content_ids: lines.map((l) => String(l.product_id)),
    contents: lines.map((l) => ({ id: String(l.product_id), quantity: l.quantity, item_price: Number(l.unit_price) })),
    content_type: 'product',
    num_items: lines.reduce((sum, l) => sum + l.quantity, 0),
    currency: 'INR',
  };
}
