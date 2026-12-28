import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { buildSrcset, getVariantUrl, hasVariants } from '@/utils/image';

// Desktop hover-magnifier for a single image. Scales toward the cursor.
export function ZoomableImage({
  src,
  alt,
  zoom = 2.5,
  className = '',
}: {
  src: string;
  alt: string;
  zoom?: number;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [hovering, setHovering] = useState(false);
  const [fullSrc, setFullSrc] = useState<string | null>(null);

  function handleMove(e: React.MouseEvent) {
    const el = containerRef.current;
    const img = imgRef.current;
    if (!el || !img) return;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    img.style.transformOrigin = `${x}% ${y}%`;
  }

  // Show a resized variant until the first hover, then load the full original for sharp zoom
  const responsive = hasVariants(src) && fullSrc !== src;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden cursor-zoom-in ${className}`}
      onMouseEnter={() => {
        setHovering(true);
        setFullSrc(src);
      }}
      onMouseLeave={() => {
        setHovering(false);
        if (imgRef.current) imgRef.current.style.transformOrigin = '50% 50%';
      }}
      onMouseMove={handleMove}
    >
      <img
        ref={imgRef}
        src={src}
        srcSet={responsive ? buildSrcset(src) : undefined}
        sizes={responsive ? '(min-width: 1280px) 600px, 50vw' : undefined}
        onError={() => setFullSrc(src)}
        alt={alt}
        draggable={false}
        className="w-full h-full object-cover transition-transform duration-150 ease-out"
        style={{ transform: hovering ? `scale(${zoom})` : 'scale(1)' }}
      />
    </div>
  );
}

const MAX_SCALE = 4;
const TAP_ZOOM = 2.5;
const STEP = 1.6;

type Point = { x: number; y: number };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// Fullscreen image viewer. Touch: pinch to zoom, double-tap to zoom in/out, drag to pan,
// swipe to change photo. Mouse: click to zoom at the cursor, wheel to zoom, drag to pan.
export function ImageLightbox({
  images,
  startIndex = 0,
  alt,
  onClose,
  onIndexChange,
}: {
  images: string[];
  startIndex?: number;
  alt: string;
  onClose: () => void;
  onIndexChange?: (i: number) => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [zoomed, setZoomed] = useState(false);
  const [hiRes, setHiRes] = useState<ReadonlySet<number>>(() => new Set());
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const imgRefs = useRef<(HTMLImageElement | null)[]>([]);
  const view = useRef({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef({
    s: 1, x: 0, y: 0,
    mid: { x: 0, y: 0 }, dist: 1,
    start: { x: 0, y: 0 }, down: { x: 0, y: 0 },
    t: 0, moved: false, swipeDx: 0,
  });
  const lastTap = useRef<{ t: number; p: Point } | null>(null);

  useBodyScrollLock(true);

  const count = images.length;

  function lowResSrc(src: string) {
    return hasVariants(src) ? getVariantUrl(src, 1200) : src;
  }

  function loadHiRes(i: number) {
    setHiRes((prev) => (prev.has(i) ? prev : new Set(prev).add(i)));
  }

  function stageCenter(): Point {
    const r = stageRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 };
  }

  function bounds(s: number) {
    const stage = stageRef.current;
    const img = imgRefs.current[index];
    if (!stage || !img) return { x: 0, y: 0 };
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const nw = img.naturalWidth || w;
    const nh = img.naturalHeight || h;
    const fit = Math.min(w / nw, h / nh);
    return { x: Math.max(0, (nw * fit * s - w) / 2), y: Math.max(0, (nh * fit * s - h) / 2) };
  }

  function setView(s: number, x: number, y: number, animate: boolean) {
    const scale = clamp(s, 1, MAX_SCALE);
    const b = bounds(scale);
    view.current = { s: scale, x: clamp(x, -b.x, b.x), y: clamp(y, -b.y, b.y) };
    const img = imgRefs.current[index];
    if (img) {
      img.style.transition = animate ? 'transform 220ms ease-out' : 'none';
      img.style.transform = `translate3d(${view.current.x}px, ${view.current.y}px, 0) scale(${scale})`;
    }
    const isZoomed = scale > 1.01;
    setZoomed(isZoomed);
    if (isZoomed) loadHiRes(index);
  }

  function zoomAt(pt: Point, scale: number, animate: boolean) {
    const c = stageCenter();
    const { s, x, y } = view.current;
    const px = (pt.x - c.x - x) / s;
    const py = (pt.y - c.y - y) / s;
    const next = clamp(scale, 1, MAX_SCALE);
    setView(next, pt.x - c.x - px * next, pt.y - c.y - py * next, animate);
  }

  function toggleZoom(pt: Point) {
    if (view.current.s > 1.01) setView(1, 0, 0, true);
    else zoomAt(pt, TAP_ZOOM, true);
  }

  function zoomIn() {
    zoomAt(stageCenter(), Math.max(view.current.s * STEP, TAP_ZOOM), true);
  }

  function zoomOut() {
    const next = view.current.s / STEP;
    if (next < 1.1) setView(1, 0, 0, true);
    else zoomAt(stageCenter(), next, true);
  }

  function placeTrack(i: number, dx = 0, animate = true) {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = animate ? 'transform 300ms ease-out' : 'none';
    track.style.transform = `translateX(calc(${-i * 100}% + ${dx}px))`;
  }

  function goTo(i: number) {
    if (i < 0 || i >= count) return;
    const img = imgRefs.current[index];
    if (img) {
      img.style.transition = 'none';
      img.style.transform = '';
    }
    view.current = { s: 1, x: 0, y: 0 };
    setZoomed(false);
    placeTrack(i);
    if (i !== index) {
      setIndex(i);
      onIndexChange?.(i);
    }
  }

  function snapshot() {
    const pts = [...pointers.current.values()];
    const g = gesture.current;
    g.s = view.current.s;
    g.x = view.current.x;
    g.y = view.current.y;
    if (pts.length >= 2) {
      g.mid = midpoint(pts[0], pts[1]);
      g.dist = Math.max(1, distance(pts[0], pts[1]));
    } else if (pts.length === 1) {
      g.start = pts[0];
    }
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stageRef.current?.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (pointers.current.size === 1) {
      g.t = e.timeStamp;
      g.down = p;
      g.moved = false;
      g.swipeDx = 0;
    } else {
      g.moved = true;
      if (g.swipeDx !== 0) {
        g.swipeDx = 0;
        placeTrack(index);
      }
    }
    snapshot();
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    const p = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    const pts = [...pointers.current.values()];

    if (pts.length >= 2) {
      const mid = midpoint(pts[0], pts[1]);
      const next = clamp((g.s * distance(pts[0], pts[1])) / g.dist, 1, MAX_SCALE);
      const c = stageCenter();
      const px = (g.mid.x - c.x - g.x) / g.s;
      const py = (g.mid.y - c.y - g.y) / g.s;
      setView(next, mid.x - c.x - px * next, mid.y - c.y - py * next, false);
      return;
    }

    if (!g.moved && distance(p, g.down) > 8) g.moved = true;
    if (!g.moved) return;
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    if (view.current.s > 1.01) {
      setView(view.current.s, g.x + dx, g.y + dy, false);
    } else if (count > 1) {
      const edge = (index === 0 && dx > 0) || (index === count - 1 && dx < 0);
      g.swipeDx = edge ? dx / 3 : dx;
      placeTrack(index, g.swipeDx, false);
    }
  }

  function endPointer(e: React.PointerEvent, cancelled: boolean) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      snapshot();
      return;
    }

    if (!cancelled && !g.moved && e.timeStamp - g.t < 300) {
      const pt = { x: e.clientX, y: e.clientY };
      if (e.pointerType === 'mouse') {
        toggleZoom(pt);
        return;
      }
      const last = lastTap.current;
      if (last && e.timeStamp - last.t < 320 && distance(last.p, pt) < 40) {
        lastTap.current = null;
        toggleZoom(pt);
      } else {
        lastTap.current = { t: e.timeStamp, p: pt };
      }
      return;
    }

    if (g.swipeDx !== 0) {
      const width = stageRef.current?.clientWidth ?? 1;
      const dx = g.swipeDx;
      g.swipeDx = 0;
      if (dx < -width * 0.18) goTo(index + 1);
      else if (dx > width * 0.18) goTo(index - 1);
      else placeTrack(index);
    }
  }

  function handleWheel(e: React.WheelEvent) {
    zoomAt({ x: e.clientX, y: e.clientY }, view.current.s * Math.exp(-e.deltaY * 0.002), false);
  }

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowLeft') goTo(index - 1);
    else if (e.key === 'ArrowRight') goTo(index + 1);
    else if (e.key === '+' || e.key === '=') zoomIn();
    else if (e.key === '-') zoomOut();
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const arrowClass =
    'hidden sm:flex absolute top-1/2 -translate-y-1/2 z-10 w-11 h-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed';

  return createPortal(
    <div
      className="fixed inset-0 z-[110] bg-black/95 flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between p-3 sm:p-4 text-white shrink-0">
        <span className="text-xs text-white/70 tracking-wide">
          {count > 1 ? `${index + 1} / ${count}` : ''}
        </span>
        <button
          onClick={onClose}
          autoFocus
          className="p-2 hover:bg-white/10 rounded-full transition-colors"
          aria-label="Close viewer"
        >
          <X size={24} />
        </button>
      </div>

      <div className="relative flex-1 min-h-0">
        <div
          ref={stageRef}
          className={`absolute inset-0 overflow-hidden ${zoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => endPointer(e, false)}
          onPointerCancel={(e) => endPointer(e, true)}
          onWheel={handleWheel}
        >
          <div
            ref={trackRef}
            className="flex h-full"
            style={{ transform: `translateX(${-index * 100}%)`, transition: 'transform 300ms ease-out' }}
          >
            {images.map((src, i) => (
              <div key={i} className="w-full h-full shrink-0 flex items-center justify-center overflow-hidden">
                {Math.abs(i - index) <= 1 && (
                  <img
                    ref={(el) => {
                      imgRefs.current[i] = el;
                    }}
                    src={hiRes.has(i) ? src : lowResSrc(src)}
                    onError={() => loadHiRes(i)}
                    alt={count > 1 ? `${alt} ${i + 1} of ${count}` : alt}
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none"
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {count > 1 && (
          <>
            <button
              onClick={() => goTo(index - 1)}
              disabled={index === 0}
              className={`${arrowClass} left-4`}
              aria-label="Previous image"
            >
              <ChevronLeft size={24} />
            </button>
            <button
              onClick={() => goTo(index + 1)}
              disabled={index === count - 1}
              className={`${arrowClass} right-4`}
              aria-label="Next image"
            >
              <ChevronRight size={24} />
            </button>
          </>
        )}
      </div>

      <div className="flex flex-col items-center gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white shrink-0">
        <div className="flex items-center gap-4">
          <button
            onClick={zoomOut}
            disabled={!zoomed}
            className="p-2.5 rounded-full border border-white/30 hover:bg-white/10 transition-colors disabled:opacity-30"
            aria-label="Zoom out"
          >
            <ZoomOut size={18} />
          </button>
          <button
            onClick={zoomIn}
            className="p-2.5 rounded-full border border-white/30 hover:bg-white/10 transition-colors"
            aria-label="Zoom in"
          >
            <ZoomIn size={18} />
          </button>
        </div>
        <span className="text-[11px] text-white/50 tracking-wide">
          <span className="sm:hidden">Pinch or double-tap to zoom</span>
          <span className="hidden sm:inline">Click or scroll to zoom, drag to move</span>
        </span>
      </div>
    </div>,
    document.body,
  );
}
