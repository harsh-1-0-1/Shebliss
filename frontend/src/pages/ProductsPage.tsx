import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useParams } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { useProducts } from '@/hooks/useProducts';
import { useCategories } from '@/hooks/useCategories';
import ProductCard from '@/components/product/ProductCard';
import SubcategoryCarousel from '@/components/product/SubcategoryCarousel';
import SkeletonCard from '@/components/ui/SkeletonCard';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import type { Product } from '@/types';

const SORT_OPTIONS = [
  { value: '', label: 'Featured' },
  { value: 'price_asc', label: 'Price: Low → High' },
  { value: 'price_desc', label: 'Price: High → Low' },
  { value: 'newest', label: 'Newest First' },
  { value: 'discount', label: 'Best Discount' },
];

const PRICE_RANGES = [
  { label: 'Under ₹500', min: '', max: '500' },
  { label: '₹500 – ₹1,000', min: '500', max: '1000' },
  { label: '₹1,000 – ₹2,500', min: '1000', max: '2500' },
  { label: '₹2,500+', min: '2500', max: '' },
];

const MATERIAL_TAGS = [
  { label: '18k Gold Plated', tag: '18k-gold' },
  { label: 'Rhodium / Silver', tag: 'rhodium' },
  { label: 'Kundan', tag: 'kundan' },
  { label: 'Polki', tag: 'polki' },
  { label: 'Antique', tag: 'antique' },
  { label: 'Temple', tag: 'temple' },
];

const OCCASION_TAGS = [
  { label: 'Bridal', tag: 'bridal' },
  { label: 'Festive', tag: 'festive' },
  { label: 'Everyday', tag: 'everyday' },
  { label: 'Party', tag: 'party' },
  { label: 'Traditional', tag: 'traditional' },
  { label: 'Minimal', tag: 'minimal' },
];

