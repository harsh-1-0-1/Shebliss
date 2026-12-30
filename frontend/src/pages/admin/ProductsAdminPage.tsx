import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import type { Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Edit2,
  Plus,
  Search,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  AlertTriangle,
  Upload,
  Loader2,
  RotateCcw,
  EyeOff,
  Download,
  Boxes,
  FolderInput
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useProduct, useProductRaw } from '@/hooks/useProducts';
import { useCategoriesAdmin } from '@/hooks/useCategories';
import { downloadCsv, fetchMatchingProductIds, useAdminCounts, useAdminProducts, useBulkProducts, useDeleteProduct, useSetProductActive } from '@/hooks/useAdmin';
import type { ProductBulkActionName } from '@/hooks/useAdmin';
import api from '@/lib/api';
import { getApiErrorDetail } from '@/lib/apiError';
import { PLACEHOLDER_IMAGE } from '@/lib/branding';
import OptimizedImage from '@/components/common/OptimizedImage';
import { useQueryClient } from '@tanstack/react-query';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import BulkImportModal from '@/components/admin/BulkImportModal';
import CatalogTotals from '@/components/admin/CatalogTotals';
import { calcProfitMargin, formatInr } from '@/lib/margin';
import type { Category, FAQItem, Product, ProductListResponse, ProductVariants, VariantGroup, VariantOption } from '@/types';

type ProductFormData = z.infer<typeof productSchema>;

type CategoryOption = Category & { label: string };

function flattenCategories(tree: Category[] | undefined, depth = 0): CategoryOption[] {
  return (tree ?? []).flatMap((c) => [
    { ...c, label: `${depth ? `${'— '.repeat(depth)}` : ''}${c.name}${c.is_active ? '' : ' (hidden)'}` },
    ...flattenCategories(c.children, depth + 1),
  ]);
}

type CategoryMode = 'set_category' | 'add_category' | 'remove_category';

const CATEGORY_MODES: { value: CategoryMode; label: string; hint: string }[] = [
  { value: 'set_category', label: 'Move to', hint: 'Becomes the main category. Extra "Also show in" categories are kept.' },
  { value: 'add_category', label: 'Also show in', hint: 'Adds an extra category. The main category stays the same.' },
  { value: 'remove_category', label: 'Remove from', hint: 'Removes an extra category. To change the main one, use Move to.' },
];

// ─── Flexible Variant Draft Types ──────────────────────────────────────────
// ⚠️ image_keys = relative storage keys sent to backend. image_urls = preview only.
type VariantOptionDraft = {
  id: string;           // stable ID – preserved for existing options, generated for new
  name: string;
  price: number;
  cost: string;
  image_keys: string[];  // relative keys array, stored in DB
  image_urls: string[];  // resolved URLs array, display only
  color_hex: string;     // optional hex color for colour-type variants
  uploading: boolean;
};

type VariantGroupDraft = {
  id: string;           // stable ID – preserved for existing groups, generated for new
  label: string;
  always_show_options: boolean;
  options: VariantOptionDraft[];
};

function genId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function emptyOption(): VariantOptionDraft {
  return { id: genId('opt'), name: '', price: 0, cost: '', image_keys: [], image_urls: [], color_hex: '', uploading: false };
}

function emptyGroup(): VariantGroupDraft {
  return { id: genId('vg'), label: '', always_show_options: false, options: [emptyOption()] };
}

const BANGLE_SIZES = ['2.2', '2.4', '2.6', '2.8', '2.10'];
const RING_SIZES = ['6', '7', '8', '9', '10', 'Adjustable'];

type VariantPreset = 'colour' | 'bangle' | 'ring';

function presetGroup(preset: VariantPreset, optionPrice: number): VariantGroupDraft {
  const option = (name: string): VariantOptionDraft => ({ ...emptyOption(), name, price: optionPrice });
  if (preset === 'colour') {
    return { id: genId('vg'), label: 'Select Colour', always_show_options: false, options: [option('')] };
  }
  const sizes = preset === 'bangle' ? BANGLE_SIZES : RING_SIZES;
  return { id: genId('vg'), label: 'Select Size', always_show_options: true, options: sizes.map(option) };
}

function splitTips(text: string): string[] {
  return text.split('\n').map((t) => t.trim()).filter(Boolean);
}

const productSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().optional(),
  price: z.coerce.number().positive('Price must be a positive number'),
  original_price: z.coerce.number().positive().optional().or(z.literal(0)),
  cost_price: z.preprocess(
    (v) => (v === '' || v == null || Number.isNaN(v) ? undefined : Number(v)),
    z.number().min(0, 'Cost cannot be negative').optional(),
  ),
  stock_qty: z.coerce.number().int().min(0, 'Stock cannot be negative'),
  category_id: z.coerce.number().int().positive('Please select a category'),
  badge: z.string().optional(),
  tags: z.array(z.object({ value: z.string() })).optional(),
});

/**
 * Crops an image file to a centered square and returns a new File.
 * This ensures the product carousel always receives uniform square images.
 *
 * Uses createImageBitmap so the browser applies EXIF rotation automatically
 * before we ever touch the canvas — phone photos with rotation metadata
 * will render correctly without any manual EXIF parsing.
 *
 * Preserves PNG transparency (keeps format as image/png). Everything else
 * is output as JPEG at 92% quality so product cutouts with transparent
 * backgrounds aren't flattened to a solid color.
 */
async function cropToSquare(file: File): Promise<File> {
  // createImageBitmap applies EXIF orientation for us
  const bitmap = await createImageBitmap(file);

  const size = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - size) / 2;
  const sy = (bitmap.height - size) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const isPng = file.type === 'image/png';
  if (!isPng) {
    // Fill with white so any semi-transparent edge pixels don't go black
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
  }

  ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, size, size);
  bitmap.close();

  return new Promise((resolve, reject) => {
    const outputType = isPng ? 'image/png' : 'image/jpeg';
    const quality = isPng ? undefined : 0.92;
    canvas.toBlob(
      (blob) => {
        if (!blob) { reject(new Error('Canvas toBlob failed')); return; }
        resolve(new File([blob], file.name, { type: outputType, lastModified: Date.now() }));
      },
      outputType,
      quality,
    );
  });
}

