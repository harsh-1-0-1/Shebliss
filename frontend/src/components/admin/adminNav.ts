import type { LucideIcon } from 'lucide-react';
import { Home, Inbox, Tag, Users, Percent, LayoutTemplate, Megaphone, Settings } from 'lucide-react';
import type { AdminCounts } from '@/hooks/useAdmin';

export interface AdminNavChild {
  to: string;
  label: string;
  badge?: keyof AdminCounts;
}

export interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: keyof AdminCounts;
  match?: string[];
  children?: AdminNavChild[];
}

export const ADMIN_NAV: AdminNavItem[] = [
  { to: '/admin', label: 'Home', icon: Home },
  {
    to: '/admin/orders',
    label: 'Orders',
    icon: Inbox,
    badge: 'orders_to_fulfil',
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
    match: ['/admin/products', '/admin/inventory', '/admin/categories', '/admin/reviews'],
    children: [
      { to: '/admin/inventory', label: 'Inventory' },
      { to: '/admin/categories', label: 'Collections' },
      { to: '/admin/reviews', label: 'Reviews', badge: 'pending_reviews' },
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
  { to: '/admin/coupons', label: 'Discounts', icon: Percent },
  {
    to: '/admin/banners',
    label: 'Content',
    icon: LayoutTemplate,
    match: ['/admin/banners', '/admin/stories', '/admin/testimonials', '/admin/blog'],
    children: [
      { to: '/admin/banners', label: 'Banners' },
      { to: '/admin/stories', label: 'Stories' },
      { to: '/admin/testimonials', label: 'Testimonials' },
      { to: '/admin/blog', label: 'Blog posts' },
    ],
  },
];

export const ADMIN_SETTINGS_NAV: AdminNavItem = { to: '/admin/settings', label: 'Settings', icon: Settings };

export const ADMIN_PAGE_SHORTCUTS: { to: string; label: string; keywords: string }[] = [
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
  { to: '/admin/coupons', label: 'Discounts', keywords: 'discounts coupons codes automatic buy get free shipping' },
  { to: '/admin/newsletter', label: 'Newsletter', keywords: 'marketing newsletter subscribers email list' },
  { to: '/admin/banners', label: 'Banners', keywords: 'content banners hero homepage' },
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