function titleCase(s: string) {
  return s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface FilterProps {
  selectedCategory: string;
  onCategory: (s: string) => void;
  minPrice: string;
  maxPrice: string;
  onMinPrice: (v: string) => void;
  onMaxPrice: (v: string) => void;
  selectedTags: string[];
  onTagToggle: (t: string) => void;
  availableColours: { name: string; hex: string }[];
  selectedColours: string[];
  onColourToggle: (hex: string) => void;
  inStock: boolean;
  onInStock: (v: boolean) => void;
  onReset: () => void;
}

function AccordionSection({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border-b border-[#EFECE6]">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between py-3.5 text-[12px] font-bold tracking-[0.16em] uppercase text-[#1A1A1A] hover:text-[#C6A15E] transition-colors"
      >
        {title}
        <ChevronDown size={13} className={`transition-transform duration-200 text-[#767676] ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="pb-4">{children}</div>}
    </div>
  );
}

function TagCheckbox({ label, tag, selectedTags, onTagToggle }: { label: string; tag: string; selectedTags: string[]; onTagToggle: (t: string) => void }) {
  const active = selectedTags.includes(tag);
  return (
    <label className="flex items-center gap-2.5 cursor-pointer group">
      <span
        onClick={() => onTagToggle(tag)}
        className={`w-4 h-4 shrink-0 border flex items-center justify-center transition-colors cursor-pointer ${active ? 'bg-[#1A1A1A] border-[#1A1A1A]' : 'border-[#EFECE6] group-hover:border-[#C6A15E]'}`}
      >
        {active && <span className="text-[#F9F8F6] text-[11px]">✓</span>}
      </span>
      <span onClick={() => onTagToggle(tag)} className="text-[13px] text-[#2B2421] group-hover:text-[#1A1A1A] transition-colors">{label}</span>
    </label>
  );
}

function FiltersSidebar({
  selectedCategory, onCategory,
  minPrice, maxPrice, onMinPrice, onMaxPrice,
  selectedTags, onTagToggle,
  availableColours, selectedColours, onColourToggle,
  inStock, onInStock,
  onReset,
}: FilterProps) {
  const { data: categories } = useCategories();
  const allCats = categories?.flatMap((c) => [c, ...(c.children ?? [])]) ?? [];

  // Active price range bucket
  const activePriceRange = PRICE_RANGES.find(
    (r) => r.min === minPrice && r.max === maxPrice,
  );

  function selectPriceRange(r: typeof PRICE_RANGES[number]) {
    if (activePriceRange?.label === r.label) {
      onMinPrice(''); onMaxPrice('');
    } else {
      onMinPrice(r.min); onMaxPrice(r.max);
    }
  }

  return (
    <div className="space-y-0">
      <div className="flex items-center justify-between py-3 border-b border-[#EFECE6]">
        <span className="text-[12px] font-bold tracking-[0.2em] uppercase text-[#1A1A1A]">Filters</span>
        <button onClick={onReset} className="text-[11px] font-semibold text-[#767676] hover:text-[#C6A15E] transition-colors uppercase tracking-wider">Clear all</button>
      </div>

      <AccordionSection title="Price Range">
        <div className="space-y-1.5">
          {PRICE_RANGES.map((r) => (
            <button key={r.label} onClick={() => selectPriceRange(r)}
              className={`w-full text-left text-[13px] px-3 py-2 transition-colors ${activePriceRange?.label === r.label ? 'bg-[#1A1A1A] text-[#F9F8F6]' : 'text-[#2B2421] hover:bg-[#EFECE6]'}`}
            >
              {r.label}
            </button>
          ))}
          <div className="flex gap-2 mt-2">
            <input type="number" placeholder="Min" value={minPrice} onChange={(e) => onMinPrice(e.target.value)}
              className="w-full px-2.5 py-2 text-[13px] border border-[#EFECE6] focus:outline-none focus:border-[#C6A15E] bg-white transition-colors" />
            <input type="number" placeholder="Max" value={maxPrice} onChange={(e) => onMaxPrice(e.target.value)}
              className="w-full px-2.5 py-2 text-[13px] border border-[#EFECE6] focus:outline-none focus:border-[#C6A15E] bg-white transition-colors" />
          </div>
        </div>
      </AccordionSection>

      <AccordionSection title="Category">
        <div className="space-y-0.5 max-h-56 overflow-y-auto scrollbar-none">
          <button onClick={() => onCategory('')}
            className={`block w-full text-left text-[13px] px-3 py-2 transition-colors ${!selectedCategory ? 'bg-[#1A1A1A] text-[#F9F8F6]' : 'text-[#2B2421] hover:bg-[#EFECE6]'}`}
          >
            All Jewellery
          </button>
          {allCats.map((c) => (
            <button key={c.slug} onClick={() => onCategory(c.slug)}
              className={`block w-full text-left text-[13px] px-3 py-2 transition-colors ${selectedCategory === c.slug ? 'bg-[#1A1A1A] text-[#F9F8F6]' : 'text-[#2B2421] hover:bg-[#EFECE6]'}`}
            >
              {c.parent_id ? <span className="pl-3">{c.name}</span> : c.name}
            </button>
          ))}
        </div>
      </AccordionSection>

      <AccordionSection title="Colour">
        {availableColours.length === 0 ? (
          <p className="text-[12px] text-[#767676] font-body">No colours on this page</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {availableColours.map((c) => {
              const active = selectedColours.includes(c.hex);
              return (
                <button
                  key={c.hex}
                  onClick={() => onColourToggle(c.hex)}
                  title={c.name}
                  aria-label={c.name}
                  className={`w-6 h-6 rounded-full border transition ${active ? 'border-[#1A1A1A] ring-2 ring-[#C6A15E]/40' : 'border-[#EFECE6] hover:border-[#C6A15E]'}`}
                  style={{ backgroundColor: c.hex }}
                />
              );
            })}
          </div>
        )}
      </AccordionSection>

      <AccordionSection title="Material / Finish">
        <div className="space-y-1.5">
          {MATERIAL_TAGS.map((m) => (
            <TagCheckbox key={m.tag} label={m.label} tag={m.tag} selectedTags={selectedTags} onTagToggle={onTagToggle} />
          ))}
        </div>
      </AccordionSection>

      <AccordionSection title="Occasion / Style">
        <div className="space-y-1.5">
          {OCCASION_TAGS.map((o) => (
            <TagCheckbox key={o.tag} label={o.label} tag={o.tag} selectedTags={selectedTags} onTagToggle={onTagToggle} />
          ))}
        </div>
      </AccordionSection>

      <AccordionSection title="Availability">
        <label className="flex items-center gap-2.5 cursor-pointer group">
          <span
            onClick={() => onInStock(!inStock)}
            className={`w-4 h-4 shrink-0 border flex items-center justify-center transition-colors cursor-pointer ${inStock ? 'bg-[#1A1A1A] border-[#1A1A1A]' : 'border-[#EFECE6] group-hover:border-[#C6A15E]'}`}
          >
            {inStock && <span className="text-[#F9F8F6] text-[11px]">✓</span>}
          </span>
          <span className="text-[13px] text-[#2B2421]">In Stock Only</span>
        </label>
      </AccordionSection>
    </div>
  );
}

export default function ProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(false);
  const [minPrice, setMinPrice] = useState(searchParams.get('min_price') || '');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('max_price') || '');
  const [inStock, setInStock] = useState(false);
  const [selectedColours, setSelectedColours] = useState<string[]>([]);
  const topRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(mobileFiltersOpen);

  // Support both new route param (/category/:slug) and legacy query param (?category=)
  const routeParams = useParams<{ slug: string }>();

  // Use route param if on /category/:slug, otherwise fall back to query param
  const categoryFromRoute = routeParams.slug;
  const categoryFromQuery = searchParams.get('category') || '';
  const category = categoryFromRoute || categoryFromQuery;
  const search = searchParams.get('search') || '';
  const sort = searchParams.get('sort_by') || '';
  const page = Number(searchParams.get('page')) || 1;
  const tagParam = searchParams.get('tags') || searchParams.get('tag') || '';
  const selectedTags = useMemo(() => tagParam.split(',').filter(Boolean), [tagParam]);

  function updateParams(updates: Record<string, string>) {
    const p = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([k, v]) => v ? p.set(k, v) : p.delete(k));
    p.delete('page');
    setSearchParams(p);
  }

  function setPage(n: number) {
    const p = new URLSearchParams(searchParams);
    if (n > 1) { p.set('page', String(n)); } else { p.delete('page'); }
    setSearchParams(p);
    topRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleTagToggle(tag: string) {
    const next = selectedTags.includes(tag) ? selectedTags.filter((t) => t !== tag) : [...selectedTags, tag];
    updateParams({ tags: next.join(',') });
  }

  function handleColourToggle(hex: string) {
    setSelectedColours((prev) =>
      prev.includes(hex) ? prev.filter((c) => c !== hex) : [...prev, hex],
    );
  }

  function resetFilters() {
    setMinPrice(''); setMaxPrice(''); setInStock(false); setSelectedColours([]);
    setSearchParams({});
  }

  // Sync price inputs to URL
  useEffect(() => { updateParams({ min_price: minPrice }); }, [minPrice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { updateParams({ max_price: maxPrice }); }, [maxPrice]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, isLoading } = useProducts({
    category_slug: category || undefined,
    search: search || undefined,
    sort_by: sort || undefined,
    min_price: minPrice ? Number(minPrice) : undefined,
    max_price: maxPrice ? Number(maxPrice) : undefined,
    tags: selectedTags.length ? selectedTags.join(',') : undefined,
    page,
    limit: 24,
  });

  const hasFilters = !!(category || minPrice || maxPrice || selectedTags.length || inStock || selectedColours.length);
  const pageTitle = search ? `Results for "${search}"` : category ? titleCase(category) : selectedTags.length === 1 ? titleCase(selectedTags[0]) : 'All Jewellery';

  const items = useMemo(() => data?.items ?? [], [data]);

  // Colour options present on the current result page (client-side filter).
  const availableColours = useMemo(() => {
    const seen = new Set<string>();
    const out: { name: string; hex: string }[] = [];
    for (const p of items) {
      for (const g of p.variants?.variant_groups ?? []) {
        if (!/colou?r/i.test(g.label)) continue;
        for (const o of g.options ?? []) {
          const hex = o.color_hex || '';
          if (!hex || seen.has(hex)) continue;
          seen.add(hex);
          out.push({ name: o.name, hex });
        }
      }
    }
    return out;
  }, [items]);

  function matchesColours(p: Product, colours: string[]): boolean {
    for (const g of p.variants?.variant_groups ?? []) {
      if (!/colou?r/i.test(g.label)) continue;
      for (const o of g.options ?? []) {
        if (o.color_hex && colours.includes(o.color_hex)) return true;
      }
    }
    return false;
  }

  const filteredItems = selectedColours.length
    ? items.filter((p) => matchesColours(p, selectedColours))
    : items;

  const filterProps: FilterProps = {
    selectedCategory: category,
    onCategory: (s) => updateParams({ category: s }),
    minPrice, maxPrice,
    onMinPrice: setMinPrice,
    onMaxPrice: setMaxPrice,
    selectedTags, onTagToggle: handleTagToggle,
    availableColours, selectedColours, onColourToggle: handleColourToggle,
    inStock, onInStock: setInStock,
    onReset: resetFilters,
  };

  return (
    <div ref={topRef} style={{ backgroundColor: '#F9F8F6' }}>
      <title>{`${pageTitle} | Shebliss Fashion`}</title>
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-16 py-6 sm:py-10">

        {/* Page header */}
        <div className="mb-6 sm:mb-8">
          <p className="text-[10px] font-bold tracking-[0.28em] uppercase text-[#C6A15E] mb-1">Collection</p>
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
            <h1
              className="text-3xl sm:text-4xl text-[#1A1A1A] leading-none"
              style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontWeight: 500, letterSpacing: '0.03em' }}
            >
              {pageTitle}
            </h1>
            <p className="text-[13px] text-[#767676] font-body shrink-0">
              {data ? `Showing ${(page - 1) * 24 + 1}–${Math.min(page * 24, data.total)} of ${data.total} results` : ''}
            </p>
          </div>
        </div>

        {/* Subcategory carousel - only show for category pages */}
        {category && <SubcategoryCarousel categorySlug={category} />}

        {/* ── Full-width filter / sort bar (desktop + mobile) ── */}
        <div className="flex items-center gap-3 mb-0 pb-4 border-b border-[#EFECE6]">
          {/* Filter toggle button */}
          <button
            onClick={() => { setMobileFiltersOpen(true); }}
            className="lg:hidden flex items-center gap-2 px-4 py-2.5 border border-[#1A1A1A] text-[12px] font-bold tracking-[0.12em] uppercase text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#F9F8F6] transition-colors"
          >
            <SlidersHorizontal size={14} />
            Filter
            {hasFilters && <span className="w-1.5 h-1.5 rounded-full bg-[#C6A15E]" />}
          </button>
          <button
            onClick={() => setDesktopFiltersOpen((v) => !v)}
            className="hidden lg:flex items-center gap-2 px-4 py-2.5 border text-[12px] font-bold tracking-[0.12em] uppercase transition-colors
              border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#F9F8F6]"
            style={desktopFiltersOpen ? { backgroundColor: '#1A1A1A', color: '#F9F8F6' } : {}}
          >
            <SlidersHorizontal size={14} />
            Filter
            {hasFilters && <span className="w-1.5 h-1.5 rounded-full bg-[#C6A15E]" />}
          </button>

          {/* Product count — centre */}
          <span className="flex-1 text-center text-[12px] text-[#767676] tracking-wider font-body hidden sm:block">
            {data ? `${data.total} products` : ''}
          </span>

          {/* Sort — right */}
          <div className="relative flex-1 sm:flex-none">
            <select
              value={sort}
              onChange={(e) => updateParams({ sort_by: e.target.value })}
              className="w-full sm:w-auto appearance-none border border-[#EFECE6] bg-white text-[13px] font-medium text-[#2B2421] py-2.5 pl-3 pr-8 focus:outline-none focus:border-[#C6A15E] transition-colors"
            >
              {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#767676] pointer-events-none" />
          </div>
        </div>

        {/* ── Collapsible desktop filter panel ── */}
        {desktopFiltersOpen && (
          <div className="hidden lg:block border-b border-[#EFECE6] mb-6 py-5">
            <div className="grid grid-cols-5 gap-6">
              {/* Price Range */}
              <div>
                <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#1A1A1A] mb-3">Price Range</p>
                <div className="space-y-1.5">
                  {PRICE_RANGES.map((r) => {
                    const active = filterProps.minPrice === r.min && filterProps.maxPrice === r.max && (r.min !== '' || r.max !== '');
                    return (
                      <button key={r.label}
                        onClick={() => {
                          if (active) { filterProps.onMinPrice(''); filterProps.onMaxPrice(''); }
                          else { filterProps.onMinPrice(r.min); filterProps.onMaxPrice(r.max); }
                        }}
                        className={`block w-full text-left text-[12px] px-2.5 py-1.5 transition-colors ${active ? 'bg-[#1A1A1A] text-[#F9F8F6]' : 'text-[#2B2421] hover:bg-[#EFECE6]'}`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                  <div className="flex gap-2 mt-2">
                    <input type="number" placeholder="Min" value={filterProps.minPrice} onChange={(e) => filterProps.onMinPrice(e.target.value)}
                      className="w-full px-2 py-1.5 text-[12px] border border-[#EFECE6] focus:outline-none focus:border-[#C6A15E] bg-white" />
                    <input type="number" placeholder="Max" value={filterProps.maxPrice} onChange={(e) => filterProps.onMaxPrice(e.target.value)}
                      className="w-full px-2 py-1.5 text-[12px] border border-[#EFECE6] focus:outline-none focus:border-[#C6A15E] bg-white" />
                  </div>
                </div>
              </div>

              {/* Material / Finish */}
              <div>
                <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#1A1A1A] mb-3">Material</p>
                <div className="space-y-1.5">
                  {MATERIAL_TAGS.map((m) => (
                    <TagCheckbox key={m.tag} label={m.label} tag={m.tag} selectedTags={filterProps.selectedTags} onTagToggle={filterProps.onTagToggle} />
                  ))}
                </div>
              </div>

              {/* Occasion / Style */}
              <div>
                <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#1A1A1A] mb-3">Occasion</p>
                <div className="space-y-1.5">
                  {OCCASION_TAGS.map((o) => (
                    <TagCheckbox key={o.tag} label={o.label} tag={o.tag} selectedTags={filterProps.selectedTags} onTagToggle={filterProps.onTagToggle} />
                  ))}
                </div>
              </div>

              {/* Colour */}
              <div>
                <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#1A1A1A] mb-3">Colour</p>
                {filterProps.availableColours.length === 0 ? (
                  <p className="text-[12px] text-[#767676]">No colours on this page</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {filterProps.availableColours.map((c) => {
                      const active = filterProps.selectedColours.includes(c.hex);
                      return (
                        <button key={c.hex} onClick={() => filterProps.onColourToggle(c.hex)} title={c.name} aria-label={c.name}
                          className={`w-6 h-6 rounded-full border transition ${active ? 'border-[#1A1A1A] ring-2 ring-[#C6A15E]/40' : 'border-[#EFECE6] hover:border-[#C6A15E]'}`}
                          style={{ backgroundColor: c.hex }}
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Availability + Clear */}
              <div>
                <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#1A1A1A] mb-3">Availability</p>
                <label className="flex items-center gap-2.5 cursor-pointer group mb-4">
                  <span onClick={() => filterProps.onInStock(!filterProps.inStock)}
                    className={`w-4 h-4 shrink-0 border flex items-center justify-center transition-colors cursor-pointer ${filterProps.inStock ? 'bg-[#1A1A1A] border-[#1A1A1A]' : 'border-[#EFECE6] group-hover:border-[#C6A15E]'}`}
                  >
                    {filterProps.inStock && <span className="text-[#F9F8F6] text-[11px]">✓</span>}
                  </span>
                  <span className="text-[13px] text-[#2B2421]">In Stock Only</span>
                </label>
                {hasFilters && (
                  <button onClick={resetFilters} className="text-[11px] font-semibold text-[#767676] hover:text-[#C6A15E] transition-colors uppercase tracking-wider">
                    Clear all filters
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Product grid — full width ── */}
        <div className="mt-6">
          <ErrorBoundary>
            {isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
                {Array.from({ length: 15 }).map((_, i) => <SkeletonCard key={i} />)}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
                <p className="font-display text-2xl text-[#1A1A1A]" style={{ fontFamily: "'Cormorant Garamond', Georgia, serif" }}>No results found</p>
                <p className="text-[14px] text-[#767676]">Try adjusting your filters or explore a different category.</p>
                <button onClick={resetFilters} className="mt-2 px-6 py-2.5 border border-[#1A1A1A] text-[12px] font-bold tracking-[0.14em] uppercase hover:bg-[#1A1A1A] hover:text-[#F9F8F6] transition-colors">
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
                {filteredItems.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </ErrorBoundary>

          {/* Pagination */}
          {data && data.pages > 1 && (
            <div className="flex items-center justify-center gap-1.5 mt-12">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)}
                className="w-9 h-9 flex items-center justify-center border border-[#EFECE6] text-[#767676] hover:border-[#1A1A1A] hover:text-[#1A1A1A] disabled:opacity-30 transition-colors"
              >
                <ChevronLeft size={15} />
              </button>
              {Array.from({ length: data.pages }, (_, i) => i + 1)
                .filter((p) => p === 1 || p === data.pages || Math.abs(p - page) <= 1)
                .map((p, idx, arr) => (
                  <span key={p} className="flex items-center gap-1.5">
                    {idx > 0 && arr[idx - 1] !== p - 1 && <span className="text-[#EFECE6] text-sm">…</span>}
                    <button onClick={() => setPage(p)}
                      className={`w-9 h-9 text-[13px] font-semibold border transition-colors ${p === page ? 'bg-[#1A1A1A] text-[#F9F8F6] border-[#1A1A1A]' : 'border-[#EFECE6] text-[#767676] hover:border-[#1A1A1A] hover:text-[#1A1A1A]'}`}
                    >
                      {p}
                    </button>
                  </span>
                ))}
              <button disabled={page >= data.pages} onClick={() => setPage(page + 1)}
                className="w-9 h-9 flex items-center justify-center border border-[#EFECE6] text-[#767676] hover:border-[#1A1A1A] hover:text-[#1A1A1A] disabled:opacity-30 transition-colors"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile filter bottom drawer */}
      {mobileFiltersOpen && (
        <>
          <div className="fixed inset-0 bg-black/50 z-50 lg:hidden" onClick={() => setMobileFiltersOpen(false)} />
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-[#F9F8F6] max-h-[88vh] flex flex-col lg:hidden animate-slide-up">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EFECE6] shrink-0">
              <span className="text-[12px] font-bold tracking-[0.2em] uppercase text-[#1A1A1A] flex items-center gap-2">
                <SlidersHorizontal size={14} /> Filters
              </span>
              <button onClick={() => setMobileFiltersOpen(false)} className="w-8 h-8 flex items-center justify-center text-[#767676] hover:text-[#1A1A1A]">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-2">
              <FiltersSidebar {...filterProps} />
            </div>
            <div className="shrink-0 px-5 py-4 border-t border-[#EFECE6] safe-bottom">
              <button onClick={() => setMobileFiltersOpen(false)}
                className="w-full py-3.5 bg-[#1A1A1A] text-[#F9F8F6] text-[12px] font-bold tracking-[0.14em] uppercase hover:bg-[#2B2421] transition-colors"
              >
                Apply Filters
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
