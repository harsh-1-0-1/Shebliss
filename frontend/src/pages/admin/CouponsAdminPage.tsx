import { useState } from 'react';
import { Edit2, Gift, Loader2, Percent, Plus, Tag, Trash2, Truck, X, Zap } from 'lucide-react';
import toast from 'react-hot-toast';

import {
  useAdminProducts,
  useCoupons,
  useCreateCoupon,
  useDeleteCoupon,
  useToggleCoupon,
  useUpdateCoupon,
  type Coupon,
  type DiscountInput,
  type DiscountKind,
  type DiscountMethod,
  type DiscountScope,
  type DiscountStatus,
} from '@/hooks/useAdmin';
import { useCategoriesAdmin } from '@/hooks/useCategories';
import { getApiErrorDetail } from '@/lib/apiError';

interface FormState {
  method: DiscountMethod;
  code: string;
  title: string;
  kind: DiscountKind;
  discount_type: 'percent' | 'fixed';
  value: string;
  scope: DiscountScope;
  scope_ids: number[];
  min_order_amount: string;
  max_discount_amount: string;
  usage_limit: string;
  once_per_customer: boolean;
  combinable: boolean;
  buy_quantity: string;
  get_quantity: string;
  is_active: boolean;
  valid_from: string;
  valid_until: string;
}

const EMPTY_FORM: FormState = {
  method: 'code',
  code: '',
  title: '',
  kind: 'amount',
  discount_type: 'percent',
  value: '',
  scope: 'order',
  scope_ids: [],
  min_order_amount: '0',
  max_discount_amount: '',
  usage_limit: '',
  once_per_customer: false,
  combinable: false,
  buy_quantity: '2',
  get_quantity: '1',
  is_active: true,
  valid_from: '',
  valid_until: '',
};

const STATUS_STYLES: Record<DiscountStatus, string> = {
  active: 'bg-green-50 text-green-700 border-green-200',
  scheduled: 'bg-sky-50 text-sky-700 border-sky-200',
  expired: 'bg-gray-100 text-gray-500 border-gray-200',
  disabled: 'bg-gray-100 text-gray-500 border-gray-200',
  used_up: 'bg-amber-50 text-amber-700 border-amber-200',
};

const STATUS_LABELS: Record<DiscountStatus, string> = {
  active: 'Active',
  scheduled: 'Scheduled',
  expired: 'Expired',
  disabled: 'Paused',
  used_up: 'Limit reached',
};

const KINDS: { value: DiscountKind; label: string; icon: typeof Percent }[] = [
  { value: 'amount', label: 'Amount off', icon: Percent },
  { value: 'bxgy', label: 'Buy X get Y', icon: Gift },
  { value: 'free_shipping', label: 'Free shipping', icon: Truck },
];

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function couponToForm(c: Coupon): FormState {
  return {
    method: c.method,
    code: c.code ?? '',
    title: c.title ?? '',
    kind: c.kind,
    discount_type: c.discount_type,
    value: c.kind === 'free_shipping' ? '' : String(c.value),
    scope: c.scope,
    scope_ids: c.scope_ids ?? [],
    min_order_amount: String(c.min_order_amount ?? 0),
    max_discount_amount: c.max_discount_amount != null ? String(c.max_discount_amount) : '',
    usage_limit: c.usage_limit != null ? String(c.usage_limit) : '',
    once_per_customer: c.once_per_customer,
    combinable: c.combinable,
    buy_quantity: String(c.buy_quantity ?? 2),
    get_quantity: String(c.get_quantity ?? 1),
    is_active: c.is_active,
    valid_from: toLocalInput(c.valid_from),
    valid_until: toLocalInput(c.valid_until),
  };
}

function formToInput(f: FormState): DiscountInput {
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  return {
    method: f.method,
    code: f.method === 'code' ? f.code.trim().toUpperCase() : null,
    title: f.title.trim() || null,
    kind: f.kind,
    discount_type: f.kind === 'bxgy' ? 'percent' : f.discount_type,
    value: f.kind === 'free_shipping' ? 0 : Number(f.value || 0),
    scope: f.scope,
    scope_ids: f.scope === 'order' ? null : f.scope_ids,
    min_order_amount: Number(f.min_order_amount || 0),
    max_discount_amount: num(f.max_discount_amount),
    usage_limit: num(f.usage_limit),
    once_per_customer: f.once_per_customer,
    combinable: f.combinable,
    buy_quantity: f.kind === 'bxgy' ? num(f.buy_quantity) : null,
    get_quantity: f.kind === 'bxgy' ? num(f.get_quantity) : null,
    is_active: f.is_active,
    valid_from: f.valid_from ? new Date(f.valid_from).toISOString() : null,
    valid_until: f.valid_until ? new Date(f.valid_until).toISOString() : null,
  };
}

