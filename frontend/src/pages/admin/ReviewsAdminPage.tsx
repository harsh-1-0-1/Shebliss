import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Search, ShieldCheck, Star, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAdminReviews, useBulkReviews } from '@/hooks/useAdmin';
import type { ReviewStatusName } from '@/hooks/useAdmin';
import { formatDateTime } from '@/components/admin/orderUi';
import Spinner from '@/components/ui/Spinner';

const TABS: { value: ReviewStatusName; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'published', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

type ReviewAction = 'approve' | 'reject' | 'pending' | 'delete';

const ACTION_DONE: Record<ReviewAction, string> = {
  approve: 'approved',
  reject: 'rejected',
  pending: 'moved to pending',
  delete: 'deleted',
};

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={13} className={n <= rating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'} />
      ))}
    </span>
  );
}

export default function ReviewsAdminPage() {
  const [status, setStatus] = useState<ReviewStatusName>('pending');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const { data, isLoading, isFetching } = useAdminReviews({ status, search: search.trim() || undefined, page });
  const bulk = useBulkReviews();
  const items = data?.items ?? [];
  const allSelected = items.length > 0 && items.every((r) => selected.has(r.id));

  async function run(ids: number[], action: ReviewAction) {
    if (!ids.length) return;
    if (action === 'delete' && !confirm(`Delete ${ids.length} review(s) permanently?`)) return;
    try {
      const { updated } = await bulk.mutateAsync({ ids, action });
      toast.success(`${updated} review(s) ${ACTION_DONE[action]}`);
      setSelected(new Set());
    } catch {
      toast.error('Could not update reviews');
    }
  }

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function switchTab(value: ReviewStatusName) {
    setStatus(value);
    setPage(1);
    setSelected(new Set());
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Reviews</h1>
        <p className="text-xs text-gray-500 mt-0.5">Approved reviews show on product pages. Pending and rejected ones stay hidden.</p>
      </div>

      <div className="bg-white p-3 border rounded-xl flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => switchTab(t.value)}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 ${
                status === t.value ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {t.label}
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-gray-100 text-gray-600 text-[10px] flex items-center justify-center">
                {data?.counts[t.value] ?? 0}
              </span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 w-full md:max-w-xs">
          {isFetching && <Spinner size={14} />}
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              placeholder="Search product, customer or text..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full pl-9 pr-4 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-light"
            />
          </div>
        </div>
      </div>

      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-1">
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((r) => r.id)))}
            />
            Select all on page
          </label>
          {selected.size > 0 && (
            <>
              <span className="text-xs font-semibold text-gray-800 ml-2">{selected.size} selected</span>
              {status !== 'published' && (
                <button onClick={() => run([...selected], 'approve')} className="px-3 py-1.5 border border-green-200 text-green-700 rounded-lg text-xs font-semibold hover:bg-green-50">
                  Approve
                </button>
              )}
              {status !== 'rejected' && (
                <button onClick={() => run([...selected], 'reject')} className="px-3 py-1.5 border rounded-lg text-xs font-semibold hover:bg-gray-50">
                  Reject
                </button>
              )}
              <button onClick={() => run([...selected], 'delete')} className="px-3 py-1.5 border border-red-200 text-red-700 rounded-lg text-xs font-semibold hover:bg-red-50">
                Delete
              </button>
            </>
          )}
        </div>
      )}

      {isLoading ? (
        <Spinner className="py-16" />
      ) : !items.length ? (
        <div className="bg-white border rounded-xl py-14 text-center text-xs text-gray-400">No {TABS.find((t) => t.value === status)?.label.toLowerCase()} reviews.</div>
      ) : (
        <div className="space-y-2">
          {items.map((r) => (
            <div key={r.id} className={`bg-white border rounded-xl p-4 flex gap-3 ${selected.has(r.id) ? 'border-primary/40 bg-primary/5' : ''}`}>
              <input type="checkbox" className="mt-1" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select review ${r.id}`} />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Stars rating={r.rating} />
                  {r.title && <span className="text-sm font-semibold text-gray-900">{r.title}</span>}
                  {r.is_verified_purchase && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-green-700 bg-green-50 px-1.5 py-0.5 rounded">
                      <ShieldCheck size={11} /> Verified purchase
                    </span>
                  )}
                  {r.reported_count > 0 && (
                    <span className="text-[10px] font-semibold text-red-700 bg-red-50 px-1.5 py-0.5 rounded">Reported {r.reported_count}×</span>
                  )}
                </div>
                {r.body && <p className="text-sm text-gray-700 whitespace-pre-line">{r.body}</p>}
                <p className="text-[11px] text-gray-400">
                  {r.user_id ? (
                    <Link to={`/admin/customers/${r.user_id}`} className="text-primary hover:underline">{r.author_name}</Link>
                  ) : (
                    r.author_name
                  )}{' '}
                  on{' '}
                  <a href={`/products/${r.product_slug}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {r.product_name}
                  </a>{' '}
                  · {formatDateTime(r.created_at)}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-1 shrink-0">
                {r.status !== 'published' && (
                  <button onClick={() => run([r.id], 'approve')} title="Approve" className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg">
                    <Check size={16} />
                  </button>
                )}
                {r.status !== 'rejected' && (
                  <button onClick={() => run([r.id], 'reject')} title="Reject" className="p-1.5 text-gray-500 hover:bg-gray-100 rounded-lg">
                    <X size={16} />
                  </button>
                )}
                <button onClick={() => run([r.id], 'delete')} title="Delete" className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg">
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Prev</button>
          <span className="text-xs text-gray-500">Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Next</button>
        </div>
      )}
    </div>
  );
}