function ProductModal({ onClose, editProduct }: { onClose: () => void; editProduct?: Product | null }) {
  const isEdit = !!editProduct;
  // useProduct (public endpoint, resolved URLs) — used for display fields only (name, price, etc.)
  const { data: freshProduct, isLoading: isLoadingProduct } = useProduct(editProduct?.slug ?? '');
  // useProductRaw (admin endpoint, raw relative keys) — used to seed image key state for edit
  const { data: rawProduct } = useProductRaw(isEdit ? (editProduct?.id ?? null) : null);
  const { data: categories } = useCategoriesAdmin();
  const qc = useQueryClient();
  const allCats = flattenCategories(categories);
  const [submitting, setSubmitting] = useState(false);
  const [variantError, setVariantError] = useState<string | null>(null);
  const [formInitialized, setFormInitialized] = useState(!isEdit);

  // Form Collapsible Sections
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    basic: true,
    pricing: true,
    images: false,
    faqs: false,
    tips: false,
    variants: true,
    seo: false,
  });

  const toggleSection = (section: string) => {
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  // Image Management
  const [productImages, setProductImages] = useState<string[]>([]);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<string[]>([]);

  const handleAddImageUrl = () => {
    if (newImageUrl.trim()) {
      setProductImages([...productImages, newImageUrl.trim()]);
      setNewImageUrl('');
    }
  };

  const handleRemoveImageUrl = (index: number) => {
    setProductImages(productImages.filter((_, i) => i !== index));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const cropped = await Promise.all(Array.from(files).map(cropToSquare));
    setUploadedFiles((prev) => [...prev, ...cropped]);
    const previews = cropped.map((f) => URL.createObjectURL(f));
    setFilePreviews((prev) => [...prev, ...previews]);
  };

  const handleRemoveFile = (index: number) => {
    setUploadedFiles(uploadedFiles.filter((_, i) => i !== index));
    setFilePreviews(filePreviews.filter((_, i) => i !== index));
  };

  // Variant States — new flexible variant groups
  const [variantGroups, setVariantGroups] = useState<VariantGroupDraft[]>([]);
  const [uploadingOptionImage, setUploadingOptionImage] = useState<string | null>(null); // optionId
  const [uploadingDefaultImage, setUploadingDefaultImage] = useState(false);
  // defaultImageKey: relative key sent to backend. defaultImageUrl: full URL for preview only.
  const [defaultImageKey, setDefaultImageKey] = useState('');
  const [defaultImageUrl, setDefaultImageUrl] = useState('');
  // Combo image map: keyed by "optId1__optId2__..." joining one optId per group in group order.
  // image_keys = relative keys (sent to backend). image_urls = resolved URLs (display only).
  const [comboImageKeys, setComboImageKeys] = useState<Record<string, string[]>>({});
  const [comboImageUrls, setComboImageUrls] = useState<Record<string, string[]>>({});
  // Per-combination stock: keyed by combo_key (same space as comboImageKeys). Dense on save.
  const [comboStock, setComboStock] = useState<Record<string, number>>({});
  const [uploadingComboKey, setUploadingComboKey] = useState<string | null>(null);

  const [extraCategoryIds, setExtraCategoryIds] = useState<number[]>([]);
  const [careTipsText, setCareTipsText] = useState('');
  const [stylingTipsText, setStylingTipsText] = useState('');
  const [shippingInfo, setShippingInfo] = useState('');
  const [moreInfo, setMoreInfo] = useState('');

  // Per-product FAQ entries
  const [faqItems, setFaqItems] = useState<{ question: string; answer: string }[]>([]);
  const DEFAULT_FAQ = { question: '', answer: '' };

  // Tracks whether the raw product image keys have been seeded into variant state.
  // Stored as state (not a ref) so that changing it triggers a re-render, which is
  // required for formReady to update the Save button's disabled state correctly.
  // The ref-during-render lint error fires if this is a useRef.
  const [rawProductSeededId, setRawProductSeededId] = useState<number | null>(null);

  // True once form fields are initialized. For edit mode, also wait for rawProduct
  // to be seeded so option image_keys are populated — saving before that would wipe
  // existing variant images.
  const rawProductSeeded = !isEdit || rawProductSeededId === (editProduct?.id ?? null);
  const formReady = formInitialized && rawProductSeeded;

  // Derive a display URL from a relative storage key.
  // Full URLs pass through unchanged (external images, legacy data).
  function resolveImageUrl(key: string | null | undefined): string {
    if (!key) return '';
    if (key.startsWith('http://') || key.startsWith('https://')) return key;
    const cdn = (import.meta.env.VITE_CDN_BASE_URL as string | undefined) || '';
    if (cdn) return `${cdn.replace(/\/$/, '')}/${key.replace(/^\//, '')}`;
    const backendUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
    return `${backendUrl.replace(/\/api\/v1$/, '').replace(/\/$/, '')}/static/${key.replace(/^\//, '')}`;
  }

  useBodyScrollLock(true);

  const { register, handleSubmit, control, reset, formState: { errors } } = useForm<ProductFormData>({
    resolver: zodResolver(productSchema) as unknown as Resolver<ProductFormData>,
    defaultValues: {
      name: '',
      description: '',
      price: 0,
      original_price: undefined,
      cost_price: undefined,
      stock_qty: 0,
      category_id: undefined,
      badge: '',
      tags: [],
    },
  });
  const { fields: tagFields, append: addTag, remove: removeTag } = useFieldArray({ control, name: 'tags' });
  const [watchedPrice, watchedCost, watchedCategoryId] = useWatch({ control, name: ['price', 'cost_price', 'category_id'] });
  const pricingMargin = calcProfitMargin(
    Number(watchedPrice) || 0,
    watchedCost === undefined || watchedCost === null || String(watchedCost) === '' ? null : Number(watchedCost),
  );

  const applyProductToForm = (p: Product) => {
    reset({
      name: p.name || '',
      description: p.description || '',
      price: p.price || 0,
      original_price: p.original_price || undefined,
      cost_price: p.cost_price ?? editProduct?.cost_price ?? undefined,
      stock_qty: p.stock_qty ?? 0,
      category_id: p.category_id,
      badge: p.badge || '',
      tags: p.tags?.length ? p.tags.map((value) => ({ value })) : [],
    });
    setProductImages(p.images || []);
    setNewImageUrl('');
    setUploadedFiles([]);
    setFilePreviews([]);
    // Seed variant groups from new format (variant_groups)
    const vg = p.variants?.variant_groups;
    if (Array.isArray(vg)) {
      setVariantGroups(
        vg.map((group: VariantGroup) => ({
          id: group.id || genId('vg'),
          label: group.label || '',
          always_show_options: Boolean(group.always_show_options),
          options: (group.options || []).map((opt: VariantOption) => ({
            id: opt.id || genId('opt'),
            name: opt.name || '',
            price: Number(opt.price ?? 0),
            cost: opt.cost != null ? String(opt.cost) : '',
            // images are already resolved URLs from the API; store first as preview
            // backend /admin/raw returns relative keys — handled in rawProduct effect
            image_keys: [],
            image_urls: opt.images?.filter(Boolean) || [],
            color_hex: opt.color_hex || '',
            uploading: false,
          })),
        }))
      );
    } else {
      setVariantGroups([]);
    }
    setDefaultImageKey('');
    setDefaultImageUrl('');
    setComboImageKeys({});
    setComboImageUrls({});
    setComboStock({});
    setVariantError(null);
    setFaqItems(p.faqs || []);
    setExtraCategoryIds(p.additional_category_ids ?? []);
    setCareTipsText((p.care_tips ?? []).join('\n'));
    setStylingTipsText((p.styling_tips ?? []).join('\n'));
    setShippingInfo(p.shipping_info ?? '');
    setMoreInfo(p.more_info ?? '');
  };
  // Seed default_image from the raw admin endpoint (relative key, not resolved URL).
  // Must wait for formInitialized so that variantGroups is already populated before
  // we patch image_keys into options — otherwise prev.map() iterates an empty array.
  // Guard (rawProductSeededId) prevents re-seeding on background refetches.
  // Run during render (guarded by seed id) instead of an effect to avoid the
  // set-state-in-effect hook violation.
  if (isEdit && rawProduct && formInitialized) {
    const incomingId = rawProduct.id ?? null;
    if (rawProductSeededId !== incomingId) {
      setRawProductSeededId(incomingId);

      const v: ProductVariants = rawProduct.variants ?? { variant_groups: [] };
      // Seed default image relative key
      setDefaultImageKey(v.default_image || '');
      setDefaultImageUrl(resolveImageUrl(v.default_image));

      // Seed combo image_map from raw product
      if (v.image_map && typeof v.image_map === 'object') {
        const seedKeys: Record<string, string[]> = {};
        const seedUrls: Record<string, string[]> = {};
        Object.entries(v.image_map).forEach(([key, imgs]) => {
          if (Array.isArray(imgs) && imgs.length > 0) {
            seedKeys[key] = imgs.filter(Boolean);
            seedUrls[key] = imgs.filter(Boolean).map((k: string) => resolveImageUrl(k));
          }
        });
        setComboImageKeys(seedKeys);
        setComboImageUrls(seedUrls);
      }

      // Seed per-combination stock from raw stock_map
      if (v.stock_map && typeof v.stock_map === 'object') {
        const seedStock: Record<string, number> = {};
        Object.entries(v.stock_map).forEach(([key, qty]) => {
          const n = Number(qty);
          seedStock[key] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
        });
        setComboStock(seedStock);
      }

      // Seed per-option image keys from raw variant_groups
      if (Array.isArray(v.variant_groups)) {
        setVariantGroups(prev => prev.map((group) => {
          const rawGroup = v.variant_groups.find((rg: VariantGroup) => rg.id === group.id);
          if (!rawGroup) return group;
          return {
            ...group,
            options: group.options.map((opt) => {
              const rawOpt = rawGroup.options?.find((ro: VariantOption) => ro.id === opt.id);
              if (!rawOpt) return opt;
              const rawKeys: string[] = (rawOpt.images || []).filter(Boolean);
              const rawUrls = rawKeys.map((k: string) => resolveImageUrl(k));
              return {
                ...opt,
                image_keys: rawKeys.length ? rawKeys : opt.image_keys,
                image_urls: rawKeys.length ? rawUrls : opt.image_urls,
                color_hex: rawOpt.color_hex || opt.color_hex,
                cost: rawOpt.cost != null ? String(rawOpt.cost) : opt.cost,
              };
            }),
          };
        }));
      }

      // Seed FAQs from raw product
      const rawFaqs = rawProduct.faqs;
      if (Array.isArray(rawFaqs) && rawFaqs.length > 0) {
        setFaqItems(rawFaqs.map((f: FAQItem) => ({ question: f.question || '', answer: f.answer || '' })));
      }
      if (Array.isArray(rawProduct.additional_category_ids)) setExtraCategoryIds(rawProduct.additional_category_ids);
      if (Array.isArray(rawProduct.care_tips)) setCareTipsText(rawProduct.care_tips.join('\n'));
      if (Array.isArray(rawProduct.styling_tips)) setStylingTipsText(rawProduct.styling_tips.join('\n'));
      setShippingInfo(rawProduct.shipping_info ?? '');
      setMoreInfo(rawProduct.more_info ?? '');
    }
  }

  // Initialize the form from the freshly-fetched product. Kept as an effect because it
  // calls react-hook-form's reset() (an external-store mutation that must not run during
  // render). The render-time rawProduct seeding block above waits on formInitialized.
  useEffect(() => {
    if (!isEdit) return;
    const source = freshProduct ?? editProduct;
    if (source && !formInitialized) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset() belongs in an effect
      applyProductToForm(source);
      setFormInitialized(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyProductToForm is recreated each render; the effect re-runs whenever editProduct/freshProduct changes identity anyway
  }, [isEdit, freshProduct, editProduct, formInitialized]);

  function comboPriceCost(comboKey: string): { price: number; cost: number | null } {
    const ids = comboKey.split('__');
    let price = 0;
    let cost: number | null = 0;
    for (const group of variantGroups) {
      for (const opt of group.options) {
        if (!ids.includes(opt.id)) continue;
        price += Number(opt.price) || 0;
        cost = cost === null || opt.cost.trim() === '' || !Number.isFinite(Number(opt.cost)) ? null : cost + Number(opt.cost);
      }
    }
    return { price, cost };
  }

  // ─── Cartesian product helper ────────────────────────────────────────────
  // Returns rows of { key: "optId1__optId2__...", label: "Name1 / Name2 / ..." }
  // Only includes named, named options. Capped at COMBO_CAP rows.
  const COMBO_CAP = 50;
  function buildComboRows(groups: VariantGroupDraft[]): { key: string; label: string }[] {
    const namedGroups = groups
      .map(g => ({ ...g, options: g.options.filter(o => o.name.trim()) }))
      .filter(g => g.label.trim() && g.options.length > 0);
    if (namedGroups.length === 0) return [];
    // Cartesian product
    let rows: { key: string; label: string }[] = [{ key: '', label: '' }];
    for (const group of namedGroups) {
      const next: { key: string; label: string }[] = [];
      for (const row of rows) {
        for (const opt of group.options) {
          next.push({
            key: row.key ? `${row.key}__${opt.id}` : opt.id,
            label: row.label ? `${row.label} / ${opt.name}` : opt.name,
          });
        }
      }
      rows = next;
    }
    return rows;
  }

  // Full dense stock_map (no COMBO_CAP) for the save payload. Every cartesian combo
  // gets a row. Editable rows come from comboStock; overflow rows not present in state
  // fall back to the existing stock_map value (preserves untouched combos), else 0.
  function buildDenseStockMap(
    groups: VariantGroupDraft[],
    comboStockMap: Record<string, number>,
    existing: Record<string, number> | null | undefined,
  ): Record<string, number> {
    const rows = buildComboRows(groups);
    const map: Record<string, number> = {};
    for (const row of rows) {
      const qty = comboStockMap[row.key] ?? existing?.[row.key] ?? 0;
      const n = Number(qty);
      map[row.key] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    }
    return map;
  }

  async function onSubmit(data: ProductFormData) {
    setSubmitting(true);
    try {
      setVariantError(null);
      let variants: ProductVariants | null = null;

      // Build new variant_groups payload
      const cleanGroups = variantGroups.filter(g => g.label.trim());
      
      // Validate each group has a label and at least one named option
      for (const group of cleanGroups) {
        if (!group.label.trim()) {
          setVariantError('Each variant type must have a label (e.g. "Select Size").');
          setSubmitting(false);
          return;
        }
        const cleanOpts = group.options.filter(o => o.name.trim());
        if (cleanOpts.length === 0) {
          setVariantError(`Variant type "${group.label}" must have at least one option.`);
          setSubmitting(false);
          return;
        }
      }

      let stockMap: Record<string, number> | null = null;

      if (cleanGroups.length > 0 || defaultImageKey.trim()) {
        // Build image_map: only include combos that actually have images
        const imageMap: Record<string, string[]> = {};
        Object.entries(comboImageKeys).forEach(([key, keys]) => {
          if (keys.length > 0) imageMap[key] = keys;
        });

        // Build dense stock_map over every cartesian combo (comboStock state, falling
        // back to the existing stock_map for overflow rows, else 0).
        const existingStockMap = rawProduct?.variants?.stock_map;
        stockMap = cleanGroups.length
          ? buildDenseStockMap(cleanGroups, comboStock, existingStockMap)
          : null;

        variants = {
          variant_groups: cleanGroups.map(group => ({
            id: group.id,
            label: group.label.trim(),
            always_show_options: group.always_show_options,
            options: group.options
              .filter(o => o.name.trim())
              .map(o => ({
                id: o.id,
                name: o.name.trim(),
                price: Number(o.price || 0),
                ...(o.cost.trim() !== '' && Number.isFinite(Number(o.cost)) ? { cost: Math.max(0, Number(o.cost)) } : {}),
                // Per-option images — used as colour fallback on product page
                ...(o.image_keys.length ? { images: o.image_keys } : {}),
                ...(o.color_hex.trim() ? { color_hex: o.color_hex.trim() } : {}),
              })),
          })),
          ...(Object.keys(imageMap).length ? { image_map: imageMap } : {}),
          ...(stockMap ? { stock_map: stockMap } : {}),
          default_image: defaultImageKey || undefined,
        };
      }

      // Total stock = sum of all per-combination stock rows (sum(stock_map.values())).
      // Each combination is an independent pool, so total sellable units is the sum.
      // If no variants, fall through to the form field value.
      const totalStock = stockMap
        ? Object.values(stockMap).reduce((sum, n) => sum + (Number(n) || 0), 0)
        : data.stock_qty;

      const primaryCategoryId = Number(data.category_id);
      const additionalCategoryIds = extraCategoryIds.filter((id) => id !== primaryCategoryId);
      const careTips = splitTips(careTipsText);
      const stylingTips = splitTips(stylingTipsText);

      type ProductPayload = {
        name: string;
        description: string;
        price: number;
        original_price: number | null;
        cost_price: number | null;
        stock_qty: number;
        category_id: number;
        additional_category_ids: number[];
        care_tips: string[];
        styling_tips: string[];
        shipping_info: string;
        more_info: string;
        badge: string | null;
        tags: string[];
        variants?: ProductVariants;
      };
      const payload: ProductPayload = {
        name: data.name,
        description: data.description || '',
        price: data.price,
        original_price: data.original_price || null,
        cost_price: data.cost_price ?? null,
        stock_qty: totalStock,
        category_id: data.category_id,
        additional_category_ids: additionalCategoryIds,
        care_tips: careTips,
        styling_tips: stylingTips,
        shipping_info: shippingInfo.trim(),
        more_info: moreInfo.trim(),
        badge: data.badge || null,
        tags: data.tags?.map((t) => t.value).filter(Boolean) || [],
      };
      if (variants !== null) {
        payload.variants = variants;
      }

      if (editProduct) {
        // Upload any newly selected files first
        const uploadedUrls: string[] = [];
        for (const file of uploadedFiles) {
          const squared = await cropToSquare(file);
          const fd = new FormData();
          fd.append('image', squared);
          fd.append('product_id', String(editProduct.id));
          const { data: uploadResult } = await api.post<{ url: string }>('/products/upload-image', fd);
          uploadedUrls.push(uploadResult.url);
        }

        const finalImages = [...productImages, ...uploadedUrls];

        // Edit page updates via JSON PUT (including product images URL list)
        const updatePayload = {
          ...payload,
          images: finalImages,
          faqs: faqItems.filter(f => f.question.trim() && f.answer.trim()),
        };
        const { data: updatedProduct } = await api.put<Product>(`/products/${editProduct.id}`, updatePayload);
        toast.success('Product updated successfully!');

        // Update the product detail cache immediately
        qc.setQueryData(['product', updatedProduct.slug], updatedProduct);

        // Patch every cached products-list page that contains this product so
        // the admin list reflects the new stock/images without waiting for a refetch
        qc.setQueriesData<ProductListResponse>({ queryKey: ['products'] }, (old) => {
          if (!Array.isArray(old?.items)) return old;
          return {
            ...old,
            items: old.items.map((p) => (p.id === updatedProduct.id ? updatedProduct : p)),
          };
        });

        // Still invalidate so stale data is refreshed in the background
        qc.invalidateQueries({ queryKey: ['products'] });
        qc.invalidateQueries({ queryKey: ['product', updatedProduct.slug] });
        // Invalidate the raw admin cache so the next edit re-fetches fresh image keys.
        qc.invalidateQueries({ queryKey: ['product-raw', editProduct.id] });
      } else {
        // New creation uses FormData to support file uploads
        const fd = new FormData();
        fd.append('name', payload.name);
        fd.append('price', String(payload.price));
        fd.append('category_id', String(payload.category_id));
        fd.append('description', payload.description);
        fd.append('additional_category_ids', JSON.stringify(payload.additional_category_ids));
        fd.append('care_tips', JSON.stringify(payload.care_tips));
        fd.append('styling_tips', JSON.stringify(payload.styling_tips));
        if (payload.shipping_info) fd.append('shipping_info', payload.shipping_info);
        if (payload.more_info) fd.append('more_info', payload.more_info);
        if (payload.original_price) fd.append('original_price', String(payload.original_price));
        if (payload.cost_price != null) fd.append('cost_price', String(payload.cost_price));
        fd.append('stock_qty', String(payload.stock_qty));
        fd.append('tags', JSON.stringify(payload.tags));
        if (payload.badge) fd.append('badge', payload.badge);
        if (payload.variants) fd.append('variants', JSON.stringify(payload.variants));
        const cleanFaqs = faqItems.filter(f => f.question.trim() && f.answer.trim());
        if (cleanFaqs.length) fd.append('faqs', JSON.stringify(cleanFaqs));
        fd.append('image_urls', JSON.stringify(productImages));

        // Add file uploads
        for (const file of uploadedFiles) {
          fd.append('images', file);
        }

        await api.post('/products', fd);
        toast.success('Product created successfully!');
        await qc.invalidateQueries({ queryKey: ['products'] });
      }
      setUploadedFiles([]);
      setFilePreviews([]);
      onClose();
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Failed to save product'));
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass = "w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors";

  // hasVariants: true if any groups exist or default image is set
  const hasVariants = variantGroups.length > 0 || defaultImageKey.trim().length > 0;

  async function handleOptionImageUpload(groupId: string, optionId: string, file?: File) {
    if (!file) return;
    setUploadingOptionImage(optionId);
    try {
      const squared = await cropToSquare(file);
      const fd = new FormData();
      fd.append('image', squared);
      if (editProduct?.id) fd.append('product_id', String(editProduct.id));
      const { data } = await api.post<{ key: string; url: string }>('/products/variant-image', fd);
      setVariantGroups(prev => prev.map(g =>
        g.id !== groupId ? g : {
          ...g,
          options: g.options.map(o =>
            o.id !== optionId ? o : {
              ...o,
              image_keys: [...o.image_keys, data.key],
              image_urls: [...o.image_urls, data.url],
            }
          ),
        }
      ));
      toast.success('Image uploaded');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Failed to upload image'));
    } finally {
      setUploadingOptionImage(null);
    }
  }

  // ─── Combo image upload / remove ────────────────────────────────────────
  async function handleComboImageUpload(comboKey: string, file?: File) {
    if (!file) return;
    const current = comboImageKeys[comboKey] || [];
    if (current.length >= 8) { toast.error('Limit of 8 images per combination'); return; }
    setUploadingComboKey(comboKey);
    try {
      const squared = await cropToSquare(file);
      const fd = new FormData();
      fd.append('image', squared);
      if (editProduct?.id) fd.append('product_id', String(editProduct.id));
      const { data } = await api.post<{ key: string; url: string }>('/products/variant-image', fd);
      setComboImageKeys(prev => ({ ...prev, [comboKey]: [...(prev[comboKey] || []), data.key] }));
      setComboImageUrls(prev => ({ ...prev, [comboKey]: [...(prev[comboKey] || []), data.url] }));
      toast.success('Combination image uploaded');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Failed to upload combination image'));
    } finally {
      setUploadingComboKey(null);
    }
  }

  function handleRemoveComboImage(comboKey: string, index: number) {
    setComboImageKeys(prev => ({ ...prev, [comboKey]: (prev[comboKey] || []).filter((_, i) => i !== index) }));
    setComboImageUrls(prev => ({ ...prev, [comboKey]: (prev[comboKey] || []).filter((_, i) => i !== index) }));
  }

  async function handleDefaultImageUpload(file?: File) {
    if (!file) return;
    setUploadingDefaultImage(true);
    try {
      const squared = await cropToSquare(file);
      const fd = new FormData();
      fd.append('image', squared);
      if (editProduct?.id) fd.append('product_id', String(editProduct.id));
      const { data } = await api.post<{ key: string; url: string }>('/products/upload-image', fd);
      // key → stored in payload; url → display only
      setDefaultImageKey(data.key);
      setDefaultImageUrl(data.url);
      toast.success('Default image uploaded');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Failed to upload default image'));
    } finally {
      setUploadingDefaultImage(false);
    }
  }

  // ─── end of handlers ──────────────────────────────────────────────────────

  if (isEdit && (isLoadingProduct || !formInitialized)) {
    return (
      <>
        <div className="fixed inset-0 bg-black/55 z-50 transition-opacity" onClick={onClose} />
        <div className="fixed inset-y-0 right-0 w-full sm:max-w-2xl bg-[#FAFAF8] shadow-2xl z-50 flex flex-col items-center justify-center">
          <p className="text-sm text-gray-500">Loading product details...</p>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/55 z-50 transition-opacity" onClick={onClose} />
      <div className="fixed inset-y-0 right-0 w-full sm:max-w-2xl bg-[#FAFAF8] shadow-2xl z-50 flex flex-col overflow-hidden">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b bg-white shrink-0">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{isEdit ? 'Edit Product' : 'Add New Product'}</h2>
            <p className="text-xs text-gray-500 mt-0.5">Fill out product details to display on your website</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-colors">
            <X size={20} />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <form onSubmit={handleSubmit(onSubmit)} className="flex-1 overflow-y-auto p-6 space-y-4">
          
          {/* Section 1: Basic Information */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('basic')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">📦 <span>Basic Information</span></span>
              {openSections.basic ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.basic && (
              <div className="p-5 border-t border-gray-100 space-y-4 bg-white">
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Product Name *</label>
                  <input
                    {...register('name')}
                    placeholder="e.g., Gold Plated Jhumka Earrings"
                    className={inputClass}
                  />
                  <p className="text-[12px] text-gray-400 mt-1">This is the title customers will see on the website.</p>
                  {errors.name && <p className="text-xs text-red-500 mt-1">{errors.name.message}</p>}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1 block">Category *</label>
                    <select {...register('category_id')} className={inputClass}>
                      <option value="">Select Category</option>
                      {allCats.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <p className="text-[12px] text-gray-400 mt-1">Select the collection this product belongs to.</p>
                    {errors.category_id && <p className="text-xs text-red-500 mt-1">{errors.category_id.message}</p>}
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1 block">Product Tag / Badge</label>
                    <input
                      {...register('badge')}
                      placeholder="e.g., Bestseller, New Arrival, Sale"
                      className={inputClass}
                    />
                    <p className="text-[12px] text-gray-400 mt-1">A colorful label shown over the product image.</p>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Also show in</label>
                  <div className="flex flex-wrap gap-2">
                    {allCats
                      .filter((c) => c.id !== Number(watchedCategoryId))
                      .map((c) => {
                        const checked = extraCategoryIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs cursor-pointer transition ${
                              checked ? 'border-primary bg-primary/10 text-primary' : 'border-gray-200 text-gray-600 hover:border-gray-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={checked}
                              onChange={() =>
                                setExtraCategoryIds((prev) =>
                                  checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                                )
                              }
                            />
                            {c.label}
                          </label>
                        );
                      })}
                  </div>
                  <p className="text-[12px] text-gray-400 mt-1">Pick any other collections this product should appear in.</p>
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Description</label>
                  <textarea
                    {...register('description')}
                    rows={4}
                    placeholder="Describe the piece — materials, style, occasion, craftsmanship..."
                    className={inputClass}
                  />
                  <p className="text-[12px] text-gray-400 mt-1">Use blank lines for paragraphs and start lines with - for bullet points.</p>
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Pricing & Inventory */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('pricing')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">💰 <span>Pricing & Inventory</span></span>
              {openSections.pricing ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.pricing && (
              <div className="p-5 border-t border-gray-100 space-y-4 bg-white">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1 block">Selling Price (₹) *</label>
                    <input
                      type="number"
                      step="0.01"
                      {...register('price')}
                      className={inputClass}
                      placeholder="699"
                    />
                    <p className="text-[12px] text-gray-400 mt-1">Active price customers will pay.</p>
                    {errors.price && <p className="text-xs text-red-500 mt-1">{errors.price.message}</p>}
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1 block">Original Price (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      {...register('original_price')}
                      className={inputClass}
                      placeholder="999"
                    />
                    <p className="text-[12px] text-gray-400 mt-1">Shows a strikethrough sale price (e.g. <del>₹999</del>).</p>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1 block">Base Stock Quantity *</label>
                    <input
                      type="number"
                      {...register('stock_qty')}
                      className={inputClass}
                      placeholder="10"
                      disabled={hasVariants}
                    />
                    <p className="text-[12px] text-gray-400 mt-1">
                      {hasVariants
                        ? 'Stock is managed per variant combination below.'
                        : 'Total units available. Has colours or sizes? Add them in Colours & Sizes below.'}
                    </p>
                    {errors.stock_qty && <p className="text-xs text-red-500 mt-1">{errors.stock_qty.message}</p>}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-gray-100">
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1 block">Cost per item (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      {...register('cost_price')}
                      className={inputClass}
                      placeholder="350"
                    />
                    <p className="text-[12px] text-gray-400 mt-1">What you paid for it. Customers won&apos;t see this.</p>
                    {errors.cost_price && <p className="text-xs text-red-500 mt-1">{errors.cost_price.message}</p>}
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-gray-700 mb-1 block">Profit</span>
                    <p className={`px-3 py-2 rounded-lg bg-gray-50 border border-gray-100 text-sm font-medium ${pricingMargin && pricingMargin.profit < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                      {pricingMargin ? formatInr(pricingMargin.profit) : '--'}
                    </p>
                    <p className="text-[12px] text-gray-400 mt-1">Selling price minus cost per item.</p>
                  </div>
                  <div>
                    <span className="text-xs font-semibold text-gray-700 mb-1 block">Margin</span>
                    <p className={`px-3 py-2 rounded-lg bg-gray-50 border border-gray-100 text-sm font-medium ${pricingMargin && pricingMargin.profit < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                      {pricingMargin ? `${pricingMargin.margin}%` : '--'}
                    </p>
                    <p className="text-[12px] text-gray-400 mt-1">Profit as a share of the selling price.</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Colours & Sizes */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('variants')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">🎨 <span>Colours &amp; Sizes</span><span className="text-xs font-normal text-gray-400">colour swatches, bangle and ring sizes</span></span>
              {openSections.variants ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.variants && (
              <div className="p-5 border-t border-gray-100 space-y-5 bg-white">
                <div className="rounded-lg bg-green-50 border border-green-100 p-3 text-xs text-green-800 leading-relaxed">
                  <strong>How variants work:</strong> Use &ldquo;Add colours&rdquo;, &ldquo;Bangle sizes&rdquo; or &ldquo;Ring sizes&rdquo;, or &ldquo;+ Add Variant Type&rdquo; for anything else. The customer pays the <strong>sum</strong> of the selected options&rsquo; prices, so put the full price on one type (e.g. each colour = ₹699) and ₹0 on the others (e.g. sizes), or a small extra for bigger sizes. Stock is set per combination in the &ldquo;Variant Combinations&rdquo; table below — the only stock field that matters.
                </div>

                {variantError && (
                  <div className="rounded-lg bg-red-50 border border-red-100 p-3 flex gap-2 text-xs text-red-800">
                    <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    <span>{variantError}</span>
                  </div>
                )}

                {/* Dynamic Variant Groups */}
                <div className="space-y-3">
                  {variantGroups.map((group) => (
                    <div key={group.id} className="rounded-xl border border-gray-200 bg-gray-50/40 overflow-hidden">
                      {/* Group header: label + remove */}
                      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
                        <input
                          value={group.label}
                          onChange={(e) => {
                            const v = e.target.value;
                            setVariantGroups(prev => prev.map(g => g.id === group.id ? { ...g, label: v } : g));
                          }}
                          placeholder='Variant label shown to customer (e.g. "Select Size", "Select Packet Size", "Select Colour")'
                          className={`${inputClass} flex-1 bg-white font-medium`}
                        />
                        <button
                          type="button"
                          onClick={() => setVariantGroups(prev => prev.filter(g => g.id !== group.id))}
                          className="p-2 text-red-400 hover:bg-red-50 rounded-lg transition shrink-0"
                          aria-label="Remove variant type"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      {/* Always-show-options toggle */}
                      <div className="flex items-center gap-2 px-3 pb-2">
                        <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={group.always_show_options}
                            onChange={(e) => {
                              const v = e.target.checked;
                              setVariantGroups(prev => prev.map(g => g.id === group.id ? { ...g, always_show_options: v } : g));
                            }}
                            className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                          />
                          <span>
                            Always show every option (ignores stock)
                            <span className="text-gray-400 font-normal">
                              &nbsp;— e.g. always display Small / Medium / Large
                            </span>
                          </span>
                        </label>
                        {/size/i.test(group.label) && !group.always_show_options && (
                          <span className="text-[11px] font-medium text-amber-600 bg-amber-50 border border-amber-100 rounded-full px-2 py-0.5">
                            Tip: this label looks like a size group — tick the box so sizes always appear
                          </span>
                        )}
                      </div>

                      {/* Options */}
                      <div className="px-3 pb-3 space-y-2">
                        {group.options.map((opt) => {
                          const isColourGroup = /colou?r/i.test(group.label);
                          return (
                          <div key={opt.id} className="rounded-lg border border-gray-200 bg-white p-2.5 space-y-2">
                            {/* Row 1: image/color + name + remove */}
                            <div className="flex gap-2 items-center">
                              {isColourGroup ? (
                                /* Color swatch picker */
                                <label
                                  className="relative h-10 w-10 rounded-full border-2 border-gray-300 overflow-hidden shrink-0 cursor-pointer hover:border-primary/60 transition shadow-sm"
                                  title={opt.color_hex ? `Colour: ${opt.color_hex}` : 'Click to pick a colour'}
                                  style={{ backgroundColor: opt.color_hex || '#e5e7eb' }}
                                >
                                  <input
                                    type="color"
                                    value={opt.color_hex || '#000000'}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setVariantGroups(prev => prev.map(g => g.id !== group.id ? g : {
                                        ...g, options: g.options.map(o => o.id !== opt.id ? o : { ...o, color_hex: v }),
                                      }));
                                    }}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                  />
                                </label>
                              ) : (
                                /* Clickable image thumbnail / upload trigger — shows first image */
                                <label
                                  className={`relative h-10 w-10 rounded-lg border border-gray-200 overflow-hidden bg-gray-50 shrink-0 flex items-center justify-center cursor-pointer hover:border-primary/60 transition group ${uploadingOptionImage === opt.id ? 'opacity-60 pointer-events-none' : ''}`}
                                  title="Recommended size: 1200x1200px square. Center the jewellery for mobile and desktop views."
                                >
                                  {uploadingOptionImage === opt.id ? (
                                    <Loader2 size={14} className="animate-spin text-primary" />
                                  ) : opt.image_urls[0] ? (
                                    <>
                                      <OptimizedImage widths={[400]} sizes="64px" src={opt.image_urls[0]} alt={opt.name || 'option'} className="h-full w-full object-cover" />
                                      <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center">{opt.image_urls.length}</span>
                                    </>
                                  ) : (
                                    <div className="flex flex-col items-center gap-0.5 text-primary/60">
                                      <Upload size={13} />
                                      <span className="text-[9px] font-medium leading-none">Image</span>
                                    </div>
                                  )}
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="hidden"
                                    onChange={(e) => { void handleOptionImageUpload(group.id, opt.id, e.target.files?.[0]); e.target.value = ''; }}
                                  />
                                </label>
                              )}

                              {/* Name */}
                              <div className="flex-1 flex flex-col gap-1">
                                <input
                                  value={opt.name}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setVariantGroups(prev => prev.map(g => g.id !== group.id ? g : {
                                      ...g, options: g.options.map(o => o.id !== opt.id ? o : { ...o, name: v }),
                                    }));
                                  }}
                                  placeholder={isColourGroup ? 'Colour name (e.g. "Forest Green")' : 'Name (e.g. "4 Inch", "100 gm")'}
                                  className={`${inputClass} flex-1`}
                                />
                                {isColourGroup && (
                                  <span className="text-[11px] text-gray-400 pl-1">
                                    {opt.color_hex ? opt.color_hex : 'Click the circle to pick a colour'}
                                  </span>
                                )}
                              </div>

                              {/* Remove option */}
                              <button
                                type="button"
                                onClick={() => setVariantGroups(prev => prev.map(g => g.id !== group.id ? g : {
                                  ...g, options: g.options.filter(o => o.id !== opt.id),
                                }))}
                                disabled={group.options.length <= 1}
                                className="p-2 text-red-400 hover:bg-red-50 rounded-lg transition shrink-0 disabled:opacity-30"
                                aria-label="Remove option"
                              >
                                <X size={14} />
                              </button>
                            </div>

                            {/* Row 2: price + stock + (colour: image upload) */}
                            <div className="flex gap-2 items-center flex-wrap pl-12">
                              {/* Price */}
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-xs text-gray-500">₹</span>
                                <input
                                  type="number"
                                  min={0}
                                  value={opt.price}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    setVariantGroups(prev => prev.map(g => g.id !== group.id ? g : {
                                      ...g, options: g.options.map(o => o.id !== opt.id ? o : { ...o, price: v }),
                                    }));
                                  }}
                                  placeholder="Price"
                                  className="w-24 px-2 py-1.5 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                                />
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-xs text-gray-500">Cost ₹</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={opt.cost}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setVariantGroups(prev => prev.map(g => g.id !== group.id ? g : {
                                      ...g, options: g.options.map(o => o.id !== opt.id ? o : { ...o, cost: v }),
                                    }));
                                  }}
                                  placeholder="Cost"
                                  title="Cost per item for this option (admin only)"
                                  className="w-24 px-2 py-1.5 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                                />
                              </div>

                              {/* Colour variants: quick add-photo button (full management in table below) */}
                              {isColourGroup && (
                                <label
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-gray-50 text-[12px] font-medium text-primary cursor-pointer hover:bg-green-50 shrink-0 ${uploadingOptionImage === opt.id ? 'opacity-60 pointer-events-none' : ''}`}
                                  title="Recommended size: 1200x1200px square. Center the jewellery for mobile and desktop views."
                                >
                                  {uploadingOptionImage === opt.id
                                    ? <Loader2 size={12} className="animate-spin" />
                                    : opt.image_urls[0]
                                    ? <OptimizedImage widths={[400]} sizes="16px" src={opt.image_urls[0]} alt="" className="h-4 w-4 rounded object-cover" />
                                    : <Upload size={12} />}
                                  <span>{opt.image_urls.length > 0 ? `${opt.image_urls.length} photo${opt.image_urls.length > 1 ? 's' : ''}` : 'Add photo'}</span>
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="hidden"
                                    onChange={(e) => { void handleOptionImageUpload(group.id, opt.id, e.target.files?.[0]); e.target.value = ''; }}
                                  />
                                </label>
                              )}
                            </div>
                          </div>
                        );
                        })}

                        {/* Add Option */}
                        <button
                          type="button"
                          onClick={() => setVariantGroups(prev => prev.map(g => g.id !== group.id ? g : {
                            ...g, options: [...g.options, { ...emptyOption(), price: g.options[g.options.length - 1]?.price ?? 0 }],
                          }))}
                          className="w-full py-1.5 border border-dashed border-primary/30 rounded-lg text-xs text-primary font-medium hover:bg-green-50/50 hover:border-primary/50 transition"
                        >
                          + Add Option
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add Variant Type */}
                <div className="flex flex-wrap gap-2">
                  {([
                    ['colour', 'Add colours'],
                    ['bangle', 'Bangle sizes'],
                    ['ring', 'Ring sizes'],
                  ] as [VariantPreset, string][]).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setVariantGroups(prev => [
                        ...prev,
                        presetGroup(preset, prev.length === 0 ? Number(watchedPrice) || 0 : 0),
                      ])}
                      className="px-3 py-2 rounded-lg border border-primary/30 bg-white text-xs font-semibold text-primary hover:bg-green-50 transition flex items-center gap-1.5"
                    >
                      <Plus size={13} />
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setVariantGroups(prev => [...prev, emptyGroup()])}
                  className="w-full py-2.5 border-2 border-dashed border-primary/25 rounded-xl text-sm font-semibold text-primary hover:bg-green-50/50 hover:border-primary/50 transition flex items-center justify-center gap-2"
                >
                  <Plus size={15} />
                  Add Variant Type
                </button>

                {/* ── Variant Combinations Image Table ────────────────────────────── */}
                {(() => {
                  const comboRows = buildComboRows(variantGroups);
                  if (comboRows.length === 0) return null;
                  const overCap = comboRows.length > COMBO_CAP;
                  const visibleRows = overCap ? comboRows.slice(0, COMBO_CAP) : comboRows;
                  const hasAnyComboImage = Object.values(comboImageUrls).some(a => a.length > 0);
                  return (
                    <div className="border-t pt-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-semibold text-gray-700 block">Variant Combinations &amp; Images</span>
                          <p className="text-[11px] text-gray-400 mt-0.5">
                            Upload a photo for each combination — shown in the gallery when that exact combo is selected.
                            Combinations without a photo fall back to the colour option's image, then the default image.
                          </p>
                          <p className="text-[11px] text-red-600 font-semibold mt-1">
                            Recommended size: 1200x1200px square. Keep the exact variant centered for mobile and desktop galleries.
                          </p>
                        </div>
                        {hasAnyComboImage && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!confirm('Clear all combination images?')) return;
                              setComboImageKeys({});
                              setComboImageUrls({});
                            }}
                            className="text-xs text-red-500 hover:text-red-600 font-medium border border-red-200 px-2 py-1 rounded hover:bg-red-50 transition shrink-0"
                          >
                            Clear all combo images
                          </button>
                        )}
                      </div>

                      {comboRows.some((row) => comboPriceCost(row.key).price <= 0) && (
                        <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 flex gap-2 items-start text-xs text-red-800">
                          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                          <span>
                            Some combinations cost ₹0. The customer pays the sum of the selected option prices, so give each colour (or each size) its price.
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                        <span>Set stock for every combination:</span>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          placeholder="e.g. 10"
                          onKeyDown={(e) => {
                            if (e.key !== 'Enter') return;
                            e.preventDefault();
                            const n = Math.max(0, Math.floor(Number(e.currentTarget.value)));
                            if (!Number.isFinite(n)) return;
                            setComboStock(prev => {
                              const next = { ...prev };
                              for (const row of comboRows) next[row.key] = n;
                              return next;
                            });
                          }}
                          className="w-24 rounded-lg border border-gray-300 px-2 py-1.5 text-sm text-gray-800 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                        />
                        <span className="text-gray-400">press Enter to apply</span>
                      </div>

                      {overCap && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 flex gap-2 items-start text-xs text-amber-800">
                          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                          <span>
                            {comboRows.length} combinations total — showing first {COMBO_CAP}. Reduce options or groups to see all combinations.
                          </span>
                        </div>
                      )}

                      <div className="overflow-x-auto border rounded-lg bg-gray-50/50">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-gray-100 text-gray-600 border-b">
                            <tr>
                              <th className="p-3 font-medium">Combination</th>
                              <th className="p-3 font-medium">Price / Profit</th>
                              <th className="p-3 font-medium">
                                Stock
                                <span className="font-normal text-gray-400 ml-1">(per combination)</span>
                              </th>
                              <th className="p-3 font-medium">
                                Images
                                <span className="font-normal text-gray-400 ml-1">(optional — falls back to colour / default image)</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleRows.map((row) => {
                              const imgs = comboImageUrls[row.key] || [];
                              const keys = comboImageKeys[row.key] || [];
                              return (
                                <tr key={row.key} className="border-b last:border-0 bg-white">
                                  <td className="p-3 font-semibold text-gray-800 whitespace-nowrap align-top pt-4">
                                    {row.label}
                                  </td>
                                  <td className="p-3 align-top pt-4 whitespace-nowrap">
                                    {(() => {
                                      const { price, cost } = comboPriceCost(row.key);
                                      const pm = calcProfitMargin(price, cost);
                                      return (
                                        <>
                                          <span className="font-medium text-gray-800 block">{formatInr(price)}</span>
                                          <span className={`text-[11px] ${pm && pm.profit < 0 ? 'text-red-600' : 'text-gray-500'}`}>
                                            {pm ? `${formatInr(pm.profit)} · ${pm.margin}%` : 'Add cost to see margin'}
                                          </span>
                                        </>
                                      );
                                    })()}
                                  </td>
                                  <td className="p-3 align-top pt-3.5">
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={comboStock[row.key] ?? 0}
                                      onChange={(e) => {
                                        const n = Number(e.target.value);
                                        setComboStock(prev => ({
                                          ...prev,
                                          [row.key]: Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0,
                                        }));
                                      }}
                                      className="w-20 rounded-lg border border-gray-300 px-2 py-1.5 text-sm text-gray-800 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                                    />
                                  </td>
                                  <td className="p-3">
                                    <div className="flex flex-col gap-2">
                                      {imgs.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                          {imgs.map((url, idx) => (
                                            <div key={idx} className="relative group h-12 w-12 rounded border overflow-hidden bg-gray-50 shrink-0">
                                              <OptimizedImage widths={[400]} sizes="48px" src={url} alt="" className="h-full w-full object-cover" />
                                              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                <button
                                                  type="button"
                                                  onClick={() => handleRemoveComboImage(row.key, idx)}
                                                  className="p-0.5 text-red-400 hover:text-red-300 bg-black/40 rounded text-[10px] leading-none"
                                                  title="Remove"
                                                >✕</button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                      {imgs.length === 0 && (
                                        <p className="text-[11px] text-gray-400 italic">No image — will use fallback</p>
                                      )}
                                      {keys.length < 8 && (
                                        <label
                                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border bg-white text-[12px] font-medium text-primary cursor-pointer hover:bg-green-50 self-start transition ${uploadingComboKey === row.key ? 'opacity-60 pointer-events-none' : ''}`}
                                        >
                                          {uploadingComboKey === row.key
                                            ? <Loader2 size={10} className="animate-spin" />
                                            : <Upload size={10} />}
                                          {uploadingComboKey === row.key ? 'Uploading…' : 'Add Image'}
                                          <input
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp"
                                            className="hidden"
                                            onChange={(e) => { void handleComboImageUpload(row.key, e.target.files?.[0]); e.target.value = ''; }}
                                          />
                                        </label>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}

                {/* Default Fallback Image */}
                <div className="border-t pt-4 space-y-2">
                  <label className="text-xs font-semibold text-gray-700 block">Default Variant Image</label>
                  <p className="text-[11px] text-red-600 font-semibold">
                    Recommended size: 1200x1200px square. Fallback shown if a selected option has no image of its own.
                  </p>
                  <div className="flex gap-3 items-center">
                    <div className="h-16 w-16 rounded-lg border overflow-hidden bg-white shrink-0 flex items-center justify-center">
                      {defaultImageUrl
                        ? <OptimizedImage widths={[400]} sizes="64px" src={defaultImageUrl} alt="Default" className="h-full w-full object-cover" />
                        : <ImageIcon size={22} className="text-gray-300" />}
                    </div>
                    <div className="flex-1">
                      <label className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-white text-xs font-medium text-primary cursor-pointer hover:bg-green-50 w-full justify-center ${uploadingDefaultImage ? 'opacity-60 pointer-events-none' : ''}`}>
                        <Upload size={14} />
                        {uploadingDefaultImage ? 'Uploading…' : defaultImageKey ? 'Change default image' : 'Upload default image'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => { void handleDefaultImageUpload(e.target.files?.[0]); e.target.value = ''; }}
                        />
                      </label>
                      {defaultImageKey && (
                        <button type="button" onClick={() => { setDefaultImageKey(''); setDefaultImageUrl(''); }}
                          className="text-xs text-red-500 hover:text-red-600 mt-1 font-medium">
                          Remove image
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Images */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('images')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">🖼️ <span>Images & Gallery</span></span>
              {openSections.images ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.images && (
              <div className="p-5 border-t border-gray-100 space-y-4 bg-white">
                
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Upload Images (Files)</label>
                  <p className="text-[11px] text-red-600 font-semibold mb-2">
                    Recommended size: 1200x1200px square. Keep jewellery centered with padding so it looks good in product cards, desktop gallery, and mobile gallery.
                  </p>
                  <div className="border-2 border-dashed border-gray-200 hover:border-primary/50 rounded-xl p-6 text-center transition-colors cursor-pointer relative">
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleFileChange}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <Upload size={28} className="mx-auto text-gray-400 mb-2" />
                    <p className="text-xs font-medium text-gray-700">Click or drag images here to upload</p>
                    <p className="text-[11px] text-gray-400 mt-1">Supports JPG, PNG, WEBP. Max 5MB per file.</p>
                  </div>

                  {filePreviews.length > 0 && (
                    <div className="grid grid-cols-4 gap-3 mt-4">
                      {filePreviews.map((preview, idx) => (
                        <div key={idx} className="relative aspect-square border rounded-lg overflow-hidden group">
                          <img src={preview} alt="Upload preview" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 shadow transition opacity-90"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>


                {/* Manage URLs for both New and Existing */}
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Image URLs List</label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={newImageUrl}
                      onChange={(e) => setNewImageUrl(e.target.value)}
                      placeholder="Paste image web address (https://...)"
                      className="flex-1 px-3 py-2 border rounded-lg text-sm focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddImageUrl}
                      className="px-4 py-2 bg-primary text-white rounded-lg text-sm hover:bg-primary/95 transition font-semibold"
                    >
                      Add URL
                    </button>
                  </div>
                  <p className="text-[12px] text-gray-400 mt-1">You can also paste links from Unsplash, ImageKit, or external hosting.</p>

                  {productImages.length > 0 && (
                    <div className="grid grid-cols-4 gap-3 mt-4">
                      {productImages.map((url, idx) => (
                        <div key={idx} className="relative aspect-square border rounded-lg overflow-hidden group bg-gray-50">
                          <OptimizedImage widths={[400]} sizes="(min-width: 768px) 120px, 25vw" src={url} alt="Gallery" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => handleRemoveImageUrl(idx)}
                            className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 shadow transition opacity-90"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {productImages.length === 0 && !filePreviews.length && (
                    <p className="text-xs text-gray-400 italic text-center py-4 border rounded-xl bg-gray-50/50 mt-4">No images added yet.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Section 5: FAQs */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('faqs')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">❓ <span>FAQs</span></span>
              {openSections.faqs ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.faqs && (
              <div className="p-5 border-t border-gray-100 space-y-4 bg-white">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <label className="text-xs font-semibold text-gray-700 block">Product FAQs</label>
                      <p className="text-[12px] text-gray-400">Questions & answers shown on the product page. Leave empty to show default FAQs.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFaqItems(prev => [...prev, { ...DEFAULT_FAQ }])}
                      className="px-2.5 py-1 text-xs text-primary font-medium hover:bg-primary-light/10 border border-primary/20 rounded transition"
                    >
                      + Add FAQ
                    </button>
                  </div>
                  <div className="space-y-3">
                    {faqItems.map((item, index) => (
                      <div key={index} className="rounded-xl border border-gray-200 p-3 bg-gray-50/40 space-y-2">
                        <div className="flex items-start gap-2">
                          <div className="flex-1 space-y-1.5">
                            <input
                              value={item.question}
                              onChange={(e) => setFaqItems(prev => prev.map((f, i) => i === index ? { ...f, question: e.target.value } : f))}
                              placeholder="Question (e.g. Does this come in a gift box?)"
                              className="w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                            <textarea
                              value={item.answer}
                              onChange={(e) => setFaqItems(prev => prev.map((f, i) => i === index ? { ...f, answer: e.target.value } : f))}
                              placeholder="Answer"
                              rows={2}
                              className="w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-primary resize-y"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setFaqItems(prev => prev.filter((_, i) => i !== index))}
                            className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg transition shrink-0 mt-0.5"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                    {faqItems.length === 0 && (
                      <p className="text-xs text-gray-400 italic text-center py-2">No FAQs added yet. Default FAQs will be shown on the product page.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 6: Care & styling tips */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('tips')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">✨ <span>Care, Shipping &amp; More Info</span></span>
              {openSections.tips ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.tips && (
              <div className="p-5 border-t border-gray-100 space-y-4 bg-white">
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Care tips</label>
                  <textarea
                    value={careTipsText}
                    onChange={(e) => setCareTipsText(e.target.value)}
                    rows={4}
                    placeholder={'Keep away from water and perfume\nStore in the pouch it came in'}
                    className={inputClass}
                  />
                  <p className="text-[12px] text-gray-400 mt-1">One tip per line. Leave empty to show the standard jewellery care tips.</p>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Styling tips</label>
                  <textarea
                    value={stylingTipsText}
                    onChange={(e) => setStylingTipsText(e.target.value)}
                    rows={4}
                    placeholder={'Pair with a silk saree for weddings\nLet it shine with a high neckline'}
                    className={inputClass}
                  />
                  <p className="text-[12px] text-gray-400 mt-1">One tip per line. Leave empty to hide styling tips for this product.</p>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">Shipping information</label>
                  <textarea
                    value={shippingInfo}
                    onChange={(e) => setShippingInfo(e.target.value)}
                    rows={4}
                    maxLength={3000}
                    placeholder={'Dispatched within 1 to 2 business days\nDelivered in 3 to 7 business days'}
                    className={inputClass}
                  />
                  <p className="text-[12px] text-gray-400 mt-1">Each line becomes a point. Leave empty to show the standard shipping information.</p>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1 block">More information</label>
                  <textarea
                    value={moreInfo}
                    onChange={(e) => setMoreInfo(e.target.value)}
                    rows={4}
                    maxLength={3000}
                    placeholder={'Material: brass with gold-tone plating\nWeight: 18 g per pair\nClosure: push-back'}
                    className={inputClass}
                  />
                  <p className="text-[12px] text-gray-400 mt-1">Materials, size, weight or anything else. Each line becomes a point. Leave empty to hide this dropdown.</p>
                </div>
              </div>
            )}
          </div>

          {/* Section 7: SEO & Visibility */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('seo')}
              className="w-full flex items-center justify-between px-5 py-4 font-semibold text-sm text-gray-800 hover:bg-gray-50 text-left"
            >
              <span className="flex items-center gap-2">🔍 <span>SEO & Search Tags</span></span>
              {openSections.seo ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {openSections.seo && (
              <div className="p-5 border-t border-gray-100 space-y-4 bg-white">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <div>
                      <label className="text-xs font-semibold text-gray-700">Search Tags</label>
                      <p className="text-[12px] text-gray-400">Add words customers might search (e.g. "gold", "bridal", "kundan").</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => addTag({ value: '' })}
                      className="px-2.5 py-1 text-xs text-primary font-medium hover:bg-primary-light/10 border border-primary/20 rounded transition"
                    >
                      + Add Tag
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {tagFields.map((f, i) => (
                      <div key={f.id} className="flex items-center gap-1 border rounded-lg bg-gray-50 px-2 py-1">
                        <input
                          {...register(`tags.${i}.value`)}
                          placeholder="tag"
                          className="w-20 bg-transparent border-0 outline-none text-xs p-0 focus:ring-0"
                        />
                        <button
                          type="button"
                          onClick={() => removeTag(i)}
                          className="text-red-400 hover:text-red-600"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    {tagFields.length === 0 && (
                      <p className="text-xs text-gray-400 italic py-2">No tags added yet.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

        </form>

        {/* Modal Action Buttons */}
        <div className="p-4 sm:p-5 border-t bg-white shrink-0 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 border border-gray-300 rounded-xl text-sm font-medium hover:bg-gray-50 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit(onSubmit)}
            disabled={!formReady || submitting || uploadingOptionImage !== null || uploadingDefaultImage || uploadingComboKey !== null}
            className="flex-1 py-2.5 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-primary/95 disabled:opacity-60 transition"
          >
            {!formReady
              ? (!formInitialized ? 'Loading...' : 'Loading image keys...')
              : uploadingOptionImage !== null
              ? 'Uploading Image...'
              : uploadingDefaultImage
              ? 'Uploading Default Image...'
              : submitting
              ? 'Saving Product...'
              : (isEdit ? 'Save Changes' : 'Publish Product')}
          </button>
        </div>

      </div>
    </>
  );
}

export default function ProductsAdminPage() {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [page, setPage] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  
  const [activeTab, setActiveTab] = useState<'all' | 'active' | 'inactive' | 'low_stock'>(() => (searchParams.get('low_stock') ? 'low_stock' : 'all'));

  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get('category') ?? '');
  const lowStockLimit = useAdminCounts().data?.low_stock_threshold ?? 0;

  const { data, isLoading } = useAdminProducts({
    search: search || undefined,
    category_slug: categoryFilter || undefined,
    status: activeTab === 'active' || activeTab === 'inactive' ? activeTab : 'all',
    max_stock: activeTab === 'low_stock' ? lowStockLimit : undefined,
    page,
    limit: 20,
  });
  const deleteMutation = useDeleteProduct();
  const activeMutation = useSetProductActive();
  const bulkMutation = useBulkProducts();
  const { data: categoryTree } = useCategoriesAdmin();
  const categoryOptions = useMemo(() => flattenCategories(categoryTree), [categoryTree]);
  const categoryById = useMemo(() => new Map(categoryOptions.map((c) => [c.id, c])), [categoryOptions]);
  const filterCategory = categoryOptions.find((c) => c.slug === categoryFilter);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [categoryMode, setCategoryMode] = useState<CategoryMode>('set_category');
  const [selectingAll, setSelectingAll] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const listFilters = {
    search: search || undefined,
    category_slug: categoryFilter || undefined,
    status: activeTab === 'active' || activeTab === 'inactive' ? activeTab : ('all' as const),
    max_stock: activeTab === 'low_stock' ? lowStockLimit : undefined,
  };

  async function handleExport() {
    setExporting(true);
    try {
      await downloadCsv('/admin/products/export', listFilters, 'products.csv');
    } catch {
      toast.error('Export failed');
    } finally {
      setExporting(false);
    }
  }

  async function runBulk(action: ProductBulkActionName, extra: { category_id?: number; from_category_id?: number; stock_delta?: number } = {}) {
    const ids = [...selected];
    if (!ids.length) return;
    if (action === 'hide' && !confirm(`Hide ${ids.length} product(s) from the store?`)) return;
    if (action === 'delete' && !confirm(`Permanently delete ${ids.length} product(s)? This can't be undone. Past orders keep showing them.`)) return;
    if (action === 'delete') setDeleting(ids.length);
    try {
      const result = await bulkMutation.mutateAsync({ ids, action, ...extra });
      if (action === 'delete') {
        toast.success(`${result.updated.length} product(s) deleted`);
      } else if (action === 'set_category' || action === 'add_category' || action === 'remove_category') {
        const target = categoryById.get(extra.category_id ?? 0)?.name ?? 'category';
        const verb = action === 'set_category' ? `moved to ${target}` : action === 'add_category' ? `now also in ${target}` : `removed from ${target}`;
        const skipped = result.skipped.length
          ? ` · ${result.skipped.length} skipped (${action === 'add_category' ? 'already there' : `${target} isn't an extra category on them`})`
          : '';
        toast.success(`${result.updated.length} product(s) ${verb}${skipped}`);
      } else {
        const skipped = result.skipped.length ? ` · ${result.skipped.length} skipped (stock is per variant, use Inventory)` : '';
        toast.success(`${result.updated.length} product(s) updated${skipped}`);
      }
      setSelected(new Set());
      setBulkCategory('');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Bulk update failed'));
    } finally {
      setDeleting(null);
    }
  }

  function handleBulkCategory() {
    const categoryId = Number(bulkCategory);
    if (!categoryId) return;
    const target = categoryById.get(categoryId);
    if (categoryMode === 'set_category' && target && !target.is_active) {
      if (!confirm(`"${target.name}" is hidden, so these products won't show in any visible collection unless they have extra categories. Move anyway?`)) return;
    }
    runBulk(categoryMode, {
      category_id: categoryId,
      from_category_id: categoryMode === 'set_category' && filterCategory && filterCategory.id !== categoryId ? filterCategory.id : undefined,
    });
  }

  async function selectAllMatching() {
    setSelectingAll(true);
    try {
      const { ids, total } = await fetchMatchingProductIds(listFilters);
      setSelected(new Set(ids));
      if (total > ids.length) toast(`Selected the first ${ids.length} of ${total}. Run the action, then select again for the rest.`);
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Could not select all products'));
    } finally {
      setSelectingAll(false);
    }
  }

  function changeCategoryFilter(slug: string) {
    setCategoryFilter(slug);
    setPage(1);
    setSelected(new Set());
  }

  function handleBulkStock() {
    const raw = prompt('Adjust stock by (use a negative number to reduce):');
    if (raw === null) return;
    const delta = Number.parseInt(raw, 10);
    if (!Number.isFinite(delta) || delta === 0) {
      toast.error('Enter a whole number other than 0');
      return;
    }
    runBulk('adjust_stock', { stock_delta: delta });
  }

  function toggleSelected(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleHide(id: number, name: string) {
    if (!confirm(`Hide "${name}" from the store? You can restore it later from the Hidden tab.`)) return;
    try {
      await activeMutation.mutateAsync({ id, is_active: false });
      toast.success('Product hidden');
    } catch {
      toast.error('Failed to hide product');
    }
  }

  async function handleDelete(id: number, name: string) {
    if (!confirm(`Permanently delete "${name}"? This can't be undone. Past orders keep showing it.`)) return;
    setDeleting(1);
    try {
      await deleteMutation.mutateAsync(id);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast.success('Product deleted');
    } catch (err) {
      toast.error(getApiErrorDetail(err, 'Failed to delete product'));
    } finally {
      setDeleting(null);
    }
  }

  async function handleRestore(id: number) {
    try {
      await activeMutation.mutateAsync({ id, is_active: true });
      toast.success('Product restored');
    } catch {
      toast.error('Failed to restore product');
    }
  }

  const displayedItems = data?.items ?? [];
  const allSelected = displayedItems.length > 0 && displayedItems.every((p) => selected.has(p.id));

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      displayedItems.forEach((p) => (allSelected ? next.delete(p.id) : next.add(p.id)));
      return next;
    });
  }

  function categoryCell(p: Product) {
    const main = categoryById.get(p.category_id);
    const extras = (p.additional_category_ids ?? []).map((id) => categoryById.get(id)?.name).filter(Boolean);
    return (
      <span title={extras.length ? `Also in: ${extras.join(', ')}` : undefined}>
        <span className={main && !main.is_active ? 'text-amber-700' : ''}>{main?.name ?? '—'}</span>
        {extras.length > 0 && <span className="text-gray-400"> +{extras.length} more</span>}
      </span>
    );
  }

  const getStockBadge = (qty: number) => {
    if (qty === 0) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-red-100 text-red-800">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
          Out of Stock
        </span>
      );
    }
    if (qty <= lowStockLimit) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          Low Stock ({qty})
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-0.5 rounded-full bg-green-100 text-green-800">
        <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
        Healthy ({qty})
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {deleting !== null && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-white/70 backdrop-blur-[1px] cursor-wait" role="alertdialog" aria-busy="true" aria-label="Deleting products">
          <div className="flex items-center gap-3 rounded-xl border bg-white px-5 py-4 shadow-lg">
            <Loader2 size={20} className="animate-spin text-red-600" />
            <span className="text-sm font-semibold text-gray-800">
              Deleting {deleting} product{deleting === 1 ? '' : 's'}…
            </span>
          </div>
        </div>
      )}

      {/* Title Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Products Catalog</h1>
          <p className="text-xs text-gray-500 mt-0.5">Manage details, stock levels, variants, and visibility of products on the website.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Link
            to="/admin/inventory"
            className="px-4 py-2.5 border text-gray-700 hover:bg-gray-50 text-sm rounded-lg font-semibold flex items-center justify-center gap-2 transition"
          >
            <Boxes size={16} /> Inventory
          </Link>
          <button
            onClick={handleExport}
            disabled={exporting}
            className="px-4 py-2.5 border text-gray-700 hover:bg-gray-50 text-sm rounded-lg font-semibold flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Export CSV
          </button>
          <button
            onClick={() => setShowBulkImport(true)}
            className="px-4 py-2.5 border border-primary text-primary hover:bg-primary/5 text-sm rounded-lg font-semibold flex items-center justify-center gap-2 transition"
          >
            <Upload size={16} /> Bulk Import
          </button>
          <button
            onClick={() => { setEditingProduct(null); setShowModal(true); }}
            className="px-4 py-2.5 bg-primary hover:bg-primary/95 text-white text-sm rounded-lg font-semibold flex items-center justify-center gap-2 transition"
          >
            <Plus size={16} /> Add Product
          </button>
        </div>
      </div>

      <CatalogTotals />

      {/* Filter Tabs & Search */}
      <div className="bg-white p-3 border rounded-xl flex flex-col md:flex-row gap-3 items-center justify-between">
        
        {/* Inventory alert tabs */}
        <div className="flex gap-1 border-b md:border-b-0 pb-2 md:pb-0 w-full md:w-auto overflow-x-auto">
          {([
            ['all', 'All Products'],
            ['active', 'Active'],
            ['inactive', 'Hidden'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => { setActiveTab(key); setPage(1); }}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === key
                  ? 'bg-primary/10 text-primary'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            onClick={() => { setActiveTab('low_stock'); setPage(1); }}
            className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'low_stock'
                ? 'bg-amber-100 text-amber-800'
                : 'text-gray-600 hover:bg-amber-50 hover:text-amber-800'
            }`}
          >
            <AlertTriangle size={13} />
            Low Stock Alerts
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
        <select
          value={categoryFilter}
          onChange={(e) => changeCategoryFilter(e.target.value)}
          className="border rounded-lg px-2 py-2 text-xs bg-white w-full sm:w-48"
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          {categoryOptions.map((c) => (
            <option key={c.id} value={c.slug}>{c.label}</option>
          ))}
        </select>

        {/* Search Input */}
        <div className="relative w-full md:w-64">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            placeholder="Search products..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-4 py-2 text-xs border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-light"
          />
        </div>
        </div>
      </div>

      {selected.size === 0 && (
        <p className="text-[12px] text-gray-500 flex items-center gap-1.5 px-1">
          <FolderInput size={13} className="text-primary shrink-0" />
          To move products to another category, pick the category they are in now, tick the products (or tick the top box to select all), then use Move to.
          {displayedItems.length > 0 && (
            <button onClick={toggleAll} className="sm:hidden ml-auto font-semibold text-primary shrink-0">Select all</button>
          )}
        </p>
      )}

      {selected.size > 0 && (
        <div className="bg-white border border-primary/30 rounded-xl p-3 flex flex-wrap items-center gap-2 shadow-sm">
          <span className="text-xs font-semibold text-gray-800 mr-1">{selected.size} selected</span>
          <button onClick={() => runBulk('restore')} disabled={bulkMutation.isPending} className="px-3 py-1.5 border rounded-lg text-xs font-semibold hover:bg-gray-50">
            Restore
          </button>
          <button onClick={() => runBulk('hide')} disabled={bulkMutation.isPending} className="px-3 py-1.5 border rounded-lg text-xs font-semibold hover:bg-gray-50">
            Hide
          </button>
          <button onClick={() => runBulk('delete')} disabled={bulkMutation.isPending} className="px-3 py-1.5 border border-red-200 text-red-700 rounded-lg text-xs font-semibold hover:bg-red-50">
            Delete
          </button>
          <button onClick={handleBulkStock} disabled={bulkMutation.isPending} className="px-3 py-1.5 border rounded-lg text-xs font-semibold hover:bg-gray-50">
            Adjust stock
          </button>
          <div className="flex flex-wrap items-center gap-1 border-l pl-2 ml-1">
            <FolderInput size={14} className="text-primary" />
            <select
              value={categoryMode}
              onChange={(e) => setCategoryMode(e.target.value as CategoryMode)}
              className="border rounded-lg px-2 py-1.5 text-xs bg-white font-semibold"
              aria-label="Category action"
              title={CATEGORY_MODES.find((m) => m.value === categoryMode)?.hint}
            >
              {CATEGORY_MODES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <select
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value)}
              className="border rounded-lg px-2 py-1.5 text-xs bg-white max-w-[12rem]"
              aria-label="Category"
            >
              <option value="">Choose category…</option>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
            <button
              onClick={handleBulkCategory}
              disabled={!bulkCategory || bulkMutation.isPending}
              className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-semibold hover:opacity-90 disabled:opacity-40"
            >
              {bulkMutation.isPending ? 'Saving…' : 'Apply'}
            </button>
          </div>
          <button onClick={() => setSelected(new Set())} className="ml-auto text-xs text-gray-500 hover:text-gray-800">
            Clear
          </button>
          <p className="basis-full text-[11px] text-gray-500">
            {CATEGORY_MODES.find((m) => m.value === categoryMode)?.hint}
            {categoryMode === 'set_category' && filterCategory ? ` They are also taken out of ${filterCategory.name}.` : ''}
            {data && data.total > selected.size && allSelected && (
              <button onClick={selectAllMatching} disabled={selectingAll} className="ml-2 font-semibold text-primary hover:underline disabled:opacity-50">
                {selectingAll ? 'Selecting…' : `Select all ${data.total} products${filterCategory ? ` in ${filterCategory.name}` : ''}`}
              </button>
            )}
          </p>
        </div>
      )}

      {/* Desktop List View */}
      <div className="hidden sm:block bg-white rounded-xl border overflow-x-auto shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 border-b bg-gray-50">
              <th className="pl-5 py-3.5 w-8">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all on this page" />
              </th>
              <th className="px-5 py-3.5 font-semibold text-xs">Product Details</th>
              <th className="px-5 py-3.5 font-semibold text-xs">Category</th>
              <th className="px-5 py-3.5 font-semibold text-xs">Price</th>
              <th className="px-5 py-3.5 font-semibold text-xs">Inventory Status</th>
              <th className="px-5 py-3.5 font-semibold text-xs">Active on Site</th>
              <th className="px-5 py-3.5 font-semibold text-xs w-24">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={7} className="px-5 py-12 text-center text-gray-400">Loading products database...</td></tr>
            ) : displayedItems.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center text-gray-400">
                  {activeTab === 'low_stock' ? 'Excellent! No products are currently low in stock.' : 'No products found.'}
                </td>
              </tr>
            ) : (
              displayedItems.map((p) => (
                <tr key={p.id} className={`border-b last:border-0 hover:bg-gray-50/50 transition-colors ${selected.has(p.id) ? 'bg-primary/5' : ''}`}>
                  <td className="pl-5 py-3">
                    <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleSelected(p.id)} aria-label={`Select ${p.name}`} />
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <OptimizedImage
                        src={p.images?.[0] || PLACEHOLDER_IMAGE}
                        alt={p.name}
                        widths={[400]}
                        sizes="40px"
                        className="w-10 h-10 rounded-lg object-cover bg-gray-100 shrink-0 border"
                      />
                      <div>
                        <span className="font-semibold text-gray-900 block">{p.name}</span>
                        {p.badge && (
                          <span className="inline-block mt-0.5 text-[10px] font-bold bg-[#E6F3EE] text-primary px-1.5 py-0.5 rounded">
                            {p.badge}
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs text-gray-700">
                    {categoryCell(p)}
                  </td>
                  <td className="px-5 py-3">
                    <span className="font-medium text-gray-900">₹{p.price}</span>
                    {p.original_price && (
                      <span className="text-gray-400 text-xs line-through ml-1.5">₹{p.original_price}</span>
                    )}
                    {(() => {
                      const pm = calcProfitMargin(p.price, p.cost_price);
                      return pm ? (
                        <span className={`block text-[11px] mt-0.5 ${pm.profit < 0 ? 'text-red-600' : 'text-gray-500'}`}>
                          Cost ₹{p.cost_price} · {pm.margin}% margin
                        </span>
                      ) : null;
                    })()}
                  </td>
                  <td className="px-5 py-3">{getStockBadge(p.stock_qty)}</td>
                  <td className="px-5 py-3">
                    <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full ${p.is_active ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                      {p.is_active ? 'Published' : 'Hidden'}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex gap-1">
                      <button
                        onClick={() => { setEditingProduct(p); setShowModal(true); }}
                        className="p-1.5 text-gray-400 hover:text-primary rounded-lg hover:bg-gray-50 transition"
                        title="Edit product info"
                      >
                        <Edit2 size={15} />
                      </button>
                      {p.is_active ? (
                        <button
                          onClick={() => handleHide(p.id, p.name)}
                          className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-50 transition"
                          title="Hide product"
                        >
                          <EyeOff size={15} />
                        </button>
                      ) : (
                        <button
                          onClick={() => handleRestore(p.id)}
                          className="p-1.5 text-green-600 hover:text-green-700 rounded-lg hover:bg-green-50 transition"
                          title="Restore product"
                        >
                          <RotateCcw size={15} />
                        </button>
                      )}
                      <button
                        onClick={() => handleDelete(p.id, p.name)}
                        className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition"
                        title="Delete product permanently"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Card List View */}
      <div className="sm:hidden space-y-2">
        {isLoading ? (
          <p className="text-center text-gray-400 py-8 text-sm">Loading products...</p>
        ) : displayedItems.length === 0 ? (
          <p className="text-center text-gray-400 py-8 text-sm">
            {activeTab === 'low_stock' ? 'No products low in stock.' : 'No products found.'}
          </p>
        ) : (
          displayedItems.map((p) => (
            <div key={p.id} className={`bg-white rounded-xl border p-3 flex gap-3 shadow-sm ${selected.has(p.id) ? 'border-primary/40 bg-primary/5' : ''}`}>
              <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleSelected(p.id)} aria-label={`Select ${p.name}`} className="self-center" />
              <OptimizedImage
                src={p.images?.[0] || PLACEHOLDER_IMAGE}
                alt={p.name}
                widths={[400]}
                sizes="48px"
                className="w-12 h-12 rounded-lg object-cover shrink-0 border bg-gray-50"
              />
              <div className="flex-1 min-w-0">
                <span className="font-semibold text-sm block truncate text-gray-900">{p.name}</span>
                <p className="text-[11px] text-gray-500 truncate">{categoryCell(p)}</p>
                <p className="text-xs font-semibold text-primary mt-0.5">
                  ₹{p.price}
                  {(() => {
                    const pm = calcProfitMargin(p.price, p.cost_price);
                    return pm ? <span className={`font-normal ml-1.5 ${pm.profit < 0 ? 'text-red-600' : 'text-gray-500'}`}>{pm.margin}% margin</span> : null;
                  })()}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5 items-center">
                  {getStockBadge(p.stock_qty)}
                </div>
              </div>
              <div className="flex flex-col gap-1 items-end shrink-0 justify-between">
                <div className="flex">
                  <button onClick={() => { setEditingProduct(p); setShowModal(true); }} className="p-2 text-gray-500 hover:text-primary">
                    <Edit2 size={15} />
                  </button>
                  {p.is_active ? (
                    <button onClick={() => handleHide(p.id, p.name)} className="p-2 text-gray-400 hover:text-gray-700" title="Hide product">
                      <EyeOff size={15} />
                    </button>
                  ) : (
                    <button onClick={() => handleRestore(p.id)} className="p-2 text-green-600 hover:text-green-700" title="Restore product">
                      <RotateCcw size={15} />
                    </button>
                  )}
                  <button onClick={() => handleDelete(p.id, p.name)} className="p-2 text-red-400 hover:text-red-600" title="Delete product permanently">
                    <Trash2 size={15} />
                  </button>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${p.is_active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                  {p.is_active ? 'Active' : 'Hidden'}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Pagination Controls */}
      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Prev</button>
          <span className="text-xs text-gray-500 font-medium">Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="px-3 py-1.5 border bg-white rounded-lg text-xs font-semibold disabled:opacity-30">Next</button>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <ProductModal
          key={editingProduct?.id ?? 'new'}
          editProduct={editingProduct}
          onClose={() => { setShowModal(false); setEditingProduct(null); }}
        />
      )}

      {/* Bulk Import Modal */}
      {showBulkImport && (
        <BulkImportModal onClose={() => setShowBulkImport(false)} />
      )}
    </div>
  );
}
