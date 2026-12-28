import { useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useBanners } from '@/hooks/useBanners';
import CurrencySwitcher from '@/components/ui/CurrencySwitcher';
import { freeShippingText, useFreeShippingThreshold } from '@/hooks/useFreeShippingThreshold';

// Dismissed state lives only in sessionStorage so a page refresh always
// shows the bar again. We do NOT use a long-lived cookie anymore.
const SESSION_KEY = 'ann_dismissed';

const FALLBACK_MESSAGES = [
  { title: '18k Gold Plated · Anti-Tarnish Guarantee · Hypoallergenic', cta_link: '/products' },
  { title: 'New Arrivals Every Week — Explore the Collection', cta_link: '/products?sort_by=newest' },
];

const Dot = () => (
  <span className="mx-5 text-[#C6A15E]/50 text-[9px] select-none" aria-hidden>✦</span>
);

export default function AnnouncementBar() {
  const { data: banners = [] } = useBanners('announcement');
  // Only dismissed for the current browser session — refresh always resets it.
  const [visible, setVisible] = useState(
    () => sessionStorage.getItem(SESSION_KEY) !== '1',
  );

  const threshold = useFreeShippingThreshold();
  const messages =
    banners.length > 0
      ? banners
      : [{ title: freeShippingText(threshold), cta_link: '/products' }, ...FALLBACK_MESSAGES];

  function dismiss() {
    sessionStorage.setItem(SESSION_KEY, '1');
    setVisible(false);
  }

  // Pad to at least 4 copies so the marquee is always a seamless closed loop
  // regardless of how many entries the admin has configured (even just 1).
  const MIN_COPIES = 4;
  const copies = Math.ceil(MIN_COPIES / messages.length);
  const loopMessages = Array.from({ length: copies }, () => messages).flat();

  const strip = loopMessages.map((msg, i) => (
    <span key={i} className="inline-flex items-center whitespace-nowrap">
      {i > 0 && <Dot />}
      <Link
        to={msg.cta_link || '/products'}
        className="hover:text-[#C6A15E] transition-colors tracking-[0.16em] text-[11px] sm:text-[12px] font-medium uppercase"
      >
        {msg.title}
      </Link>
    </span>
  ));

  return (
    <div className="w-full" style={{ backgroundColor: '#14342B' }}>
      {/* Scrolling text strip — clipped so the marquee loop is seamless */}
      {visible && (
        <div className="relative w-full flex items-center overflow-hidden" style={{ height: '36px' }}>
          <div className="flex-1 overflow-hidden">
            <div className="animate-marquee flex items-center whitespace-nowrap text-[#F9F8F6]/80">
              {strip}
              <Dot />
              {strip}
              <Dot />
            </div>
          </div>

          {/* Dismiss button */}
          <button
            onClick={dismiss}
            aria-label="Close announcement"
            className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full text-white/40 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {/* Currency switcher — own row below the promotional strip so the
          dropdown is never clipped by the marquee's overflow-hidden.
          Stays visible even when the announcement strip is dismissed. */}
      <div
        className={`flex justify-end pr-4 sm:pr-8 ${visible ? 'border-t border-white/10' : ''}`}
      >
        <CurrencySwitcher variant="compact" />
      </div>
    </div>
  );
}
