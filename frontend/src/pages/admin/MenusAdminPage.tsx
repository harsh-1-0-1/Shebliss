import { useState } from 'react';
import { ArrowDown, ArrowUp, CornerDownRight, Loader2, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAdminMenu, useAdminPages, useSaveMenu } from '@/hooks/useContent';
import type { MenuItemNode, MenuLinkType, MenuName } from '@/hooks/useContent';
import { useAdminProducts } from '@/hooks/useAdmin';
import { useCategoriesAdmin } from '@/hooks/useCategories';
import { getApiErrorDetail } from '@/lib/apiError';
import Spinner from '@/components/ui/Spinner';

const LINK_TYPES: { value: MenuLinkType; label: string }[] = [
  { value: 'category', label: 'Collection' },
  { value: 'page', label: 'Page' },
  { value: 'product', label: 'Product' },
  { value: 'url', label: 'Custom link' },
];

const MENUS: { value: MenuName; label: string; help: string }[] = [
  { value: 'header', label: 'Header', help: 'Top-level items appear in the main navigation; sub-items open in a dropdown.' },
  { value: 'footer', label: 'Footer', help: 'Top-level items become column headings; sub-items are the links underneath.' },
];

function blank(): MenuItemNode {
  return { label: '', link_type: 'category', target_id: null, url: null, children: [] };
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function TargetSelect({ item, onChange }: { item: MenuItemNode; onChange: (patch: Partial<MenuItemNode>) => void }) {
  const { data: categories = [] } = useCategoriesAdmin();
  const { data: pages = [] } = useAdminPages();
  const { data: products } = useAdminProducts({ status: 'active', limit: 100, page: 1 });
  const cls = 'flex-1 min-w-0 border rounded-lg px-2 py-1.5 text-xs bg-white';

  if (item.link_type === 'url') {
    return <input value={item.url ?? ''} onChange={(e) => onChange({ url: e.target.value })} placeholder="/products?tags=sale or https://..." className={cls} />;
  }
  const options =
    item.link_type === 'category'
      ? categories.map((c) => ({ id: c.id, name: c.name }))
      : item.link_type === 'page'
        ? pages.map((p) => ({ id: p.id, name: `${p.title}${p.is_published ? '' : ' (draft)'}` }))
        : (products?.items ?? []).map((p) => ({ id: p.id, name: p.name }));
  return (
    <select value={item.target_id ?? ''} onChange={(e) => onChange({ target_id: e.target.value ? Number(e.target.value) : null })} className={cls}>
      <option value="">Choose…</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
}

function ItemRow({
  item,
  child,
  onChange,
  onRemove,
  onUp,
  onDown,
}: {
  item: MenuItemNode;
  child?: boolean;
  onChange: (patch: Partial<MenuItemNode>) => void;
  onRemove: () => void;
  onUp: () => void;
  onDown: () => void;
}) {
  return (
    <div className={`flex flex-col sm:flex-row gap-2 sm:items-center ${child ? 'pl-6' : ''}`}>
      {child && <CornerDownRight size={14} className="text-gray-300 shrink-0 hidden sm:block" />}
      <input
        value={item.label}
        onChange={(e) => onChange({ label: e.target.value })}
        placeholder="Label"
        maxLength={120}
        className="sm:w-40 border rounded-lg px-2 py-1.5 text-xs"
      />
      <select
        value={item.link_type}
        onChange={(e) => onChange({ link_type: e.target.value as MenuLinkType, target_id: null, url: null })}
        className="sm:w-32 border rounded-lg px-2 py-1.5 text-xs bg-white"
      >
        {LINK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      <TargetSelect item={item} onChange={onChange} />
      <div className="flex gap-1 shrink-0">
        <button type="button" onClick={onUp} className="p-1.5 border rounded-lg hover:bg-gray-50" aria-label="Move up"><ArrowUp size={12} /></button>
        <button type="button" onClick={onDown} className="p-1.5 border rounded-lg hover:bg-gray-50" aria-label="Move down"><ArrowDown size={12} /></button>
        <button type="button" onClick={onRemove} className="p-1.5 border border-red-200 text-red-600 rounded-lg hover:bg-red-50" aria-label="Remove"><Trash2 size={12} /></button>
      </div>
    </div>
  );
}

function MenuEditor({ menu, initial }: { menu: MenuName; initial: MenuItemNode[] }) {
  const [items, setItems] = useState<MenuItemNode[]>(initial);
  const save = useSaveMenu(menu);

  function updateItem(index: number, patch: Partial<MenuItemNode>) {
    setItems((list) => list.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  }

  function updateChild(index: number, childIndex: number, patch: Partial<MenuItemNode>) {
    setItems((list) =>
      list.map((it, i) => (i === index ? { ...it, children: it.children.map((c, j) => (j === childIndex ? { ...c, ...patch } : c)) } : it)),
    );
  }

  async function handleSave() {
    try {
      const saved = await save.mutateAsync(items);
      setItems(saved);
      toast.success(items.length ? 'Menu saved' : 'Menu cleared — the store uses the automatic menu');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not save the menu'));
    }
  }

  return (
    <div className="bg-white border rounded-xl shadow-sm p-4 space-y-4">
      {items.length === 0 && (
        <p className="text-xs text-gray-500 bg-gray-50 border rounded-lg p-3">
          This menu is empty, so the store shows the automatic menu built from your collections. Add items to replace it.
        </p>
      )}
      {items.map((item, i) => (
        <div key={i} className="border rounded-lg p-3 space-y-2">
          <ItemRow
            item={item}
            onChange={(patch) => updateItem(i, patch)}
            onRemove={() => setItems((list) => list.filter((_, j) => j !== i))}
            onUp={() => setItems((list) => move(list, i, i - 1))}
            onDown={() => setItems((list) => move(list, i, i + 1))}
          />
          {item.children.map((childItem, j) => (
            <ItemRow
              key={j}
              child
              item={childItem}
              onChange={(patch) => updateChild(i, j, patch)}
              onRemove={() => updateItem(i, { children: item.children.filter((_, k) => k !== j) })}
              onUp={() => updateItem(i, { children: move(item.children, j, j - 1) })}
              onDown={() => updateItem(i, { children: move(item.children, j, j + 1) })}
            />
          ))}
          <button
            type="button"
            onClick={() => updateItem(i, { children: [...item.children, blank()] })}
            className="ml-6 text-[11px] font-semibold text-primary flex items-center gap-1 hover:underline"
          >
            <Plus size={12} /> Add sub-item
          </button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2 justify-between">
        <button type="button" onClick={() => setItems((list) => [...list, blank()])} className="px-3 py-2 border rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-gray-50">
          <Plus size={14} /> Add menu item
        </button>
        <button type="button" onClick={handleSave} disabled={save.isPending} className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-semibold flex items-center gap-2 disabled:opacity-50">
          {save.isPending && <Loader2 size={14} className="animate-spin" />} Save menu
        </button>
      </div>
    </div>
  );
}

export default function MenusAdminPage() {
  const [menu, setMenu] = useState<MenuName>('header');
  const { data, isLoading } = useAdminMenu(menu);
  const meta = MENUS.find((m) => m.value === menu)!;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Menus</h1>
        <p className="text-xs text-gray-500 mt-0.5">{meta.help} Links to hidden products, unpublished pages or inactive collections are skipped automatically.</p>
      </div>
      <div className="flex gap-1">
        {MENUS.map((m) => (
          <button key={m.value} onClick={() => setMenu(m.value)} className={`px-4 py-1.5 text-xs font-semibold rounded-lg ${menu === m.value ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100'}`}>
            {m.label}
          </button>
        ))}
      </div>
      {isLoading || !data ? <Spinner className="py-12" /> : <MenuEditor key={menu} menu={menu} initial={data} />}
    </div>
  );
}
