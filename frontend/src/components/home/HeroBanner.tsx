import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { useBanners } from '@/hooks/useBanners';
import BannerImage from '@/components/banner/BannerImage';
import type { Banner } from '@/types';

const FALLBACK_FRAME = 'aspect-[2/1] sm:aspect-[16/7] lg:aspect-[21/8]';

function HeroSkeleton() {
  return <section className={`w-full skeleton-bone ${FALLBACK_FRAME}`} />;
}

function isInternal(link: string) {
  return link.startsWith('/');
}

function Slide({
  banner,
  index,
  active,
  onRatio,
}: {
  banner: Banner;
  index: number;
  active: boolean;
  onRatio: (ratio: number) => void;
}) {
  const image = banner.image_url || banner.image_url_mobile ? (
    <BannerImage
      banner={banner}
      className="w-full h-full object-cover object-center"
      loading={index === 0 ? 'eager' : 'lazy'}
      fetchPriority={index === 0 ? 'high' : 'auto'}
      onLoad={(e) => {
        const { naturalWidth, naturalHeight } = e.currentTarget;
        if (index === 0 && naturalWidth && naturalHeight) onRatio(naturalWidth / naturalHeight);
      }}
    />
  ) : (
    <div className="w-full h-full" style={{ backgroundColor: banner.bg_color || '#14342B' }} />
  );

  const className = 'block w-full h-full shrink-0 relative overflow-hidden';
  const link = banner.cta_link?.trim();
  if (link) {
    const label = banner.cta_text || banner.title;
    return isInternal(link) ? (
      <Link to={link} className={className} aria-hidden={!active} tabIndex={active ? 0 : -1} aria-label={label}>
        {image}
      </Link>
    ) : (
      <a href={link} className={className} aria-hidden={!active} tabIndex={active ? 0 : -1} aria-label={label}>
        {image}
      </a>
    );
  }
  return (
    <div className={className} aria-hidden={!active}>
      {image}
    </div>
  );
}

export default function HeroBanner() {
  const { data: banners = [], isLoading } = useBanners('hero');
  const slides = banners;

  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [ratio, setRatio] = useState<number | null>(null);
  const touchStartRef = useRef(0);

  const next = useCallback(() => setCurrent((c) => (c + 1) % slides.length), [slides.length]);
  const prev = useCallback(() => setCurrent((c) => (c - 1 + slides.length) % slides.length), [slides.length]);

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const id = setTimeout(next, 5000);
    return () => clearTimeout(id);
  }, [paused, next, current, slides.length]);

  if (isLoading) return <HeroSkeleton />;
  if (slides.length === 0) return null;

  return (
    <section
      className={clsx('relative w-full overflow-hidden group bg-card max-h-[85vh]', !ratio && FALLBACK_FRAME)}
      style={ratio ? { aspectRatio: String(ratio) } : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => { touchStartRef.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        const delta = e.changedTouches[0].clientX - touchStartRef.current;
        if (delta < -50) next();
        else if (delta > 50) prev();
      }}
    >
      <div
        className="flex h-full transition-transform duration-700 ease-in-out"
        style={{ transform: `translateX(-${current * 100}%)` }}
      >
        {slides.map((s, i) => (
          <Slide key={s.id ?? i} banner={s} index={i} active={i === current} onRatio={setRatio} />
        ))}
      </div>

      {slides.length > 1 && (
        <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2">
          {slides.map((_, idx) => (
            <button
              key={idx}
              onClick={() => setCurrent(idx)}
              aria-label={`Go to slide ${idx + 1}`}
              className={clsx(
                'transition-all duration-300',
                idx === current
                  ? 'w-8 h-[3px] bg-white shadow'
                  : 'w-3 h-[3px] bg-white/40 hover:bg-white/70',
              )}
            />
          ))}
        </div>
      )}

      {slides.length > 1 && (
        <>
          <button onClick={prev} aria-label="Previous"
            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 border border-white/25 bg-black/20 backdrop-blur-sm hidden sm:flex items-center justify-center text-white hover:bg-black/40 transition-all opacity-0 group-hover:opacity-100 duration-200">
            <ChevronLeft size={18} strokeWidth={1.5} />
          </button>
          <button onClick={next} aria-label="Next"
            className="absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 border border-white/25 bg-black/20 backdrop-blur-sm hidden sm:flex items-center justify-center text-white hover:bg-black/40 transition-all opacity-0 group-hover:opacity-100 duration-200">
            <ChevronRight size={18} strokeWidth={1.5} />
          </button>
        </>
      )}
    </section>
  );
}
