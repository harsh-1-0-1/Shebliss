import { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useHomeSections } from '@/hooks/useHomeSections';
import ProductCard from '@/components/product/ProductCard';
import { isNewArrivalsSection } from '@/lib/newArrivals';
import type { HomeSection } from '@/types';

function SectionRow({ section }: { section: HomeSection }) {
  const trackRef = useRef<HTMLDivElement>(null);

  const scrollByCards = (dir: number) => {
    const el = trackRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>('[data-slide-card]');
    const amount = card ? card.offsetWidth + 16 : 280;
    el.scrollBy({ left: dir * amount, behavior: 'smooth' });
  };

  return (
    <section className="w-full py-10 sm:py-16" style={{ backgroundColor: '#F9F8F6' }}>
      <div className="mx-auto px-4 sm:px-6 lg:px-10 xl:px-16">
        <div className="flex items-end justify-between gap-5 mb-5 sm:mb-7">
          <div className="min-w-0">
            <h2
              className="text-2xl sm:text-3xl lg:text-4xl leading-none text-[#1A1A1A]"
              style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontWeight: 500, letterSpacing: '0.03em' }}
            >
              {section.title}
            </h2>
            {section.subtitle && <p className="mt-2 text-sm text-[#767676]">{section.subtitle}</p>}
          </div>
          {section.products.length > 4 && (
            <div className="hidden lg:flex items-center gap-2 shrink-0">
              <button
                onClick={() => scrollByCards(-1)}
                aria-label="Scroll left"
                className="w-9 h-9 border border-[#1A1A1A]/20 flex items-center justify-center text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#F9F8F6] transition-colors"
              >
                <ChevronLeft size={16} strokeWidth={1.5} />
              </button>
              <button
                onClick={() => scrollByCards(1)}
                aria-label="Scroll right"
                className="w-9 h-9 border border-[#1A1A1A]/20 flex items-center justify-center text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#F9F8F6] transition-colors"
              >
                <ChevronRight size={16} strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        <div
          ref={trackRef}
          className="flex gap-3 sm:gap-4 overflow-x-auto snap-x snap-mandatory scrollbar-hide -mx-4 px-4 sm:mx-0 sm:px-0 pb-2"
        >
          {section.products.map((p) => (
            <div key={p.id} data-slide-card className="snap-start shrink-0 w-[44vw] sm:w-52 lg:w-56 xl:w-60">
              <ProductCard product={p} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function HomeSections() {
  const { data: sections = [] } = useHomeSections();
  return (
    <>
      {sections.filter((section) => !isNewArrivalsSection(section)).map((section) => (
        <SectionRow key={section.id} section={section} />
      ))}
    </>
  );
}
