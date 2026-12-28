import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Banknote,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  Printer,
  RotateCcw,
  Truck,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  useAddOrderNote,
  useAdminOrder,
  useFulfilOrder,
  useMarkOrderPaid,
  useRefundOrder,
  useSetOrderArchived,
  useUpdateOrderStatus,
} from '@/hooks/useAdmin';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { getApiErrorDetail } from '@/lib/apiError';
import { formatSelectedOptions } from '@/lib/variantDisplay';
import { PLACEHOLDER_IMAGE } from '@/lib/branding';
import Spinner from '@/components/ui/Spinner';
import type { AdminOrder } from '@/types';
import { orderProductSales, orderProfit } from '@/lib/orderProfit';
import {
  ORDER_STATUS_COLORS,
  advanceDue,
  cashDueOnDelivery,
  customerName,
  formatDateTime,
  formatMoney,
  orderSubtotal,
  paymentBadgeClass,
  paymentLabel,
  shippingCharge,
} from '@/components/admin/orderUi';
import OptimizedImage from '@/components/common/OptimizedImage';

const COURIERS = ['Delhivery', 'Blue Dart', 'DTDC', 'Ekart', 'Xpressbees', 'Shadowfax', 'India Post', 'Shiprocket'];

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useBodyScrollLock(true);
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="font-bold text-sm text-gray-900">{title}</h3>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-3">{children}</div>
      </div>
    </div>
  );
}

const inputClass = 'w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary';

function FulfilModal({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const fulfil = useFulfilOrder();
  const [courier, setCourier] = useState(order.courier ?? '');
  const [tracking, setTracking] = useState(order.tracking_number ?? '');
  const [url, setUrl] = useState(order.tracking_url ?? '');
  const isUpdate = order.status === 'shipped';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await fulfil.mutateAsync({ id: order.id, courier, tracking_number: tracking, tracking_url: url || undefined });
      toast.success(isUpdate ? 'Tracking updated' : 'Order marked as shipped');
      onClose();
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not save fulfilment'));
    }
  }

  return (
    <Modal title={isUpdate ? 'Update tracking' : 'Fulfil order'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1">
          <label className="text-xs font-semibold text-gray-700">Courier</label>
          <input list="courier-list" value={courier} onChange={(e) => setCourier(e.target.value)} required maxLength={100} className={inputClass} placeholder="e.g. Delhivery" />
          <datalist id="courier-list">{COURIERS.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-gray-700">Tracking number</label>
          <input value={tracking} onChange={(e) => setTracking(e.target.value)} required maxLength={100} className={inputClass} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-gray-700">Tracking link (optional)</label>
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} className={inputClass} placeholder="https://" />
        </div>
        {!isUpdate && <p className="text-[11px] text-gray-500">The customer gets a shipping email with these details.</p>}
        <button disabled={fulfil.isPending} className="w-full py-2.5 bg-primary text-white rounded-lg text-sm font-semibold disabled:opacity-60">
          {fulfil.isPending ? 'Saving...' : isUpdate ? 'Save tracking' : 'Mark as shipped'}
        </button>
      </form>
    </Modal>
  );
}

function RefundModal({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const refund = useRefundOrder();
  const paidOnline = order.payment_method === 'cod' ? order.advance_paid_amount ?? 0 : order.total_amount;
  const remaining = Math.round((paidOnline - (order.partial_refund_amount ?? 0)) * 100) / 100;
  const [amount, setAmount] = useState(String(remaining));
  const [reason, setReason] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!value || value <= 0 || value > remaining) {
      toast.error(`Enter an amount up to ${formatMoney(remaining)}`);
      return;
    }
    if (!confirm(`Refund ${formatMoney(value)} to the customer through Razorpay? This cannot be undone.`)) return;
    try {
      await refund.mutateAsync({ id: order.id, amount: value, reason: reason || undefined });
      toast.success('Refund issued');
      onClose();
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Refund failed'));
    }
  }

  return (
    <Modal title="Refund payment" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-gray-600">
          Paid online {formatMoney(paidOnline)}
          {order.partial_refund_amount ? `, already refunded ${formatMoney(order.partial_refund_amount)}` : ''}. You can refund up to {formatMoney(remaining)}.
        </p>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-gray-700">Amount (₹)</label>
          <input type="number" min="0.01" step="0.01" max={remaining} value={amount} onChange={(e) => setAmount(e.target.value)} required className={inputClass} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-semibold text-gray-700">Reason (optional, internal)</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputClass} />
        </div>
        <p className="text-[11px] text-gray-500">Stock is not restocked by a refund. Cancel the order if the items should go back to inventory.</p>
        <button disabled={refund.isPending} className="w-full py-2.5 bg-red-600 text-white rounded-lg text-sm font-semibold disabled:opacity-60">
          {refund.isPending ? 'Refunding...' : 'Refund'}
        </button>
      </form>
    </Modal>
  );
}

