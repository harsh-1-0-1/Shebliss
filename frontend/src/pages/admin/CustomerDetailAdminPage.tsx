import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, Mail, Phone, Shield, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useCustomer, useUpdateAdminUser, useUpdateCustomer } from '@/hooks/useAdmin';
import { useAuthStore } from '@/store/authStore';
import type { CustomerDetail } from '@/hooks/useAdmin';
import { ORDER_STATUS_COLORS, ORDER_STATUS_LABELS, formatDateTime, formatMoney } from '@/components/admin/orderUi';
import { getApiErrorDetail } from '@/lib/apiError';
import Spinner from '@/components/ui/Spinner';

function NoteCard({ customer }: { customer: CustomerDetail }) {
  const update = useUpdateCustomer(customer.id);
  const [note, setNote] = useState(customer.admin_note ?? '');
  const dirty = note !== (customer.admin_note ?? '');

  async function save() {
    try {
      await update.mutateAsync({ admin_note: note });
      toast.success('Note saved');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not save note'));
    }
  }

  return (
    <div className="bg-white border rounded-xl p-4 space-y-2">
      <h3 className="text-sm font-bold text-gray-800">Notes</h3>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={4}
        maxLength={5000}
        placeholder="Only staff can see this note."
        className="w-full border rounded-lg p-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary-light"
      />
      <div className="flex justify-end">
        <button
          onClick={save}
          disabled={!dirty || update.isPending}
          className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-semibold disabled:opacity-40"
        >
          Save note
        </button>
      </div>
    </div>
  );
}

