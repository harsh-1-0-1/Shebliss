import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useAdminOrder, useInvoiceTax } from '@/hooks/useAdmin';
import { useSettings } from '@/hooks/useSettings';
import { formatSelectedOptions } from '@/lib/variantDisplay';
import { APP_NAME } from '@/lib/branding';
import { formatMoney, orderSubtotal, shippingCharge } from '@/components/admin/orderUi';

export default function OrderPrintPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const type = params.get('type') === 'packing' ? 'packing' : 'invoice';
  const { data: order, isLoading, isError } = useAdminOrder(Number(id) || null);
  const { data: store, isLoading: storeLoading } = useSettings();
  const { data: tax, isLoading: taxLoading } = useInvoiceTax(Number(id) || null, type === 'invoice');

  useEffect(() => {
    if (!order || storeLoading || (type === 'invoice' && taxLoading)) return;
    document.title = `${type === 'invoice' ? 'Invoice' : 'Packing slip'} #${order.id}`;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [order, storeLoading, taxLoading, type]);

  if (isLoading) return <p className="p-10 text-sm text-gray-500">Loading...</p>;
  if (isError || !order) return <p className="p-10 text-sm text-gray-500">Order not found, or you are not signed in as an admin.</p>;

  const storeName = store?.store_name || APP_NAME;
  const gst = type === 'invoice' && tax?.gstin ? tax : null;
  const hsnByItem = new Map((gst?.lines ?? []).map((l) => [l.order_item_id, l]));
  const addr = order.address;
  const details = order.checkout_details;
  const date = new Date(order.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const shipping = shippingCharge(order);

  return (
    <div className="bg-white text-gray-900 min-h-screen">
      <div className="max-w-3xl mx-auto p-8 print:p-0 text-sm">
        <div className="flex justify-end gap-2 mb-6 print:hidden">
          <button onClick={() => window.print()} className="px-4 py-2 bg-gray-900 text-white rounded-lg text-xs font-semibold">Print</button>
        </div>

        <div className="flex justify-between items-start border-b pb-5">
          <div>
            <h1 className="text-2xl font-bold">{storeName}</h1>
            {gst && gst.legal_name !== storeName && <p className="text-xs font-semibold text-gray-700 mt-0.5">{gst.legal_name}</p>}
            {(gst?.address || store?.warehouse_address) && (
              <p className="text-xs text-gray-600 whitespace-pre-line mt-1">{gst?.address || store?.warehouse_address}</p>
            )}
            {gst && <p className="text-xs font-semibold text-gray-800 mt-1">GSTIN: {gst.gstin}</p>}
            <p className="text-xs text-gray-600 mt-1">{[store?.support_email, store?.support_phone].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold uppercase tracking-wide">{type === 'invoice' ? (gst ? 'Tax invoice' : 'Invoice') : 'Packing slip'}</p>
            <p className="text-xs text-gray-600 mt-1">Order #{order.id}</p>
            <p className="text-xs text-gray-600">{date}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-6 py-5 border-b">
          <div>
            <p className="text-[11px] font-bold uppercase text-gray-500 mb-1">Ship to</p>
            {addr ? (
              <p className="leading-relaxed">
                {addr.full_name}<br />
                {addr.line1}<br />
                {addr.line2 && <>{addr.line2}<br /></>}
                {addr.landmark && <>Landmark: {addr.landmark}<br /></>}
                {addr.city}, {addr.state} {addr.pincode}<br />
                Phone: {addr.phone}{addr.alt_phone ? ` / ${addr.alt_phone}` : ''}
              </p>
            ) : <p>{order.user?.full_name}</p>}
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase text-gray-500 mb-1">{type === 'invoice' ? 'Bill to' : 'Shipping'}</p>
            {type === 'invoice' ? (
              <p className="leading-relaxed">
                {details?.business_name ? <>{details.business_name}<br /></> : <>{order.user?.full_name}<br /></>}
                {details?.gstin && <>GSTIN: {details.gstin}<br /></>}
                {order.user?.email}<br />
                Payment: {order.payment_method === 'cod' ? 'Cash on delivery' : 'Paid online (Razorpay)'}
              </p>
            ) : (
              <p className="leading-relaxed">
                {order.courier ? <>Courier: {order.courier}<br /></> : null}
                {order.tracking_number ? <>Tracking: {order.tracking_number}<br /></> : null}
                {order.payment_method === 'cod' && order.payment_status !== 'paid' && (
                  <span className="font-bold">Collect cash: {formatMoney(order.total_amount)}</span>
                )}
              </p>
            )}
          </div>
        </div>

        {type === 'packing' && details?.is_gift && (
          <div className="mt-4 rounded border-2 border-dashed border-gray-400 p-3">
            <p className="text-xs font-bold uppercase">Gift order{details.hide_prices ? ': do not put the invoice or prices in the package' : ''}</p>
            {details.gift_message && <p className="mt-1.5 whitespace-pre-line text-sm italic">&ldquo;{details.gift_message}&rdquo;</p>}
          </div>
        )}
        {type === 'packing' && details?.delivery_instructions && (
          <p className="mt-3 text-xs"><span className="font-bold">Delivery note:</span> {details.delivery_instructions}</p>
        )}

        <table className="w-full mt-5">
          <thead>
            <tr className="border-b text-left text-[11px] uppercase text-gray-500">
              <th className="py-2">Item</th>
              {gst && <th className="py-2 w-20">HSN</th>}
              <th className="py-2 text-center w-16">Qty</th>
              {type === 'invoice' && <th className="py-2 text-right w-24">Price</th>}
              {type === 'invoice' && <th className="py-2 text-right w-24">Total</th>}
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => {
              const opts = item.selected_options ? formatSelectedOptions(item.selected_options, null) : '';
              return (
                <tr key={item.id} className="border-b align-top">
                  <td className="py-2.5">
                    {item.product_name || 'Deleted product'}
                    {opts && <span className="block text-[11px] text-gray-500">{opts}</span>}
                  </td>
                  {gst && <td className="py-2.5 text-xs">{hsnByItem.get(item.id)?.hsn ?? '—'}</td>}
                  <td className="py-2.5 text-center">{item.quantity}</td>
                  {type === 'invoice' && <td className="py-2.5 text-right">{formatMoney(item.unit_price)}</td>}
                  {type === 'invoice' && <td className="py-2.5 text-right">{formatMoney(item.unit_price * item.quantity)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>

        {type === 'invoice' && (
          <div className="flex justify-end mt-4">
            <dl className="w-64 space-y-1">
              <div className="flex justify-between"><dt className="text-gray-600">Subtotal</dt><dd>{formatMoney(orderSubtotal(order))}</dd></div>
              {!!order.discount_amount && (
                <div className="flex justify-between"><dt className="text-gray-600">Discount{order.coupon_code ? ` (${order.coupon_code})` : ''}</dt><dd>-{formatMoney(order.discount_amount)}</dd></div>
              )}
              <div className="flex justify-between"><dt className="text-gray-600">Shipping</dt><dd>{shipping ? formatMoney(shipping) : 'Free'}</dd></div>
              <div className="flex justify-between font-bold border-t pt-1.5"><dt>Total</dt><dd>{formatMoney(order.total_amount)}</dd></div>
              {!!order.partial_refund_amount && (
                <div className="flex justify-between text-gray-600"><dt>Refunded</dt><dd>-{formatMoney(order.partial_refund_amount)}</dd></div>
              )}
            </dl>
          </div>
        )}

        {gst && (
          <div className="mt-8">
            <p className="text-[11px] font-bold uppercase text-gray-500 mb-2">
              GST breakup · {gst.supply_type === 'intra_state' ? 'Intra-state supply (CGST + SGST)' : 'Inter-state supply (IGST)'}
            </p>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-[10px] uppercase text-gray-500">
                  <th className="py-1.5">HSN</th>
                  <th className="py-1.5 text-right">Rate</th>
                  <th className="py-1.5 text-right">Taxable value</th>
                  {gst.supply_type === 'intra_state' ? (
                    <>
                      <th className="py-1.5 text-right">CGST</th>
                      <th className="py-1.5 text-right">SGST</th>
                    </>
                  ) : (
                    <th className="py-1.5 text-right">IGST</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {gst.lines.map((l) => (
                  <tr key={l.order_item_id} className="border-b">
                    <td className="py-1.5">{l.hsn ?? '—'}</td>
                    <td className="py-1.5 text-right">{l.rate}%</td>
                    <td className="py-1.5 text-right">{formatMoney(l.taxable_value)}</td>
                    {gst.supply_type === 'intra_state' ? (
                      <>
                        <td className="py-1.5 text-right">{formatMoney(l.cgst)}</td>
                        <td className="py-1.5 text-right">{formatMoney(l.sgst)}</td>
                      </>
                    ) : (
                      <td className="py-1.5 text-right">{formatMoney(l.igst)}</td>
                    )}
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="py-1.5" colSpan={2}>Total</td>
                  <td className="py-1.5 text-right">{formatMoney(gst.taxable_value)}</td>
                  {gst.supply_type === 'intra_state' ? (
                    <>
                      <td className="py-1.5 text-right">{formatMoney(gst.cgst)}</td>
                      <td className="py-1.5 text-right">{formatMoney(gst.sgst)}</td>
                    </>
                  ) : (
                    <td className="py-1.5 text-right">{formatMoney(gst.igst)}</td>
                  )}
                </tr>
              </tbody>
            </table>
            <p className="text-[10px] text-gray-500 mt-1.5">
              {gst.tax_collected_in_total
                ? `Prices include GST. Total tax included in this invoice: ${formatMoney(gst.total_tax)}.`
                : `Prices exclude GST. GST of ${formatMoney(gst.total_tax)} is shown for reference and was not added to the amount charged.`}
            </p>
          </div>
        )}

        <p className="text-xs text-gray-500 mt-10 text-center">Thank you for shopping with {storeName}.</p>
      </div>
    </div>
  );
}
