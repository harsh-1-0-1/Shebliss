import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BellRing, CheckCircle2, Loader2, Mail, MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAbandonedCheckouts, useSendAbandonedReminder } from '@/hooks/useAdmin';
import { getApiErrorDetail } from '@/lib/apiError';
import { customerName, formatDateTime, formatMoney } from '@/components/admin/orderUi';
import type { Order } from '@/types';

function whatsappLink(order: Order): string | null {
  const raw = order.address?.phone || order.user?.phone;
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  const items = order.items.map((i) => i.product_name).filter(Boolean).join(', ');
  const text = `Hi ${customerName(order)}, we noticed you didn't finish your order${items ? ` for ${items}` : ''}. Can we help you complete it?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export default function AbandonedCheckoutsAdminPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useAbandonedCheckouts(page);
  const remind = useSendAbandonedReminder();

  async function sendReminder(order: Order) {
    if (order.reminder_sent_at && !confirm('A reminder was already sent. Send another one?')) return;
    try {
      await remind.mutateAsync(order.id);
      toast.success('Reminder email sent');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not send the reminder'));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <Link to="/admin/orders" className="p-1.5 mt-0.5 rounded-lg hover:bg-gray-200 text-gray-500"><ArrowLeft size={18} /></Link>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Abandoned checkouts</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Customers who started an online payment but didn't finish it. Automatic reminder emails can be turned on in{' '}
            <Link to="/admin/settings" className="text-primary hover:underline">Settings → Emails</Link>.
          </p>
        </div>
      </div>

      <div className="bg-white border rounded-xl shadow-sm divide-y">
        {isLoading ? (
          <p className="text-center text-gray-400 py-12 text-sm">Loading...</p>
        ) : !data?.items.length ? (
          <p className="text-center text-gray-400 py-12 text-sm">No abandoned checkouts.</p>
        ) : (
          data.items.map((o) => {
            const wa = whatsappLink(o);
            return (
              <div key={o.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-gray-900 text-sm">{customerName(o)}</span>
                    <span className="text-[11px] text-gray-400">#{o.id} · {formatDateTime(o.created_at)}</span>
                    {o.reminder_sent_at && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 inline-flex items-center gap-1">
                        <CheckCircle2 size={11} /> Reminder sent {formatDateTime(o.reminder_sent_at)}
                      </span>
                    )}
                    {o.payment_status === 'failed' && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">Payment failed</span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mt-1 truncate">
                    {o.items.map((i) => `${i.product_name ?? 'Item'} × ${i.quantity}`).join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-bold text-gray-900 text-sm mr-2">{formatMoney(o.total_amount)}</span>
                  {wa && (
                    <a href={wa} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 border rounded-lg text-xs font-semibold text-green-700 flex items-center gap-1 hover:bg-green-50">
                      <MessageCircle size={13} /> WhatsApp
                    </a>
                  )}
                  {o.user?.email && (
                    <button
                      onClick={() => sendReminder(o)}
                      disabled={remind.isPending && remind.variables === o.id}
                      className="px-3 py-1.5 border rounded-lg text-xs font-semibold text-primary flex items-center gap-1 hover:bg-primary/5 disabled:opacity-50"
                    >
                      {remind.isPending && remind.variables === o.id ? <Loader2 size={13} className="animate-spin" /> : <BellRing size={13} />}
                      Send reminder
                    </button>
                  )}
                  {o.user?.email && (
                    <a href={`mailto:${o.user.email}`} className="px-3 py-1.5 border rounded-lg text-xs font-semibold text-gray-700 flex items-center gap-1 hover:bg-gray-50">
                      <Mail size={13} /> Email
                    </a>
                  )}
                </div>
              </div>
            );
          })
        )}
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
