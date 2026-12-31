import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { usePublicIntegrations } from '@/hooks/useContent';
import { flushMetaQueue } from '@/lib/metaPixel';

const GA4 = /^G-[A-Z0-9]{4,20}$/;
const GTM = /^GTM-[A-Z0-9]{4,12}$/;
const PIXEL = /^[0-9]{5,20}$/;
const VERIFY = /^[A-Za-z0-9_-]{10,100}$/;

type Fbq = ((...args: unknown[]) => void) & {
  queue: unknown[];
  loaded: boolean;
  version: string;
  callMethod?: (...args: unknown[]) => void;
};

type Win = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  fbq?: Fbq;
  _fbq?: Fbq;
};

function addScript(id: string, src: string) {
  if (document.getElementById(id)) return;
  const el = document.createElement('script');
  el.id = id;
  el.async = true;
  el.src = src;
  document.head.appendChild(el);
}

function addMeta(name: string, content: string) {
  if (document.querySelector(`meta[name="${name}"]`)) return;
  const el = document.createElement('meta');
  el.name = name;
  el.content = content;
  document.head.appendChild(el);
}

export default function SiteIntegrations() {
  const { data } = usePublicIntegrations();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!data) return;
    const w = window as Win;

    if (VERIFY.test(data.search_console_verification)) addMeta('google-site-verification', data.search_console_verification);

    if (GTM.test(data.gtm_container_id)) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      addScript('gtm-script', `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(data.gtm_container_id)}`);
    }

    if (GA4.test(data.ga4_measurement_id)) {
      w.dataLayer = w.dataLayer || [];
      if (!w.gtag) {
        w.gtag = function gtag() {
          // eslint-disable-next-line prefer-rest-params
          w.dataLayer!.push(arguments);
        };
        w.gtag('js', new Date());
        w.gtag('config', data.ga4_measurement_id);
      }
      addScript('ga4-script', `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(data.ga4_measurement_id)}`);
    }

    if (PIXEL.test(data.meta_pixel_id) && !w.fbq) {
      const fbq: Fbq = Object.assign(
        (...args: unknown[]) => {
          if (fbq.callMethod) fbq.callMethod(...args);
          else fbq.queue.push(args);
        },
        { queue: [] as unknown[], loaded: true, version: '2.0' },
      );
      w.fbq = fbq;
      w._fbq = fbq;
      addScript('meta-pixel-script', 'https://connect.facebook.net/en_US/fbevents.js');
      fbq('init', data.meta_pixel_id);
    }
  }, [data]);

  useEffect(() => {
    const w = window as Win;
    if (!w.fbq) return;
    w.fbq('track', 'PageView');
    flushMetaQueue();
  }, [pathname, data]);

  return null;
}
