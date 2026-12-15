import { useState } from 'react';
import { Download, Loader2, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { downloadCsv, useNewsletterSubscribers } from '@/hooks/useAdmin';
import type { NewsletterStatus } from '@/hooks/useAdmin';
import { formatDateTime } from '@/components/admin/orderUi';
import Spinner from '@/components/ui/Spinner';

const TABS: { value: NewsletterStatus; label: string }[] = [
  { value: 'subscribed', label: 'Subscribed' },
  { value: 'unsubscribed', label: 'Unsubscribed' },
  { value: 'all', label: 'All' },
];

export default function NewsletterAdminPage() {
  const [status, setStatus] = useState<NewsletterStatus>('subscribed');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const { data, isLoading, isFetching } = useNewsletterSubscribers({ status, search: search.trim() || undefined, page });

  async function handleExport() {
    setExporting(true);
    try {
      await downloadCsv('/admin/newsletter/export', { status, search: search.trim() }, 'newsletter.csv');
    } catch {
      toast.error('Export failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Newsletter</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            {data ? `${data.active_total} active subscriber${data.active_total === 1 ? '' : 's'}. ` : ''}
            People who signed up from the store footer. Export the list to send campaigns from your email tool.
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="px-4 py-2.5 border bg-white text-gray-700 hover:bg-gray-50 text-sm rounded-lg font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Export CSV
        </button>
      </div>

      <div className="bg-white p-3 border rounded-xl flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => { setStatus(t.value); setPage(1); }}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg ${status === t.value ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 w-full md:max-w-xs">
          {isFetching && <Spinner size={14} />}
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              placeholder="Search email..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="w-full pl-9 pr-4 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-light"
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border overflow-x-auto shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 border-b bg-gray-50">
              <th className="px-4 py-3 font-semibold text-xs">Email</th>
              <th className="px-4 py-3 font-semibold text-xs">Source</th>
              <th className="px-4 py-3 font-semibold text-xs">Subscribed</th>
              <th className="px-4 py-3 font-semibold text-xs">Status</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={4}><Spinner className="py-12" /></td></tr>
            ) : !data?.items.length ? (
              <tr><td colSpan={4} className="px-4 py-12 text-center text-gray-400 text-xs">No subscribers yet.</td></tr>
            ) : (
              data.items.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-4 py-2.5 font-medium text-gray-900 break-all">{s.email}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-500 capitalize">{s.source ?? '—'}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-500">{formatDateTime(s.subscribed_at)}</td>
                  <td className="px-4 py-2.5">
                    {s.unsubscribed_at ? (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        Unsubscribed {formatDateTime(s.unsubscribed_at)}
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-green-50 text-green-700">Subscribed</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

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