function TagsCard({ customer }: { customer: CustomerDetail }) {
  const update = useUpdateCustomer(customer.id);
  const [draft, setDraft] = useState('');

  async function saveTags(tags: string[]) {
    try {
      await update.mutateAsync({ tags });
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not update tags'));
    }
  }

  function add() {
    const next = draft.split(',').map((t) => t.trim()).filter(Boolean);
    if (!next.length) return;
    setDraft('');
    saveTags([...customer.tags, ...next]);
  }

  return (
    <div className="bg-white border rounded-xl p-4 space-y-2">
      <h3 className="text-sm font-bold text-gray-800">Tags</h3>
      <div className="flex flex-wrap gap-1.5">
        {customer.tags.length === 0 && <span className="text-xs text-gray-400">No tags yet.</span>}
        {customer.tags.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 text-xs font-semibold pl-2 pr-1 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-100">
            <Link to={`/admin/users?tag=${encodeURIComponent(t)}`} className="hover:underline">{t}</Link>
            <button
              onClick={() => saveTags(customer.tags.filter((x) => x !== t))}
              disabled={update.isPending}
              className="p-0.5 rounded hover:bg-sky-100"
              aria-label={`Remove tag ${t}`}
            >
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1.5">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Add tags, separated by commas"
          className="flex-1 border rounded-lg px-2 py-1.5 text-xs"
        />
        <button onClick={add} disabled={!draft.trim() || update.isPending} className="px-3 py-1.5 border rounded-lg text-xs font-semibold disabled:opacity-40">
          Add
        </button>
      </div>
    </div>
  );
}

export default function CustomerDetailAdminPage() {
  const { id } = useParams();
  const customerId = Number(id);
  const { data: customer, isLoading, isError } = useCustomer(customerId);
  const updateUser = useUpdateAdminUser();
  const currentUserId = useAuthStore((st) => st.user?.id);

  async function toggleStaff() {
    if (!customer) return;
    const next = !customer.is_staff;
    const prompt = next
      ? `Give ${customer.full_name} staff access? They can manage products, inventory, reviews, orders (no refunds or cancellations) and content.`
      : `Remove staff access from ${customer.full_name}?`;
    if (!confirm(prompt)) return;
    try {
      await updateUser.mutateAsync({ id: customer.id, body: { is_staff: next } });
      toast.success(next ? 'Staff access granted' : 'Staff access removed');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not update staff access'));
    }
  }

  if (isLoading) return <Spinner className="py-20" />;
  if (isError || !customer) {
    return (
      <div className="py-20 text-center space-y-2">
        <p className="text-sm text-gray-500">Customer not found.</p>
        <Link to="/admin/users" className="text-xs text-primary hover:underline">Back to customers</Link>
      </div>
    );
  }

  const average = customer.orders_count ? customer.total_spent / customer.orders_count : 0;

  return (
    <div className="space-y-4">
      <div>
        <Link to="/admin/users" className="text-xs text-gray-500 hover:text-primary inline-flex items-center gap-1 mb-1">
          <ArrowLeft size={12} /> Customers
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">{customer.full_name}</h1>
          {customer.is_admin && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
              <Shield size={10} /> Admin
            </span>
          )}
          {customer.is_staff && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
              <Briefcase size={10} /> Staff
            </span>
          )}
          {!customer.is_active && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700">Locked</span>
          )}
          {!customer.is_admin && customer.id !== currentUserId && (
            <button
              onClick={toggleStaff}
              disabled={updateUser.isPending}
              className="ml-auto px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50 disabled:opacity-50"
            >
              <Briefcase size={13} /> {customer.is_staff ? 'Remove staff access' : 'Make staff'}
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500 mt-0.5">
          Customer since {customer.created_at ? formatDateTime(customer.created_at) : '—'}
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['Lifetime spend', formatMoney(customer.total_spent)],
          ['Orders', String(customer.orders_count)],
          ['Average order', formatMoney(average)],
          ['Last order', customer.last_order_at ? formatDateTime(customer.last_order_at) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="bg-white border rounded-xl p-3">
            <span className="text-[11px] text-gray-500 font-bold uppercase tracking-wider block">{label}</span>
            <p className="text-base sm:text-lg font-bold text-gray-900 mt-1">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b bg-gray-50/50">
            <h3 className="text-sm font-bold text-gray-800">Order history</h3>
          </div>
          {customer.orders.length === 0 ? (
            <p className="px-4 py-10 text-center text-xs text-gray-400">No orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-500 border-b">
                    <th className="px-4 py-2.5 font-semibold text-xs">Order</th>
                    <th className="px-4 py-2.5 font-semibold text-xs">Date</th>
                    <th className="px-4 py-2.5 font-semibold text-xs">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-xs">Payment</th>
                    <th className="px-4 py-2.5 font-semibold text-xs text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {customer.orders.map((o) => (
                    <tr key={o.id} className="border-b last:border-0 hover:bg-gray-50/50">
                      <td className="px-4 py-2.5">
                        <Link to={`/admin/orders/${o.id}`} className="font-semibold text-primary hover:underline">#{o.id}</Link>
                        <span className="text-[11px] text-gray-400 ml-1.5">{o.item_count} items</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-500">{formatDateTime(o.created_at)}</td>
                      <td className="px-4 py-2.5">
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${ORDER_STATUS_COLORS[o.status] ?? 'bg-gray-100'}`}>
                          {ORDER_STATUS_LABELS[o.status] ?? o.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-600 capitalize">
                        {o.payment_method === 'cod' ? 'COD' : 'Online'} · {o.payment_status.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-gray-900">{formatMoney(o.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="bg-white border rounded-xl p-4 space-y-2">
            <h3 className="text-sm font-bold text-gray-800">Contact</h3>
            <a href={`mailto:${customer.email}`} className="flex items-center gap-2 text-sm text-primary hover:underline break-all">
              <Mail size={14} /> {customer.email}
            </a>
            {customer.phone && (
              <a href={`tel:${customer.phone}`} className="flex items-center gap-2 text-sm text-gray-700">
                <Phone size={14} /> {customer.phone}
              </a>
            )}
          </div>

          <TagsCard customer={customer} />
          <NoteCard key={customer.admin_note ?? ''} customer={customer} />

          <div className="bg-white border rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-gray-800">Addresses</h3>
            {customer.addresses.length === 0 && <p className="text-xs text-gray-400">No saved addresses.</p>}
            {customer.addresses.map((a) => (
              <div key={a.id} className="text-xs text-gray-700 leading-relaxed border-t first:border-t-0 pt-2 first:pt-0">
                <p className="font-semibold text-gray-900">
                  {a.full_name}
                  {a.is_default && <span className="ml-1.5 text-[10px] font-bold text-primary">Default</span>}
                </p>
                <p>{[a.line1, a.line2].filter(Boolean).join(', ')}</p>
                <p>{[a.city, a.state, a.pincode].filter(Boolean).join(', ')}</p>
                {a.phone && <p className="text-gray-500">{a.phone}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