function describe(c: Coupon): string {
  const target =
    c.scope === 'order' ? 'entire order' : `${c.scope_ids?.length ?? 0} ${c.scope === 'products' ? 'product(s)' : 'collection(s)'}`;
  if (c.kind === 'free_shipping') return 'Free shipping';
  if (c.kind === 'bxgy') {
    const off = c.value >= 100 ? 'free' : `${c.value}% off`;
    return `Buy ${c.buy_quantity} get ${c.get_quantity} ${off} · ${target}`;
  }
  const amount = c.discount_type === 'percent' ? `${c.value}% off` : `₹${c.value} off`;
  return `${amount} · ${target}`;
}

function inputClass() {
  return 'w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary-light';
}

function Field({ label, hint, group, children }: { label: string; hint?: string; group?: boolean; children: React.ReactNode }) {
  const Wrapper = group ? 'div' : 'label';
  return (
    <Wrapper className="block space-y-1" {...(group ? { role: 'group', 'aria-label': label } : {})}>
      <span className="text-xs font-semibold text-gray-700">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400">{hint}</span>}
    </Wrapper>
  );
}

function ScopePicker({ form, set }: { form: FormState; set: (patch: Partial<FormState>) => void }) {
  const [search, setSearch] = useState('');
  const { data: categories } = useCategoriesAdmin();
  const { data: products } = useAdminProducts({ search: search || undefined, status: 'all', limit: 20, page: 1 });
  const toggle = (id: number) =>
    set({ scope_ids: form.scope_ids.includes(id) ? form.scope_ids.filter((x) => x !== id) : [...form.scope_ids, id] });

  if (form.scope === 'order') return null;
  if (form.scope === 'categories') {
    return (
      <div className="border rounded-lg p-2 max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
        {(categories ?? []).map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-xs px-1.5 py-1 rounded hover:bg-gray-50">
            <input type="checkbox" checked={form.scope_ids.includes(c.id)} onChange={() => toggle(c.id)} />
            {c.name}
          </label>
        ))}
      </div>
    );
  }
  return (
    <div className="border rounded-lg p-2 space-y-2">
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products..." className={inputClass()} />
      <div className="max-h-48 overflow-y-auto space-y-0.5">
        {(products?.items ?? []).map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-xs px-1.5 py-1 rounded hover:bg-gray-50">
            <input type="checkbox" checked={form.scope_ids.includes(p.id)} onChange={() => toggle(p.id)} />
            <span className="truncate">{p.name}</span>
            <span className="ml-auto text-gray-400">₹{p.price}</span>
          </label>
        ))}
      </div>
      <p className="text-[11px] text-gray-500">{form.scope_ids.length} selected</p>
    </div>
  );
}

