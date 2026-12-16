import { useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { Edit2, ExternalLink, Image as ImageIcon, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAdminPages, useDeletePage, useSavePage } from '@/hooks/useContent';
import type { CmsPage, CmsPageInput } from '@/hooks/useContent';
import { MediaPickerModal } from '@/components/admin/MediaLibrary';
import { formatDateTime } from '@/components/admin/orderUi';
import { getApiErrorDetail } from '@/lib/apiError';
import Spinner from '@/components/ui/Spinner';

const EMPTY: CmsPageInput = { title: '', slug: null, body: '', is_published: false, seo_title: null, seo_description: null };

function inputClass() {
  return 'w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary-light';
}

function PageEditor({ page, onClose }: { page: CmsPage | null; onClose: () => void }) {
  const [form, setForm] = useState<CmsPageInput>(
    page
      ? { title: page.title, slug: page.slug, body: page.body, is_published: page.is_published, seo_title: page.seo_title, seo_description: page.seo_description }
      : EMPTY,
  );
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [picking, setPicking] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const save = useSavePage();
  const set = (patch: Partial<CmsPageInput>) => setForm((f) => ({ ...f, ...patch }));

  function insertImage(url: string | null, name: string | null) {
    if (!url) return;
    const snippet = `![${name ?? 'image'}](${url})`;
    const el = bodyRef.current;
    const start = el?.selectionStart ?? form.body.length;
    const end = el?.selectionEnd ?? form.body.length;
    set({ body: `${form.body.slice(0, start)}${snippet}${form.body.slice(end)}` });
    setTab('write');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await save.mutateAsync({
        id: page?.id ?? null,
        body: { ...form, slug: form.slug?.trim() || null, seo_title: form.seo_title?.trim() || null, seo_description: form.seo_description?.trim() || null },
      });
      toast.success(page ? 'Page saved' : 'Page created');
      onClose();
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not save the page'));
    }
  }

  return (
    <form onSubmit={submit} className="bg-white border rounded-xl shadow-sm p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-gray-900">{page ? `Edit "${page.title}"` : 'New page'}</h2>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close"><X size={16} /></button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-gray-700">Title *</span>
          <input required value={form.title} onChange={(e) => set({ title: e.target.value })} className={inputClass()} maxLength={255} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-gray-700">Address</span>
          <div className="flex items-center border rounded-lg overflow-hidden focus-within:ring-1 focus-within:ring-primary-light">
            <span className="px-2.5 text-xs text-gray-400 bg-gray-50 self-stretch flex items-center border-r">/pages/</span>
            <input value={form.slug ?? ''} onChange={(e) => set({ slug: e.target.value })} placeholder="made from the title" className="flex-1 px-2 py-2 text-sm focus:outline-none" />
          </div>
        </label>
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-1">
          {(['write', 'preview'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize ${tab === t ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100'}`}>
              {t}
            </button>
          ))}
          <button type="button" onClick={() => setPicking(true)} className="ml-auto px-3 py-1.5 border rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50">
            <ImageIcon size={13} /> Insert image
          </button>
        </div>
        {tab === 'write' ? (
          <textarea
            ref={bodyRef}
            value={form.body}
            onChange={(e) => set({ body: e.target.value })}
            rows={16}
            className={`${inputClass()} font-mono text-[13px]`}
            placeholder={'## Heading\n\nWrite in Markdown: **bold**, _italic_, [links](https://...), lists with - item'}
          />
        ) : (
          <div className="border rounded-lg p-4 min-h-[300px] prose max-w-none prose-sm">
            <Markdown>{form.body || '_Nothing to preview yet._'}</Markdown>
          </div>
        )}
        <p className="text-[11px] text-gray-400">Formatting uses Markdown. The page title is shown above the content automatically.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-gray-700">SEO title</span>
          <input value={form.seo_title ?? ''} onChange={(e) => set({ seo_title: e.target.value })} className={inputClass()} maxLength={255} placeholder="Defaults to the page title" />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-gray-700">SEO description</span>
          <input value={form.seo_description ?? ''} onChange={(e) => set({ seo_description: e.target.value })} className={inputClass()} maxLength={500} />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.is_published} onChange={(e) => set({ is_published: e.target.checked })} />
          Published (visible on the store)
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 border rounded-lg text-sm font-semibold text-gray-600">Cancel</button>
          <button type="submit" disabled={save.isPending} className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-semibold flex items-center gap-2 disabled:opacity-50">
            {save.isPending && <Loader2 size={14} className="animate-spin" />} Save page
          </button>
        </div>
      </div>

      {picking && <MediaPickerModal onClose={() => setPicking(false)} onPick={(item) => insertImage(item.url, item.filename)} />}
    </form>
  );
}

export default function PagesAdminPage() {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CmsPage | null | 'new'>(null);
  const { data: pages = [], isLoading } = useAdminPages(search.trim());
  const remove = useDeletePage();

  async function handleDelete(page: CmsPage) {
    if (!confirm(`Delete "${page.title}"? Links to /pages/${page.slug} will stop working.`)) return;
    try {
      await remove.mutateAsync(page.id);
      toast.success('Page deleted');
    } catch {
      toast.error('Could not delete the page');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Pages</h1>
          <p className="text-xs text-gray-500 mt-0.5">About, FAQ-style and policy pages. Published policy pages are linked in the store footer.</p>
        </div>
        {!editing && (
          <button onClick={() => setEditing('new')} className="px-4 py-2.5 bg-primary text-white text-sm rounded-lg font-semibold flex items-center justify-center gap-2">
            <Plus size={16} /> Add page
          </button>
        )}
      </div>

      {editing && <PageEditor key={editing === 'new' ? 'new' : editing.id} page={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}

      <div className="relative w-full sm:max-w-xs">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input placeholder="Search pages..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full pl-9 pr-4 py-2 text-xs border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-primary-light" />
      </div>

      <div className="bg-white border rounded-xl shadow-sm overflow-hidden">
        {isLoading ? (
          <Spinner className="py-12" />
        ) : !pages.length ? (
          <p className="py-12 text-center text-xs text-gray-400">No pages yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500 border-b bg-gray-50">
                <th className="px-4 py-3 font-semibold text-xs">Title</th>
                <th className="px-4 py-3 font-semibold text-xs hidden sm:table-cell">Updated</th>
                <th className="px-4 py-3 font-semibold text-xs">Status</th>
                <th className="px-4 py-3 w-28" />
              </tr>
            </thead>
            <tbody>
              {pages.map((p) => (
                <tr key={p.id} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-gray-900">{p.title}</p>
                    <p className="text-[11px] text-gray-400">/pages/{p.slug}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 hidden sm:table-cell">{formatDateTime(p.updated_at)}</td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${p.is_published ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                      {p.is_published ? 'Published' : 'Draft'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {p.is_published && (
                        <a href={`/pages/${p.slug}`} target="_blank" rel="noreferrer" className="p-1.5 text-gray-400 hover:text-primary rounded-lg hover:bg-gray-50" title="View on store">
                          <ExternalLink size={14} />
                        </a>
                      )}
                      <button onClick={() => setEditing(p)} className="p-1.5 text-gray-400 hover:text-primary rounded-lg hover:bg-gray-50" title="Edit">
                        <Edit2 size={14} />
                      </button>
                      <button onClick={() => handleDelete(p)} className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50" title="Delete">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