function Card({ title, children, action }: { title?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="bg-white border rounded-xl shadow-sm">
      {title && (
        <div className="flex items-center justify-between px-4 pt-4">
          <h3 className="text-sm font-bold text-gray-900">{title}</h3>
          {action}
        </div>
      )}
      <div className="p-4">{children}</div>
    </div>
  );
}

function Timeline({ order }: { order: AdminOrder }) {
  const addNote = useAddOrderNote();
  const [note, setNote] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    try {
      await addNote.mutateAsync({ id: order.id, note });
      setNote('');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not add note'));
    }
  }

  const entries = [
    ...order.events.map((e) => ({ key: `e${e.id}`, kind: e.kind, message: e.message, actor: e.actor, at: e.created_at })),
    { key: 'placed', kind: 'placed', message: `Order placed (${order.payment_method === 'cod' ? 'cash on delivery' : 'online payment'})`, actor: null, at: order.created_at },
  ].sort((a, b) => new Date(b.at ?? 0).getTime() - new Date(a.at ?? 0).getTime());

  return (
    <Card title="Timeline">
      <form onSubmit={submit} className="flex gap-2 mb-4">
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Leave a note (only staff can see it)" className={`${inputClass} text-xs`} />
        <button disabled={addNote.isPending || !note.trim()} className="px-3 py-2 bg-gray-900 text-white rounded-lg text-xs font-semibold disabled:opacity-40">Post</button>
      </form>
      <ol className="relative border-l ml-2 space-y-4">
        {entries.map((e) => (
          <li key={e.key} className="ml-4">
            <span className={`absolute -left-[5px] mt-1.5 w-2.5 h-2.5 rounded-full ${e.kind === 'note' ? 'bg-amber-400' : e.kind === 'refund' ? 'bg-red-400' : 'bg-gray-300'}`} />
            <p className={`text-sm ${e.kind === 'note' ? 'text-gray-900 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2' : 'text-gray-800'}`}>{e.message}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">{formatDateTime(e.at)}{e.actor ? ` · ${e.actor}` : ''}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export default function OrderDetailAdminPage() {
  const { id } = useParams();
  const orderId = Number(id) || null;
  const { data: order, isLoading, isError } = useAdminOrder(orderId);
  const updateStatus = useUpdateOrderStatus();
  const markPaid = useMarkOrderPaid();
  const setArchived = useSetOrderArchived();
  const isAdmin = useAuthStore((st) => !!st.user?.is_admin);
  const [modal, setModal] = useState<'fulfil' | 'refund' | null>(null);

  if (isLoading) return <Spinner className="py-20" />;
  if (isError || !order) {
    return (
      <div className="py-20 text-center space-y-3">
        <p className="text-sm text-gray-500">Order not found.</p>
        <Link to="/admin/orders" className="text-sm text-primary font-semibold">Back to orders</Link>
      </div>
    );
  }

  async function changeStatus(status: string, confirmText?: string) {
    if (!order) return;
    if (confirmText && !confirm(confirmText)) return;
    try {
      await updateStatus.mutateAsync({ id: order.id, status });
      toast.success('Order updated');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not update the order'));
    }
  }

  async function collectCod() {
    if (!order || !confirm(`Mark ${formatMoney(cashDueOnDelivery(order))} cash as collected?`)) return;
    try {
      await markPaid.mutateAsync(order.id);
      toast.success('Marked as paid');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not mark as paid'));
    }
  }

  async function toggleArchive() {
    if (!order) return;
    const archive = !order.archived_at;
    if (archive && !confirm('Archive this order? It moves to the Archived tab. The customer still sees it in their orders.')) return;
    try {
      await setArchived.mutateAsync({ id: order.id, archived: archive });
      toast.success(archive ? 'Order archived' : 'Order restored');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not update the order'));
    }
  }

  const cancelled = order.status === 'cancelled';
  const codAdvanceDue = order.payment_method === 'cod' && advanceDue(order);
  const canFulfil = !cancelled && order.status !== 'delivered' && ((order.payment_method === 'cod' && !codAdvanceDue) || order.payment_status === 'paid');
  const canRefund = isAdmin && !!order.payment_id && (
    (order.payment_method === 'razorpay' && ['paid', 'partially_refunded'].includes(order.payment_status))
    || (order.payment_method === 'cod' && (order.advance_paid_amount ?? 0) > 0 && order.payment_status !== 'refunded')
  );
  const canCollect = isAdmin && order.payment_method === 'cod' && order.payment_status !== 'paid' && !cancelled;
  const subtotal = orderSubtotal(order);
  const shipping = shippingCharge(order);
  const itemCount = order.items.reduce((n, i) => n + i.quantity, 0);
  const busy = updateStatus.isPending || markPaid.isPending || setArchived.isPending;

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <Link to="/admin/orders" className="p-1.5 mt-0.5 rounded-lg hover:bg-gray-200 text-gray-500"><ArrowLeft size={18} /></Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-gray-900">Order #{order.id}</h1>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${paymentBadgeClass(order)}`}>{paymentLabel(order)}</span>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${ORDER_STATUS_COLORS[order.status] ?? 'bg-gray-100'}`}>{order.status}</span>
              {order.archived_at && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border bg-gray-100 text-gray-600">Archived</span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">{formatDateTime(order.created_at)}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/admin-print/orders/${order.id}?type=invoice`} target="_blank" rel="noopener" className="px-3 py-2 border bg-white rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50">
            <FileText size={14} /> Invoice
          </a>
          <a href={`/admin-print/orders/${order.id}?type=packing`} target="_blank" rel="noopener" className="px-3 py-2 border bg-white rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50">
            <Printer size={14} /> Packing slip
          </a>
          {canRefund && (
            <button onClick={() => setModal('refund')} className="px-3 py-2 border bg-white rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50">
              <RotateCcw size={14} /> Refund
            </button>
          )}
          {isAdmin && !cancelled && order.status !== 'delivered' && (
            <button
              disabled={busy}
              onClick={() => changeStatus('cancelled', 'Cancel this order? Stock goes back to inventory and the customer is emailed. This cannot be reopened.')}
              className="px-3 py-2 border border-red-200 text-red-600 bg-white rounded-lg text-xs font-semibold hover:bg-red-50 disabled:opacity-50"
            >
              Cancel order
            </button>
          )}
          {isAdmin && (
            <button
              disabled={busy}
              onClick={toggleArchive}
              className="px-3 py-2 border bg-white rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50 disabled:opacity-50"
            >
              {order.archived_at ? <><ArchiveRestore size={14} /> Unarchive</> : <><Archive size={14} /> Archive</>}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card
            title={`${cancelled ? 'Cancelled' : order.status === 'shipped' || order.status === 'delivered' ? 'Fulfilled' : 'Unfulfilled'} (${itemCount})`}
            action={order.shipped_at ? <span className="text-[11px] text-gray-500">Shipped {formatDateTime(order.shipped_at)}</span> : undefined}
          >
            <div className="divide-y">
              {order.items.map((item) => {
                const opts = item.selected_options ? formatSelectedOptions(item.selected_options, null) : '';
                return (
                  <div key={item.id} className="flex gap-3 py-3 first:pt-0">
                    <OptimizedImage widths={[400]} sizes="48px" src={item.resolved_image_url || PLACEHOLDER_IMAGE} alt="" className="w-12 h-12 rounded-lg object-cover border bg-gray-50 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900">{item.product_name || 'Deleted product'}</p>
                      {opts && <p className="text-[11px] text-gray-500">{opts}</p>}
                    </div>
                    <div className="text-right text-sm shrink-0">
                      <p className="text-gray-500 text-xs">{formatMoney(item.unit_price)} × {item.quantity}</p>
                      <p className="font-semibold text-gray-900">{formatMoney(item.unit_price * item.quantity)}</p>
                      <p className={`text-[11px] ${item.unit_cost == null ? 'text-amber-700' : 'text-gray-400'}`}>
                        {item.unit_cost == null ? 'No cost price' : `Cost ${formatMoney(item.unit_cost * item.quantity)}`}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {order.tracking_number && (
              <div className="mt-3 p-3 rounded-lg bg-gray-50 border text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
                <Truck size={14} className="text-gray-500" />
                <span className="font-semibold text-gray-800">{order.courier}</span>
                <span className="text-gray-600">{order.tracking_number}</span>
                {order.tracking_url && (
                  <a href={order.tracking_url} target="_blank" rel="noopener noreferrer" className="text-primary font-semibold flex items-center gap-1">
                    Track <ExternalLink size={11} />
                  </a>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 mt-4">
              {order.status === 'pending' && order.payment_method === 'cod' && !codAdvanceDue && (
                <button disabled={busy} onClick={() => changeStatus('confirmed')} className="px-3 py-2 border rounded-lg text-xs font-semibold hover:bg-gray-50 disabled:opacity-50">
                  Confirm order
                </button>
              )}
              {order.status === 'shipped' && (
                <button disabled={busy} onClick={() => changeStatus('delivered', 'Mark this order as delivered? The customer is emailed.')} className="px-3 py-2 border rounded-lg text-xs font-semibold hover:bg-gray-50 disabled:opacity-50">
                  Mark as delivered
                </button>
              )}
              {canFulfil && (
                <button onClick={() => setModal('fulfil')} className="px-4 py-2 bg-primary text-white rounded-lg text-xs font-semibold flex items-center gap-1.5">
                  <Package size={14} /> {order.status === 'shipped' ? 'Edit tracking' : 'Fulfil items'}
                </button>
              )}
            </div>
          </Card>

          <Card title="Payment">
            <dl className="text-sm space-y-1.5">
              <div className="flex justify-between"><dt className="text-gray-500">Subtotal ({itemCount} item{itemCount === 1 ? '' : 's'})</dt><dd>{formatMoney(subtotal)}</dd></div>
              {!!order.discount_amount && (
                <div className="flex justify-between"><dt className="text-gray-500">Discount{order.coupon_code ? ` (${order.coupon_code})` : ''}</dt><dd>-{formatMoney(order.discount_amount)}</dd></div>
              )}
              {!!order.payment_discount_amount && (
                <div className="flex justify-between"><dt className="text-gray-500">{order.payment_method === 'cod' ? 'COD advance discount' : 'Prepaid discount'}</dt><dd>-{formatMoney(order.payment_discount_amount)}</dd></div>
              )}
              <div className="flex justify-between"><dt className="text-gray-500">Shipping</dt><dd>{shipping ? formatMoney(shipping) : 'Free'}</dd></div>
              <div className="flex justify-between font-bold text-gray-900 pt-1.5 border-t"><dt>Total</dt><dd>{formatMoney(order.total_amount)}</dd></div>
              {order.payment_method === 'cod' && !!order.advance_amount && (
                <>
                  <div className="flex justify-between text-xs"><dt className="text-gray-500">Advance paid online</dt><dd className={codAdvanceDue ? 'text-amber-700' : 'text-green-700'}>{codAdvanceDue ? `Not paid (${formatMoney(order.advance_amount)} due)` : formatMoney(order.advance_paid_amount)}</dd></div>
                  <div className="flex justify-between text-xs font-semibold"><dt>{order.payment_status === 'paid' ? 'Cash collected' : 'Collect on delivery'}</dt><dd>{formatMoney(cashDueOnDelivery(order))}</dd></div>
                </>
              )}
              {order.refunds.map((r) => (
                <div key={r.id} className="flex justify-between text-red-600 text-xs"><dt>Refunded {formatDateTime(r.created_at)}</dt><dd>-{formatMoney(r.amount)}</dd></div>
              ))}
              {!!order.partial_refund_amount && (
                <div className="flex justify-between font-semibold"><dt>Net payment</dt><dd>{formatMoney(order.total_amount - order.partial_refund_amount)}</dd></div>
              )}
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t text-xs text-gray-500">
              <span>
                {order.payment_method === 'cod' ? 'Cash on delivery' : 'Razorpay'}
                {order.payment_id ? ` · ${order.payment_id}` : ''}
              </span>
              {canCollect && (
                <button disabled={busy} onClick={collectCod} className="px-3 py-2 bg-gray-900 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50">
                  <Banknote size={14} /> Mark as paid
                </button>
              )}
            </div>
          </Card>

          <Card title="Cost and profit">
            <dl className="text-sm space-y-1.5">
              <div className="flex justify-between"><dt className="text-gray-500">Selling price (products, after discounts{order.partial_refund_amount ? ' and refunds' : ''})</dt><dd>{formatMoney(orderProductSales(order))}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">Cost price</dt><dd>{order.cost_total != null ? formatMoney(order.cost_total) : '—'}</dd></div>
              {(() => {
                const profit = orderProfit(order);
                return profit == null ? null : (
                  <div className="flex justify-between font-bold pt-1.5 border-t">
                    <dt>Profit</dt>
                    <dd className={profit < 0 ? 'text-red-600' : 'text-emerald-700'}>
                      {formatMoney(profit)}
                      {orderProductSales(order) > 0 && <span className="ml-1.5 text-xs font-semibold text-gray-500">{Math.round((profit / orderProductSales(order)) * 1000) / 10}%</span>}
                    </dd>
                  </div>
                );
              })()}
            </dl>
            {!!order.items_missing_cost && (
              <p className="mt-2 text-[11px] text-amber-700">{order.items_missing_cost} piece{order.items_missing_cost === 1 ? '' : 's'} in this order {order.items_missing_cost === 1 ? 'has' : 'have'} no cost price, so profit can't be worked out. Add a cost per item to the product.</p>
            )}
            {order.status === 'cancelled' && <p className="mt-2 text-[11px] text-gray-500">Cancelled orders make no profit.</p>}
            <p className="mt-2 text-[11px] text-gray-400">Shipping charged is left out. Courier and gateway fees are not taken off.</p>
          </Card>

          <Timeline order={order} />
        </div>

        <div className="space-y-4">
          <Card title="Customer">
            <div className="text-sm space-y-2">
              <Link to={`/admin/customers/${order.user_id}`} className="font-semibold text-gray-900 hover:text-primary hover:underline block">
                {order.user?.full_name ?? customerName(order)}
              </Link>
              {order.user?.email && (
                <a href={`mailto:${order.user.email}`} className="flex items-center gap-2 text-primary text-xs break-all"><Mail size={13} /> {order.user.email}</a>
              )}
              {(order.address?.phone || order.user?.phone) && (
                <a href={`tel:${order.address?.phone || order.user?.phone}`} className="flex items-center gap-2 text-gray-700 text-xs"><Phone size={13} /> {order.address?.phone || order.user?.phone}</a>
              )}
              {order.user?.email && (
                <Link to={`/admin/users?q=${encodeURIComponent(order.user.email)}`} className="flex items-center gap-2 text-xs text-gray-500 hover:text-gray-800"><MessageSquare size={13} /> View customer</Link>
              )}
            </div>
          </Card>

          {order.address && (
            <Card title="Shipping address">
              <div className="text-sm text-gray-700 leading-relaxed flex gap-2">
                <MapPin size={14} className="text-gray-400 mt-1 shrink-0" />
                <p>
                  {order.address.full_name}
                  {order.address.address_type && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gray-600">{order.address.address_type}</span>}<br />
                  {order.address.line1}<br />
                  {order.address.line2 && <>{order.address.line2}<br /></>}
                  {order.address.landmark && <>Landmark: {order.address.landmark}<br /></>}
                  {order.address.city}, {order.address.state} {order.address.pincode}<br />
                  {order.address.phone}
                  {order.address.alt_phone && <><br />Alternate: {order.address.alt_phone}</>}
                </p>
              </div>
            </Card>
          )}

          {order.checkout_details && (order.checkout_details.is_gift || order.checkout_details.delivery_instructions || order.checkout_details.gstin || order.checkout_details.whatsapp_updates === false) && (
            <Card title="Customer requests">
              <div className="space-y-2.5 text-sm text-gray-700">
                {order.checkout_details.is_gift && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                    <p className="text-xs font-bold text-amber-900">Gift order{order.checkout_details.hide_prices ? ': no invoice or prices in the package' : ''}</p>
                    {order.checkout_details.gift_message && <p className="mt-1 whitespace-pre-line text-xs italic text-amber-900">&ldquo;{order.checkout_details.gift_message}&rdquo;</p>}
                  </div>
                )}
                {order.checkout_details.delivery_instructions && (
                  <p className="text-xs"><span className="font-semibold text-gray-900">Delivery note:</span> {order.checkout_details.delivery_instructions}</p>
                )}
                {order.checkout_details.gstin && (
                  <p className="text-xs"><span className="font-semibold text-gray-900">GST invoice:</span> {order.checkout_details.business_name} ({order.checkout_details.gstin})</p>
                )}
                {order.checkout_details.whatsapp_updates === false && (
                  <p className="text-xs text-gray-500">Customer opted out of WhatsApp updates.</p>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>

      {modal === 'fulfil' && <FulfilModal order={order} onClose={() => setModal(null)} />}
      {modal === 'refund' && <RefundModal order={order} onClose={() => setModal(null)} />}
      {busy && <Loader2 className="fixed bottom-20 right-6 animate-spin text-primary" />}
    </div>
  );
}
