import type { Category, HomeSection, Product } from '@/types';

const NEW_ARRIVALS = /new[\s_-]*arriv/i;

export function isNewArrivalsSection(section: HomeSection): boolean {
  return NEW_ARRIVALS.test(section.title);
}

export function findNewArrivalsCategory(categories: Category[]): Category | undefined {
  for (const c of categories) {
    if (NEW_ARRIVALS.test(c.slug) || NEW_ARRIVALS.test(c.name)) return c;
    const child = findNewArrivalsCategory(c.children ?? []);
    if (child) return child;
  }
  return undefined;
}

export function mergeNewArrivals(picked: Product[], inCategory: Product[], newest: Product[], min = 10, max = 20): Product[] {
  const seen = new Set<number>();
  const out: Product[] = [];
  const add = (list: Product[], limit: number) => {
    for (const p of list) {
      if (out.length >= limit) return;
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
  };
  add(picked, max);
  add(inCategory, max);
  add(newest, Math.max(min, out.length));
  return out;
}
