import { useRef, useState } from 'react';
import { Check, Copy, Loader2, Search, Trash2, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useDeleteMedia, useMediaLibrary, useUploadMedia } from '@/hooks/useContent';
import type { MediaItem } from '@/hooks/useContent';
import { getApiErrorDetail } from '@/lib/apiError';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import Spinner from '@/components/ui/Spinner';
import OptimizedImage from '@/components/common/OptimizedImage';

export function MediaGrid({ onPick }: { onPick?: (item: MediaItem) => void }) {
  const [search, setSearch] = useState('');
  const [unused, setUnused] = useState(false);
  const [page, setPage] = useState(1);
  const fileRef = useRef<HTMLInputElement>(null);
  const { data, isLoading, isFetching } = useMediaLibrary({ search: search.trim(), unused, page });
  const upload = useUploadMedia();
  const remove = useDeleteMedia();

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      try {
        const item = await upload.mutateAsync(file);
        toast.success(`Uploaded ${item.filename ?? 'image'}`);
      } catch (err) {
        toast.error(getApiErrorDetail(err, `Could not upload ${file.name}`));
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  async function copy(item: MediaItem) {
    if (!item.url) return;
    try {
      await navigator.clipboard.writeText(item.url);
      toast.success('Image URL copied');
    } catch {
      toast.error('Could not copy the URL');
    }
  }

  async function handleDelete(item: MediaItem) {
    if (!confirm('Delete this image permanently?')) return;
    try {
      await remove.mutateAsync(item.key);
      toast.success('Image deleted');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not delete the image'));
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <div className="relative flex-1 sm:max-w-xs">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            placeholder="Search by name or where it's used..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-4 py-2 text-xs border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-primary-light"
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={unused} onChange={(e) => { setUnused(e.target.checked); setPage(1); }} />
          Unused only
        </label>
        {isFetching && <Spinner size={14} />}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="hidden" onChange={(e) => handleFiles(e.target.files)} />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={upload.isPending}
          className="sm:ml-auto px-3.5 py-2 bg-primary text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {upload.isPending ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload images
        </button>
      </div>

      {isLoading ? (
        <Spinner className="py-16" />
      ) : !data?.items.length ? (
        <p className="py-14 text-center text-xs text-gray-400 bg-white border rounded-xl">No images found.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-3">
          {data.items.map((item) => (
            <div key={item.key} className="bg-white border rounded-xl overflow-hidden flex flex-col group">
              <button
                type="button"
                onClick={() => onPick?.(item)}
                className={`aspect-square bg-gray-100 relative ${onPick ? 'cursor-pointer' : 'cursor-default'}`}
                aria-label={onPick ? `Insert ${item.filename ?? 'image'}` : undefined}
              >
                {item.url && <OptimizedImage widths={[400]} sizes="(min-width: 1024px) 200px, 50vw" src={item.url} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
                {onPick && (
                  <span className="absolute inset-0 bg-primary/60 text-white text-xs font-semibold items-center justify-center gap-1 hidden group-hover:flex">
                    <Check size={14} /> Insert
                  </span>
                )}
              </button>
              <div className="p-2 space-y-1 flex-1 flex flex-col">
                <p className="text-[11px] font-semibold text-gray-800 truncate" title={item.key}>{item.filename ?? item.key}</p>
                <p className="text-[10px] text-gray-400 truncate" title={item.used_by.join('\n')}>
                  {item.used_by.length ? `Used: ${item.used_by[0]}${item.used_by.length > 1 ? ` +${item.used_by.length - 1}` : ''}` : 'Not used'}
                </p>
                {!onPick && (
                  <div className="flex gap-1 mt-auto pt-1">
                    <button type="button" onClick={() => copy(item)} className="flex-1 py-1 border rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 hover:bg-gray-50">
                      <Copy size={11} /> URL
                    </button>
                    {item.can_delete && (
                      <button type="button" onClick={() => handleDelete(item)} className="px-2 py-1 border border-red-200 text-red-600 rounded-md hover:bg-red-50" aria-label="Delete image">
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Prev</button>
          <span className="text-xs text-gray-500">Page {page} of {data.pages}</span>
          <button type="button" disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Next</button>
        </div>
      )}
    </div>
  );
}

export function MediaPickerModal({ onPick, onClose }: { onPick: (item: MediaItem) => void; onClose: () => void }) {
  useBodyScrollLock(true);
  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div
        className="bg-gray-50 w-full sm:max-w-5xl max-h-[90vh] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Choose an image"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b bg-white rounded-t-2xl">
          <h2 className="text-sm font-bold text-gray-900">Choose an image</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="p-4 overflow-y-auto">
          <MediaGrid onPick={(item) => { onPick(item); onClose(); }} />
        </div>
      </div>
    </div>
  );
}
