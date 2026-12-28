import type { LucideIcon } from 'lucide-react';
import { Home, Inbox, Tag, Users, Percent, LayoutTemplate, Megaphone, Settings, BarChart3 } from 'lucide-react';
import type { AdminCounts } from '@/hooks/useAdmin';

export interface AdminNavChild {
  to: string;
  label: string;
  badge?: keyof AdminCounts;
  staff?: boolean;
}

export interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: keyof AdminCounts;
  match?: string[];
  children?: AdminNavChild[];
  staff?: boolean;
}

export const ADMIN_NAV: AdminNavItem[] = [
  { to: '/admin', label: 'Home', icon: Home },
  {
    to: '/admin/orders',
    label: 'Orders',
    icon: Inbox,
    badge: 'orders_to_fulfil',
    staff: true,
    match: ['/admin/orders', '/admin/abandoned-checkouts', '/admin/damage-claims'],
    children: [
      { to: '/admin/abandoned-checkouts', label: 'Abandoned checkouts' },
      { to: '/admin/damage-claims', label: 'Damage claims', badge: 'open_damage_claims' },
    ],
  },
  {
    to: '/admin/products',
    label: 'Products',
    icon: Tag,
    badge: 'pending_reviews',
    staff: true,
    match: ['/admin/products', '/admin/inventory', '/admin/categories', '/admin/reviews'],
    children: [
      { to: '/admin/inventory', label: 'Inventory', staff: true },
      { to: '/admin/categories', label: 'Collections', staff: true },
      { to: '/admin/reviews', label: 'Reviews', badge: 'pending_reviews', staff: true },
    ],
  },
  {
    to: '/admin/users',
    label: 'Customers',
    icon: Users,
    match: ['/admin/users', '/admin/customers', '/admin/corporate'],
    children: [{ to: '/admin/corporate', label: 'Corporate inquiries', badge: 'new_inquiries' }],
  },
  {
    to: '/admin/newsletter',
    label: 'Marketing',
    icon: Megaphone,
    match: ['/admin/newsletter'],
    children: [{ to: '/admin/newsletter', label: 'Newsletter' }],
  },
  { to: '/admin/reports', label: 'Profit & stock', icon: BarChart3 },
  { to: '/admin/coupons', label: 'Discounts', icon: Percent },
  {
    to: '/admin/banners',
    label: 'Content',
    icon: LayoutTemplate,
    staff: true,
    match: ['/admin/banners', '/admin/home-sections', '/admin/stories', '/admin/testimonials', '/admin/blog', '/admin/pages', '/admin/menus', '/admin/media'],
    children: [
      { to: '/admin/banners', label: 'Banners', staff: true },
      { to: '/admin/home-sections', label: 'Homepage sections', staff: true },
      { to: '/admin/pages', label: 'Pages', staff: true },
      { to: '/admin/menus', label: 'Menus', staff: true },
      { to: '/admin/media', label: 'Media library', staff: true },
      { to: '/admin/stories', label: 'Stories', staff: true },
      { to: '/admin/testimonials', label: 'Testimonials', staff: true },
      { to: '/admin/blog', label: 'Blog posts', staff: true },
    ],
  },
];

export const ADMIN_SETTINGS_NAV: AdminNavItem = { to: '/admin/settings', label: 'Settings', icon: Settings };

export const ADMIN_PAGE_SHORTCUTS: { to: string; label: string; keywords: string }[] = [
  { to: '/admin/pages', label: 'Pages', keywords: 'content pages about policy cms' },
  { to: '/admin/menus', label: 'Menus', keywords: 'content navigation header footer menu links' },
  { to: '/admin/media', label: 'Media library', keywords: 'content images uploads media files' },
  { to: '/admin', label: 'Home', keywords: 'dashboard overview stats' },
  { to: '/admin/orders', label: 'Orders', keywords: 'orders fulfil shipping' },
  { to: '/admin/orders?status=to_fulfil', label: 'Orders to fulfil', keywords: 'fulfil unfulfilled ship pack' },
  { to: '/admin/abandoned-checkouts', label: 'Abandoned checkouts', keywords: 'abandoned checkouts carts unpaid' },
  { to: '/admin/damage-claims', label: 'Damage claims', keywords: 'claims damage returns' },
  { to: '/admin/products', label: 'Products', keywords: 'products catalog inventory stock' },
  { to: '/admin/products?low_stock=1', label: 'Low stock products', keywords: 'low stock inventory out' },
  { to: '/admin/inventory', label: 'Inventory', keywords: 'inventory stock quantity variants' },
  { to: '/admin/categories', label: 'Collections', keywords: 'categories collections' },
  { to: '/admin/reviews', label: 'Reviews', keywords: 'reviews ratings moderation approve' },
  { to: '/admin/users', label: 'Customers', keywords: 'customers users accounts' },
  { to: '/admin/corporate', label: 'Corporate inquiries', keywords: 'corporate gifting inquiries b2b' },
  { to: '/admin/reports', label: 'Profit & stock value', keywords: 'reports analytics monthly sales profit margin inventory stock value cost' },
  { to: '/admin/coupons', label: 'Discounts', keywords: 'discounts coupons codes automatic buy get free shipping' },
  { to: '/admin/newsletter', label: 'Newsletter', keywords: 'marketing newsletter subscribers email list' },
  { to: '/admin/banners', label: 'Banners', keywords: 'content banners hero homepage' },
  { to: '/admin/home-sections', label: 'Homepage sections', keywords: 'content homepage sections rows featured products' },
  { to: '/admin/stories', label: 'Stories', keywords: 'content stories videos' },
  { to: '/admin/testimonials', label: 'Testimonials', keywords: 'content testimonials' },
  { to: '/admin/blog', label: 'Blog posts', keywords: 'content blog posts articles' },
  { to: '/admin/settings', label: 'Settings', keywords: 'settings store payments shipping seo branding' },
];

export function isNavActive(pathname: string, item: { to: string; match?: string[] }): boolean {
  if (item.to === '/admin') return pathname === '/admin' || pathname === '/admin/';
  const targets = item.match ?? [item.to];
  return targets.some((t) => pathname === t || pathname.startsWith(`${t}/`));
}

export function navForUser(isAdmin: boolean): AdminNavItem[] {
  if (isAdmin) return ADMIN_NAV;
  return ADMIN_NAV.filter((item) => item.staff).map((item) => ({
    ...item,
    children: item.children?.filter((c) => c.staff),
  }));
}

export function staffCanOpen(pathname: string): boolean {
  return navForUser(false).some(
    (item) =>
      pathname === item.to ||
      pathname.startsWith(`${item.to}/`) ||
      (item.children ?? []).some((c) => pathname === c.to || pathname.startsWith(`${c.to}/`)),
  );
}

export function shortcutsForUser(isAdmin: boolean) {
  return isAdmin ? ADMIN_PAGE_SHORTCUTS : ADMIN_PAGE_SHORTCUTS.filter((s) => staffCanOpen(s.to.split('?')[0]));
}
