import { useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, GripVertical, Plus, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';

import { useAdminProducts } from '@/hooks/useAdmin';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import {
  useAdminHomeSections,
  useDeleteHomeSection,
  useReorderHomeSections,
  useSaveHomeSection,
} from '@/hooks/useHomeSections';
import { getApiErrorDetail } from '@/lib/apiError';
import { PLACEHOLDER_IMAGE } from '@/lib/branding';
import type { AdminHomeSection, HomeSectionProductBrief } from '@/types';
import OptimizedImage from '@/components/common/OptimizedImage';

const MAX_PRODUCTS = 24;

function SortableSectionRow({
  section,
  onEdit,
  onToggle,
  onDelete,
}: {
  section: AdminHomeSection;
  onEdit: (s: AdminHomeSection) => void;
  onToggle: (s: AdminHomeSection) => void;
  onDelete: (s: AdminHomeSection) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: section.id });
  const [confirming, setConfirming] = useState(false);

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className="flex items-center gap-3 px-3 sm:px-4 py-3.5 bg-white hover:bg-gray-50/50"
    >
      <button
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing touch-target text-gray-400 hover:text-gray-600 shrink-0"
        aria-label="Drag to reorder"
      >
        <GripVertical size={18} />
      </button>

      <div className="flex -space-x-2 shrink-0">
        {section.products.slice(0, 3).map((p) => (
          <OptimizedImage widths={[400]} sizes="36px"
            key={p.id}
            src={p.image || PLACEHOLDER_IMAGE}
            alt=""
            className="w-9 h-9 rounded-lg object-cover border-2 border-white bg-gray-50"
          />
        ))}
        {section.products.length === 0 && <div className="w-9 h-9 rounded-lg bg-gray-100 border border-gray-100" />}
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-800 truncate">{section.title}</p>
        <p className="text-xs text-gray-400 truncate">
          {section.products.length} product{section.products.length === 1 ? '' : 's'}
          {section.subtitle ? ` · ${section.subtitle}` : ''}
        </p>
      </div>

      <button
        onClick={() => onToggle(section)}
        className={`hidden sm:inline-flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
          section.is_active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'
        }`}
        title={section.is_active ? 'Hide from homepage' : 'Show on homepage'}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${section.is_active ? 'bg-green-500' : 'bg-gray-400'}`} />
        {section.is_active ? 'Visible' : 'Hidden'}
      </button>

      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => onEdit(section)}
          className="px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary-light/10 rounded-lg transition"
        >
          Edit
        </button>
        {confirming ? (
          <>
            <button
              onClick={() => onDelete(section)}
              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition"
            >
              Delete
            </button>
            <button
              onClick={() => setConfirming(false)}
              className="px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-100 rounded-lg transition"
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            className="px-2.5 py-1.5 text-xs font-semibold text-red-500 hover:bg-red-50 rounded-lg transition"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

function SectionDrawer({ section, onClose }: { section: AdminHomeSection | null; onClose: () => void }) {
  useBodyScrollLock(true);
  const save = useSaveHomeSection();
  const [title, setTitle] = useState(section?.title ?? '');
  const [subtitle, setSubtitle] = useState(section?.subtitle ?? '');
  const [isActive, setIsActive] = useState(section?.is_active ?? true);
  const [picked, setPicked] = useState<HomeSectionProductBrief[]>(section?.products ?? []);
  const [search, setSearch] = useState('');
  const { data: results, isFetching } = useAdminProducts({ search: search.trim() || undefined, limit: 20 });

  const pickedIds = new Set(picked.map((p) => p.id));

  function addProduct(p: HomeSectionProductBrief) {
    if (pickedIds.has(p.id)) return;
    if (picked.length >= MAX_PRODUCTS) {
      toast.error(`A section can hold at most ${MAX_PRODUCTS} products`);
      return;
    }
    setPicked((prev) => [...prev, p]);
  }

  function move(index: number, dir: -1 | 1) {
    setPicked((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      return arrayMove(prev, index, target);
    });
  }

  async function handleSave() {
    if (!title.trim()) {
      toast.error('Give the section a title');
      return;
    }
    try {
      await save.mutateAsync({
        id: section?.id,
        body: {
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          is_active: isActive,
          product_ids: picked.map((p) => p.id),
        },
      });
      toast.success(section ? 'Section updated' : 'Section created');
      onClose();
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not save the section'));
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-xl h-full bg-gray-50 shadow-xl flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 bg-white border-b">
          <h2 className="font-bold text-gray-900">{section ? 'Edit section' : 'New homepage section'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="bg-white rounded-xl border p-4 space-y-3">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1 block">Title *</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="e.g. Bridal Edit"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1 block">Subtitle</label>
              <input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                maxLength={255}
                placeholder="e.g. Statement pieces for the big day"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              Show on the homepage
            </label>
          </div>

          <div className="bg-white rounded-xl border p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-800">
                Products in this section ({picked.length}/{MAX_PRODUCTS})
              </h3>
            </div>
            {picked.length === 0 ? (
              <p className="text-xs text-gray-400 italic py-2">No products yet. Search below to add some.</p>
            ) : (
              <ul className="divide-y border rounded-lg">
                {picked.map((p, index) => (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                    <OptimizedImage widths={[400]} sizes="36px" src={p.image || PLACEHOLDER_IMAGE} alt="" className="w-9 h-9 rounded object-cover bg-gray-50" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-gray-800 truncate">{p.name}</p>
                      {!p.is_active && <p className="text-[12px] text-amber-600">Hidden product, won't show</p>}
                    </div>
                    <button
                      onClick={() => move(index, -1)}
                      disabled={index === 0}
                      className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"
                      aria-label="Move up"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      onClick={() => move(index, 1)}
                      disabled={index === picked.length - 1}
                      className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"
                      aria-label="Move down"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      onClick={() => setPicked((prev) => prev.filter((x) => x.id !== p.id))}
                      className="p-1 text-red-400 hover:text-red-600"
                      aria-label="Remove"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-white rounded-xl border p-4">
            <h3 className="text-sm font-semibold text-gray-800 mb-3">Add products</h3>
            <div className="relative mb-3">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name"
                className="w-full pl-8 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              />
            </div>
            {isFetching && !results ? (
              <p className="text-xs text-gray-400">Searching…</p>
            ) : (
              <ul className="divide-y border rounded-lg max-h-80 overflow-y-auto">
                {(results?.items ?? []).map((p) => {
                  const added = pickedIds.has(p.id);
                  return (
                    <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                      <OptimizedImage widths={[400]} sizes="36px"
                        src={p.images?.[0] || PLACEHOLDER_IMAGE}
                        alt=""
                        className="w-9 h-9 rounded object-cover bg-gray-50"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-800 truncate">{p.name}</p>
                        <p className="text-[12px] text-gray-400">
                          ₹{p.price}
                          {!p.is_active && ' · hidden'}
                        </p>
                      </div>
                      <button
                        disabled={added}
                        onClick={() =>
                          addProduct({
                            id: p.id,
                            name: p.name,
                            slug: p.slug,
                            price: p.price,
                            image: p.images?.[0] ?? null,
                            is_active: p.is_active,
                          })
                        }
                        className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-primary/30 text-primary hover:bg-primary/5 disabled:border-gray-200 disabled:text-gray-400 disabled:hover:bg-transparent"
                      >
                        {added ? 'Added' : 'Add'}
                      </button>
                    </li>
                  );
                })}
                {results && results.items.length === 0 && (
                  <li className="px-3 py-4 text-xs text-gray-400 text-center">No products match.</li>
                )}
              </ul>
            )}
          </div>
        </div>

        <div className="px-5 py-4 bg-white border-t flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={save.isPending}
            className="px-4 py-2 text-sm font-semibold text-white bg-primary hover:bg-primary/95 rounded-lg disabled:opacity-60"
          >
            {save.isPending ? 'Saving…' : 'Save section'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function HomeSectionsAdminPage() {
  const { data: sections = [], isLoading } = useAdminHomeSections();
  const save = useSaveHomeSection();
  const remove = useDeleteHomeSection();
  const reorder = useReorderHomeSections();
  const [ordered, setOrdered] = useState<AdminHomeSection[] | null>(null);
  const [drawer, setDrawer] = useState<{ section: AdminHomeSection | null } | null>(null);

  const list = ordered ?? sections;
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const next = arrayMove(
      list,
      list.findIndex((s) => s.id === active.id),
      list.findIndex((s) => s.id === over.id),
    );
    setOrdered(next);
    try {
      await reorder.mutateAsync(next.map((s) => s.id));
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not save the new order'));
    } finally {
      setOrdered(null);
    }
  }

  async function handleToggle(section: AdminHomeSection) {
    try {
      await save.mutateAsync({ id: section.id, body: { is_active: !section.is_active } });
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not update the section'));
    }
  }

  async function handleDelete(section: AdminHomeSection) {
    try {
      await remove.mutateAsync(section.id);
      toast.success('Section deleted');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not delete the section'));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Homepage sections</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Build product rows for the homepage. Drag to change their order; hidden sections and sections with no
            visible products are skipped.
          </p>
        </div>
        <button
          onClick={() => setDrawer({ section: null })}
          className="px-4 py-2.5 bg-primary hover:bg-primary/95 text-white text-sm rounded-lg font-semibold flex items-center gap-2 transition shrink-0"
        >
          <Plus size={16} /> Add section
        </button>
      </div>

      <div className="bg-white rounded-xl border overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="px-4 py-12 text-center text-gray-400 text-sm">Loading sections…</div>
        ) : list.length === 0 ? (
          <div className="px-4 py-12 text-center text-gray-400 text-sm">
            No homepage sections yet.{' '}
            <button onClick={() => setDrawer({ section: null })} className="text-primary font-semibold hover:underline">
              Create the first one
            </button>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={list.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <div className="divide-y">
                {list.map((section) => (
                  <SortableSectionRow
                    key={section.id}
                    section={section}
                    onEdit={(s) => setDrawer({ section: s })}
                    onToggle={handleToggle}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {drawer && <SectionDrawer section={drawer.section} onClose={() => setDrawer(null)} />}
    </div>
  );
}