function DiscountForm({ initial, editingId, onClose }: { initial: FormState; editingId: number | null; onClose: () => void }) {
  const [form, setForm] = useState<FormState>(initial);
  const createMutation = useCreateCoupon();
  const updateMutation = useUpdateCoupon();
  const saving = createMutation.isPending || updateMutation.isPending;
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = formToInput(form);
    try {
      if (editingId) {
        await updateMutation.mutateAsync({ id: editingId, body });
        toast.success('Discount updated');
      } else {
        await createMutation.mutateAsync(body);
        toast.success('Discount created');
      }
      onClose();
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      const message = Array.isArray(detail)
        ? detail.map((d: { msg?: string }) => (d.msg ?? '').replace('Value error, ', '')).join('; ')
        : getApiErrorDetail(err, 'Could not save discount');
      toast.error(message);
    }
  }

  return (
    <form onSubmit={submit} className="bg-white border rounded-xl shadow-sm p-5 space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-gray-900">{editingId ? 'Edit discount' : 'New discount'}</h2>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="How it applies" group>
          <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
            {(['code', 'automatic'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set({ method: m })}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 ${form.method === m ? 'bg-white text-primary shadow-xs' : 'text-gray-600'}`}
              >
                {m === 'code' ? <Tag size={13} /> : <Zap size={13} />}
                {m === 'code' ? 'Discount code' : 'Automatic'}
              </button>
            ))}
          </div>
        </Field>
        {form.method === 'code' ? (
          <Field label="Code *" hint="Customers type this at checkout.">
            <input value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} className={inputClass()} placeholder="DIWALI20" maxLength={50} />
          </Field>
        ) : (
          <Field label="Title *" hint="Shown to customers in the cart and checkout.">
            <input value={form.title} onChange={(e) => set({ title: e.target.value })} className={inputClass()} placeholder="Winter sale" maxLength={120} />
          </Field>
        )}
      </div>

      <Field label="Type" group>
        <div className="grid grid-cols-3 gap-2">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => set({ kind: k.value })}
              className={`border rounded-lg py-2.5 text-xs font-semibold flex flex-col items-center gap-1 ${form.kind === k.value ? 'border-primary bg-primary/5 text-primary' : 'text-gray-600 hover:bg-gray-50'}`}
            >
              <k.icon size={16} />
              {k.label}
            </button>
          ))}
        </div>
      </Field>

      {form.kind === 'amount' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Discount">
            <select value={form.discount_type} onChange={(e) => set({ discount_type: e.target.value as 'percent' | 'fixed' })} className={inputClass()}>
              <option value="percent">Percentage (%)</option>
              <option value="fixed">Fixed amount (₹)</option>
            </select>
          </Field>
          <Field label={form.discount_type === 'percent' ? 'Percent off *' : 'Amount off (₹) *'}>
            <input type="number" min={0} step="0.01" value={form.value} onChange={(e) => set({ value: e.target.value })} className={inputClass()} />
          </Field>
          <Field label="Max saving (₹)" hint="Optional cap.">
            <input type="number" min={0} value={form.max_discount_amount} onChange={(e) => set({ max_discount_amount: e.target.value })} className={inputClass()} />
          </Field>
        </div>
      )}

      {form.kind === 'bxgy' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Customer buys">
            <input type="number" min={1} max={100} value={form.buy_quantity} onChange={(e) => set({ buy_quantity: e.target.value })} className={inputClass()} />
          </Field>
          <Field label="Customer gets">
            <input type="number" min={1} max={100} value={form.get_quantity} onChange={(e) => set({ get_quantity: e.target.value })} className={inputClass()} />
          </Field>
          <Field label="At % off" hint="100 = free. The cheapest qualifying items are discounted.">
            <input type="number" min={1} max={100} value={form.value} onChange={(e) => set({ value: e.target.value })} className={inputClass()} placeholder="100" />
          </Field>
        </div>
      )}

      {form.kind === 'free_shipping' && (
        <p className="text-xs text-gray-500 bg-gray-50 border rounded-lg p-3">Removes the shipping charge when the conditions below are met.</p>
      )}

      <Field label="Applies to" group>
        <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
          {(
            [
              ['order', 'Entire order'],
              ['categories', 'Collections'],
              ['products', 'Products'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => set({ scope: value, scope_ids: value === form.scope ? form.scope_ids : [] })}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md ${form.scope === value ? 'bg-white text-primary shadow-xs' : 'text-gray-600'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </Field>
      <ScopePicker form={form} set={set} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Minimum order (₹)">
          <input type="number" min={0} value={form.min_order_amount} onChange={(e) => set({ min_order_amount: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Total usage limit" hint="Leave empty for unlimited.">
          <input type="number" min={1} value={form.usage_limit} onChange={(e) => set({ usage_limit: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Starts">
          <input type="datetime-local" value={form.valid_from} onChange={(e) => set({ valid_from: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Ends">
          <input type="datetime-local" value={form.valid_until} onChange={(e) => set({ valid_until: e.target.value })} className={inputClass()} />
        </Field>
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.once_per_customer} onChange={(e) => set({ once_per_customer: e.target.checked })} />
          Limit to one use per customer
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.combinable} onChange={(e) => set({ combinable: e.target.checked })} />
          Can combine with other discounts (both sides must allow it)
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.is_active} onChange={(e) => set({ is_active: e.target.checked })} />
          Active
        </label>
      </div>

      <div className="flex justify-end gap-2 pt-2 border-t">
        <button type="button" onClick={onClose} className="px-4 py-2 border rounded-lg text-sm font-semibold text-gray-600">Cancel</button>
        <button type="submit" disabled={saving} className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-semibold flex items-center gap-2 disabled:opacity-50">
          {saving && <Loader2 size={14} className="animate-spin" />}
          {editingId ? 'Save changes' : 'Create discount'}
        </button>
      </div>
    </form>
  );
}

export default function CouponsAdminPage() {
  const { data: coupons = [], isLoading } = useCoupons();
  const toggleMutation = useToggleCoupon();
  const deleteMutation = useDeleteCoupon();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [filter, setFilter] = useState<'all' | DiscountStatus>('all');

  const shown = filter === 'all' ? coupons : coupons.filter((c) => c.status === filter);
  const counts = coupons.reduce<Record<string, number>>((acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }), {});

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(c: Coupon) {
    setEditing(c);
    setFormOpen(true);
  }

  async function handleDelete(c: Coupon) {
    if (!confirm(`Delete "${c.code ?? c.title}"? This cannot be undone.`)) return;
    try {
      await deleteMutation.mutateAsync(c.id);
      toast.success('Discount deleted');
    } catch {
      toast.error('Could not delete discount');
    }
  }

  async function handleToggle(id: number) {
    try {
      await toggleMutation.mutateAsync(id);
    } catch {
      toast.error('Could not update discount');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Discounts</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Codes customers enter at checkout, and automatic discounts that apply on their own. The best automatic discount wins.
          </p>
        </div>
        {!formOpen && (
          <button onClick={openCreate} className="px-4 py-2.5 bg-primary text-white text-sm rounded-lg font-semibold flex items-center justify-center gap-2 hover:bg-primary/95 transition shrink-0">
            <Plus size={16} /> Create discount
          </button>
        )}
      </div>

      {formOpen && (
        <DiscountForm
          key={editing?.id ?? 'new'}
          initial={editing ? couponToForm(editing) : EMPTY_FORM}
          editingId={editing?.id ?? null}
          onClose={() => { setFormOpen(false); setEditing(null); }}
        />
      )}

      <div className="flex flex-wrap gap-1">
        {(['all', 'active', 'scheduled', 'expired', 'disabled', 'used_up'] as const).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${filter === s ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            {s === 'all' ? 'All' : STATUS_LABELS[s]}
            <span className="ml-1 text-gray-400">{s === 'all' ? coupons.length : counts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="py-12 text-center text-gray-400 text-sm">Loading discounts...</div>
        ) : shown.length === 0 ? (
          <div className="py-12 text-center text-gray-400 text-sm">No discounts here yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b text-gray-500 bg-gray-50/50">
                  <th className="p-3 font-semibold">Discount</th>
                  <th className="p-3 font-semibold">Details</th>
                  <th className="p-3 font-semibold">Conditions</th>
                  <th className="p-3 font-semibold text-center">Used</th>
                  <th className="p-3 font-semibold text-center">Status</th>
                  <th className="p-3 font-semibold text-right w-28">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-gray-50/50 align-top">
                    <td className="p-3">
                      <span className="flex items-center gap-1.5 font-bold text-gray-900">
                        {c.method === 'automatic' ? <Zap size={13} className="text-amber-500 shrink-0" /> : <Tag size={13} className="text-primary-light shrink-0" />}
                        {c.code ?? c.title}
                      </span>
                      <span className="text-[11px] text-gray-400">{c.method === 'automatic' ? 'Automatic' : c.title || 'Code'}</span>
                    </td>
                    <td className="p-3 text-gray-700">{describe(c)}{c.max_discount_amount != null && ` · max ₹${c.max_discount_amount}`}</td>
                    <td className="p-3 text-gray-500 space-y-0.5">
                      {c.min_order_amount > 0 && <div>Min order ₹{c.min_order_amount}</div>}
                      {c.once_per_customer && <div>Once per customer</div>}
                      {c.combinable && <div>Combinable</div>}
                      {(c.valid_from || c.valid_until) && (
                        <div className="whitespace-nowrap">
                          {c.valid_from ? new Date(c.valid_from).toLocaleDateString() : '…'} → {c.valid_until ? new Date(c.valid_until).toLocaleDateString() : '…'}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-center font-bold text-primary whitespace-nowrap">
                      {c.times_used}{c.usage_limit ? ` / ${c.usage_limit}` : ''}
                    </td>
                    <td className="p-3 text-center">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${STATUS_STYLES[c.status]}`}>{STATUS_LABELS[c.status]}</span>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => handleToggle(c.id)} className="px-2 py-1 text-[11px] font-semibold border rounded-lg hover:bg-gray-50">
                          {c.is_active ? 'Pause' : 'Resume'}
                        </button>
                        <button onClick={() => openEdit(c)} className="p-1.5 text-blue-400 hover:text-blue-600 rounded-lg hover:bg-blue-50" title="Edit">
                          <Edit2 size={13} />
                        </button>
                        <button onClick={() => handleDelete(c)} className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50" title="Delete">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
