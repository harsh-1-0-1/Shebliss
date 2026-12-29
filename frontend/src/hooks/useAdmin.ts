import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type { AdminOrder, OrderListResponse, ProductListResponse } from '@/types';

interface AdminStats {
  total_products: number;
  total_orders: number;
  total_users: number;
  revenue_today: number;
  revenue_month: number;
  orders_by_status: Record<string, number>;
  open_damage_claims: number;
}

export function useAdminStats() {
  return useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: async () => {
      const { data } = await api.get<AdminStats>('/admin/stats');
      return data;
    },  });
}

export type DashboardRange = 'today' | '7d' | '30d' | '90d' | 'custom';

export interface DashboardParams {
  range: DashboardRange;
  date_from?: string;
  date_to?: string;
}

export interface DashboardMetric {
  value: number;
  previous: number;
  change_pct: number | null;
}

export interface AdminDashboard {
  range: DashboardRange;
  date_from: string;
  date_to: string;
  previous_from: string;
  previous_to: string;
  metrics: Record<'revenue' | 'orders' | 'average_order_value' | 'items_sold' | 'new_customers', DashboardMetric>;
  series: { date: string; revenue: number; orders: number }[];
  top_products: { id: number | null; name: string; image: string | null; quantity: number; revenue: number }[];
}

export function useAdminDashboard(params: DashboardParams) {
  const ready = params.range !== 'custom' || (!!params.date_from && !!params.date_to && params.date_from <= params.date_to);
  return useQuery({
    queryKey: ['admin', 'dashboard', params],
    queryFn: async () => {
      const query = params.range === 'custom' ? params : { range: params.range };
      const { data } = await api.get<AdminDashboard>('/admin/dashboard', { params: query });
      return data;
    },
    enabled: ready,
    placeholderData: (prev) => prev,
  });
}

export interface AdminOrderFilters {
  status?: string;
  search?: string;
  payment_status?: string;
  payment_method?: string;
  date_from?: string;
  date_to?: string;
  archived?: boolean;
}

function cleanParams(filters: object): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ) as Record<string, string | number>;
}

export function useAdminOrders(filters: AdminOrderFilters = {}, page = 1) {
  return useQuery({
    queryKey: ['admin', 'orders', filters, page],
    queryFn: async () => {
      const { data } = await api.get<OrderListResponse>('/admin/orders', { params: { ...cleanParams(filters), page } });
      return data;
    },
  });
}

export async function downloadCsv(path: string, filters: object, fallbackName: string) {
  const { data, headers } = await api.get<Blob>(path, {
    params: cleanParams(filters),
    responseType: 'blob',
  });
  const match = /filename="([^"]+)"/.exec(String(headers['content-disposition'] ?? ''));
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = match?.[1] ?? fallbackName;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadOrdersCsv(filters: AdminOrderFilters) {
  return downloadCsv('/admin/orders/export', filters, 'orders.csv');
}

export function useAbandonedCheckouts(page = 1) {
  return useQuery({
    queryKey: ['admin', 'abandoned-checkouts', page],
    queryFn: async () => {
      const { data } = await api.get<OrderListResponse>('/admin/abandoned-checkouts', { params: { page } });
      return data;
    },
  });
}

function useOrderAction<V>(request: (vars: V) => Promise<AdminOrder>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (order) => {
      qc.setQueryData(['admin', 'order', order.id], order);
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'counts'] });
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });
}

export function useUpdateOrderStatus() {
  return useOrderAction(async ({ id, status }: { id: number; status: string }) => {
    const { data } = await api.put<AdminOrder>(`/admin/orders/${id}/status`, { status });
    return data;
  });
}

export function useFulfilOrder() {
  return useOrderAction(async ({ id, ...body }: { id: number; courier: string; tracking_number: string; tracking_url?: string }) => {
    const { data } = await api.post<AdminOrder>(`/admin/orders/${id}/fulfil`, body);
    return data;
  });
}

export function useMarkOrderPaid() {
  return useOrderAction(async (id: number) => {
    const { data } = await api.post<AdminOrder>(`/admin/orders/${id}/mark-paid`);
    return data;
  });
}

export function useRefundOrder() {
  return useOrderAction(async ({ id, ...body }: { id: number; amount: number; reason?: string }) => {
    const { data } = await api.post<AdminOrder>(`/admin/orders/${id}/refund`, body);
    return data;
  });
}

export function useSetOrderArchived() {
  return useOrderAction(async ({ id, archived }: { id: number; archived: boolean }) => {
    const { data } = await api.post<AdminOrder>(`/admin/orders/${id}/${archived ? 'archive' : 'unarchive'}`);
    return data;
  });
}

export function useAddOrderNote() {
  return useOrderAction(async ({ id, note }: { id: number; note: string }) => {
    const { data } = await api.post<AdminOrder>(`/admin/orders/${id}/notes`, { note });
    return data;
  });
}

export interface AdminUser {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  is_admin: boolean;
  is_staff: boolean;
  created_at: string | null;
  tags: string[];
  orders_count: number;
  total_spent: number;
}

export interface AdminUserListResponse {
  items: AdminUser[];
  total: number;
  page: number;
  pages: number;
}

export function useAdminUsers(page = 1, search = '', tag = '') {
  return useQuery({
    queryKey: ['admin', 'users', page, search, tag],
    queryFn: async () => {
      const params = cleanParams({ page, search: search.trim(), tag });
      const { data } = await api.get<AdminUserListResponse>('/admin/users', { params });
      return data;
    },
  });
}

export interface CustomerOrderSummary {
  id: number;
  status: string;
  payment_status: string;
  payment_method: string;
  total_amount: number;
  item_count: number;
  created_at: string;
}

export interface CustomerAddress {
  id: number;
  full_name: string;
  phone: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  is_default: boolean;
}

export interface CustomerDetail {
  id: number;
  full_name: string;
  email: string;
  phone: string | null;
  is_active: boolean;
  is_admin: boolean;
  is_staff: boolean;
  created_at: string | null;
  admin_note: string | null;
  tags: string[];
  orders_count: number;
  total_spent: number;
  last_order_at: string | null;
  addresses: CustomerAddress[];
  orders: CustomerOrderSummary[];
}

export function useCustomer(id: number) {
  return useQuery({
    queryKey: ['admin', 'customer', id],
    queryFn: async () => {
      const { data } = await api.get<CustomerDetail>(`/admin/customers/${id}`);
      return data;
    },
    enabled: Number.isFinite(id) && id > 0,
  });
}

export function useUpdateCustomer(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { admin_note?: string; tags?: string[] }) => {
      const { data } = await api.patch<CustomerDetail>(`/admin/customers/${id}`, body);
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(['admin', 'customer', id], data);
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      qc.invalidateQueries({ queryKey: ['admin', 'customer-tags'] });
    },
  });
}

export function useCustomerTags() {
  return useQuery({
    queryKey: ['admin', 'customer-tags'],
    queryFn: async () => {
      const { data } = await api.get<{ tags: string[] }>('/admin/customers/tags');
      return data.tags;
    },
  });
}

export type ProductBulkActionName = 'hide' | 'restore' | 'delete' | 'set_category' | 'add_category' | 'remove_category' | 'adjust_stock';

export interface ProductBulkResult {
  updated: number[];
  skipped: number[];
  not_found: number[];
}

function removeProductsFromAdminLists(qc: ReturnType<typeof useQueryClient>, ids: number[]) {
  if (!ids.length) return;
  const gone = new Set(ids);
  qc.setQueriesData<ProductListResponse>({ queryKey: ['products', 'admin'] }, (old) => {
    if (!old?.items) return old;
    const items = old.items.filter((p) => !gone.has(p.id));
    return { ...old, items, total: Math.max(0, old.total - (old.items.length - items.length)) };
  });
}

export function useBulkProducts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { ids: number[]; action: ProductBulkActionName; category_id?: number; from_category_id?: number; stock_delta?: number }) => {
      const result: ProductBulkResult = { updated: [], skipped: [], not_found: [] };
      for (let i = 0; i < body.ids.length; i += 500) {
        const { data } = await api.post<ProductBulkResult>('/admin/products/bulk', { ...body, ids: body.ids.slice(i, i + 500) });
        result.updated.push(...data.updated);
        result.skipped.push(...data.skipped);
        result.not_found.push(...data.not_found);
      }
      return result;
    },
    onSuccess: (result, body) => {
      if (body.action === 'delete') removeProductsFromAdminLists(qc, result.updated);
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['admin', 'inventory'] });
      qc.invalidateQueries({ queryKey: ['admin', 'counts'] });
    },
  });
}

export interface InventoryVariant {
  key: string;
  label: string;
  stock: number;
}

export interface InventoryItem {
  id: number;
  name: string;
  slug: string;
  category: string | null;
  image: string | null;
  is_active: boolean;
  stock_qty: number;
  variants: InventoryVariant[];
}

export interface InventoryListResponse {
  items: InventoryItem[];
  total: number;
  page: number;
  pages: number;
  low_stock_threshold: number;
}

export function useInventory(params: { search?: string; low_stock?: boolean; page?: number }) {
  return useQuery({
    queryKey: ['admin', 'inventory', params],
    queryFn: async () => {
      const { data } = await api.get<InventoryListResponse>('/admin/inventory', {
        params: cleanParams({ ...params, low_stock: params.low_stock || undefined }),
      });
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export interface InventoryValue {
  units: number;
  products_in_stock: number;
  hidden_units: number;
  cost_value: number;
  retail_value: number;
  potential_profit: number;
  missing_cost_products: number;
  missing_cost_units: number;
  missing_cost_retail_value: number;
  missing_cost_items: { id: number; name: string; units: number }[];
  product_count: number;
  hidden_products: number;
  catalog_price_total: number;
  catalog_cost_total: number;
  catalog_costed_price_total: number;
  catalog_missing_cost: number;
}

export function useInventoryValue() {
  return useQuery({
    queryKey: ['products', 'admin', 'value'],
    queryFn: async () => {
      const { data } = await api.get<InventoryValue>('/admin/reports/inventory-value');
      return data;
    },
  });
}

export interface MonthlyProfitRow {
  month: string;
  orders: number;
  items: number;
  order_total: number;
  shipping: number;
  refunds: number;
  net_sales: number;
  cost_of_goods: number;
  profit: number;
  margin_pct: number | null;
  costed_sales: number;
  items_missing_cost: number;
  refunded_orders: number;
}

export interface MonthlyProfit {
  months: MonthlyProfitRow[];
  totals: MonthlyProfitRow;
}

export function useMonthlyProfit(months: number) {
  return useQuery({
    queryKey: ['admin', 'reports', 'monthly-profit', months],
    queryFn: async () => {
      const { data } = await api.get<MonthlyProfit>('/admin/reports/monthly-profit', { params: { months } });
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useUpdateStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, quantity, variant_key }: { id: number; quantity: number; variant_key?: string }) => {
      const { data } = await api.patch<{ id: number; stock_qty: number; variants: InventoryVariant[] }>(
        `/admin/inventory/${id}`,
        { quantity, variant_key },
      );
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'inventory'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['admin', 'counts'] });
    },
  });
}

export type ReviewStatusName = 'pending' | 'published' | 'rejected';

export interface AdminReview {
  id: number;
  product_id: number;
  product_name: string;
  product_slug: string;
  user_id: number | null;
  author_name: string;
  author_email: string | null;
  rating: number;
  title: string | null;
  body: string | null;
  status: ReviewStatusName;
  is_verified_purchase: boolean;
  reported_count: number;
  created_at: string;
}

export interface AdminReviewListResponse {
  items: AdminReview[];
  total: number;
  page: number;
  pages: number;
  counts: Record<ReviewStatusName, number>;
}

export function useAdminReviews(params: { status?: ReviewStatusName; search?: string; page?: number }) {
  return useQuery({
    queryKey: ['admin', 'reviews', params],
    queryFn: async () => {
      const { data } = await api.get<AdminReviewListResponse>('/admin/reviews', { params: cleanParams(params) });
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useBulkReviews() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { ids: number[]; action: 'approve' | 'reject' | 'pending' | 'delete' }) => {
      const { data } = await api.post<{ updated: number }>('/admin/reviews/bulk', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      qc.invalidateQueries({ queryKey: ['admin', 'counts'] });
    },
  });
}

export function useUpdateAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: number; body: { is_active?: boolean; is_admin?: boolean; is_staff?: boolean } }) => {
      const { data } = await api.patch(`/admin/users/${id}`, body);
      return data;
    },
    onSuccess: (_data, { id }) => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      qc.invalidateQueries({ queryKey: ['admin', 'customer', id] });
    },
  });
}

export interface CorporateInquiry {
  id: number;
  full_name: string;
  phone: string;
  email: string;
  company_name: string;
  customisation?: string | null;
  qty_requested?: number | null;
  status: 'new' | 'review' | 'quoted' | 'approved' | 'cancelled';
  created_at: string;
}

export function useCorporateInquiries(status?: string, page = 1) {
  return useQuery({
    queryKey: ['admin', 'corporate-inquiries', status, page],
    queryFn: async () => {
      const params: Record<string, string | number> = { page };
      if (status) params.status = status;
      const { data } = await api.get('/corporate-inquiries/admin', { params });
      return data;
    },
  });
}

export function useUpdateInquiryStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) => {
      const { data } = await api.patch(`/corporate-inquiries/admin/${id}/status`, { status });
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'corporate-inquiries'] }),
  });
}

export function useCreateProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formData: FormData) => {
      const { data } = await api.post('/products', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products'] }),
  });
}

export type AdminProductStatus = 'all' | 'active' | 'inactive';

export interface AdminProductFilters {
  search?: string;
  category_slug?: string;
  status?: AdminProductStatus;
  max_stock?: number;
  page?: number;
  limit?: number;
}

export function useAdminProducts(filters: AdminProductFilters) {
  return useQuery({
    queryKey: ['products', 'admin', filters],
    queryFn: async () => {
      const params = Object.fromEntries(
        Object.entries(filters).filter(([, v]) => v !== undefined && v !== ''),
      );
      const { data } = await api.get<ProductListResponse>('/products/admin', { params });
      return data;
    },
  });
}

export async function fetchMatchingProductIds(filters: Omit<AdminProductFilters, 'page' | 'limit'>) {
  const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== ''));
  const { data } = await api.get<{ ids: number[]; total: number }>('/admin/products/ids', { params });
  return data;
}

export function useSetProductActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, is_active }: { id: number; is_active: boolean }) => {
      const { data } = await api.patch(`/products/${id}/active`, { is_active });
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products'] }),
  });
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/products/${id}`);
    },
    onSuccess: (_data, id) => {
      removeProductsFromAdminLists(qc, [id]);
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['admin', 'inventory'] });
      qc.invalidateQueries({ queryKey: ['admin', 'counts'] });
    },
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/categories/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['categories'] });
      qc.invalidateQueries({ queryKey: ['categories-admin'] });
    },
  });
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      name: string;
      parent_id?: number | null;
      image_url?: string | null;
    }) => {
      const { data } = await api.post('/categories', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['categories'] });
      qc.invalidateQueries({ queryKey: ['categories-admin'] });
    },
  });
}

export function useUpdateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      body,
    }: {
      id: number;
      body: {
        name?: string;
        parent_id?: number | null;
        image_url?: string | null;
        is_active?: boolean;
        sort_order?: number;
      };
    }) => {
      const { data } = await api.put(`/categories/${id}`, body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['categories'] });
      qc.invalidateQueries({ queryKey: ['categories-admin'] });
    },
  });
}

export function useCreateBlogPost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (formData: FormData) => {
      const { data } = await api.post('/blog', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['blog'] }),
  });
}

export function useUpdateBlogPost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      slug,
      body,
      coverImage,
    }: {
      slug: string;
      body: {
        title?: string;
        excerpt?: string;
        content?: string;
        category?: string;
        author_name?: string;
        is_published?: boolean;
      };
      coverImage?: File | null;
    }) => {
      const fd = new FormData();
      if (body.title !== undefined) fd.append('title', body.title);
      if (body.excerpt !== undefined) fd.append('excerpt', body.excerpt);
      if (body.content !== undefined) fd.append('content', body.content);
      if (body.category !== undefined) fd.append('category', body.category);
      if (body.author_name !== undefined) fd.append('author_name', body.author_name);
      if (body.is_published !== undefined) fd.append('is_published', String(body.is_published));
      if (coverImage) fd.append('cover_image', coverImage);

      const { data } = await api.put(`/blog/${slug}`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['blog'] });
    },
  });
}

export function useDeleteBlogPost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (slug: string) => {
      await api.delete(`/blog/${slug}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['blog'] }),
  });
}

export type DiscountMethod = 'code' | 'automatic';
export type DiscountKind = 'amount' | 'free_shipping' | 'bxgy';
export type DiscountScope = 'order' | 'categories' | 'products';
export type DiscountStatus = 'active' | 'scheduled' | 'expired' | 'disabled' | 'used_up';

export interface DiscountInput {
  code: string | null;
  title: string | null;
  method: DiscountMethod;
  kind: DiscountKind;
  discount_type: 'percent' | 'fixed';
  value: number;
  scope: DiscountScope;
  scope_ids: number[] | null;
  min_order_amount: number;
  max_discount_amount: number | null;
  usage_limit: number | null;
  once_per_customer: boolean;
  combinable: boolean;
  buy_quantity: number | null;
  get_quantity: number | null;
  is_active: boolean;
  valid_from: string | null;
  valid_until: string | null;
}

export interface Coupon extends DiscountInput {
  id: number;
  times_used: number;
  status: DiscountStatus;
  created_at: string;
}

export function useCoupons() {
  return useQuery({
    queryKey: ['admin', 'coupons'],
    queryFn: async () => {
      const { data } = await api.get<Coupon[]>('/admin/coupons');
      return data;
    },
  });
}

export function useCreateCoupon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: DiscountInput) => {
      const { data } = await api.post<Coupon>('/admin/coupons', body);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'coupons'] }),
  });
}

export function useUpdateCoupon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: number; body: Partial<DiscountInput> }) => {
      const { data } = await api.put<Coupon>(`/admin/coupons/${id}`, body);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'coupons'] }),
  });
}

export function useDeleteCoupon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/admin/coupons/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'coupons'] }),
  });
}

export function useToggleCoupon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const { data } = await api.patch(`/admin/coupons/${id}/toggle`);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'coupons'] }),
  });
}

export function useSendAbandonedReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderId: number) => {
      const { data } = await api.post(`/admin/abandoned-checkouts/${orderId}/remind`);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'abandoned-checkouts'] }),
  });
}

export interface NewsletterSubscriber {
  id: number;
  email: string;
  source: string | null;
  subscribed_at: string | null;
  unsubscribed_at: string | null;
}

export type NewsletterStatus = 'all' | 'subscribed' | 'unsubscribed';

export function useNewsletterSubscribers(params: { search?: string; status: NewsletterStatus; page: number }) {
  return useQuery({
    queryKey: ['admin', 'newsletter', params],
    queryFn: async () => {
      const { data } = await api.get<{
        items: NewsletterSubscriber[];
        total: number;
        page: number;
        pages: number;
        active_total: number;
      }>('/admin/newsletter', { params: cleanParams(params) });
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export interface AdminCounts {
  orders_to_fulfil: number;
  cod_to_collect: number;
  open_damage_claims: number;
  new_inquiries: number;
  pending_reviews: number;
  low_stock_threshold: number;
  low_stock_products: number;
}

export function useAdminCounts() {
  return useQuery({
    queryKey: ['admin', 'counts'],
    queryFn: async () => {
      const { data } = await api.get<AdminCounts>('/admin/counts');
      return data;
    },
    refetchInterval: 60_000,
  });
}

export interface AdminSearchResults {
  orders: { id: number; customer: string | null; total_amount: number; status: string; payment_status: string; created_at: string | null }[];
  products: { id: number; name: string; slug: string; price: number; stock_qty: number; is_active: boolean; image: string | null }[];
  customers: { id: number; full_name: string; email: string; phone: string | null }[];
}

export function useAdminSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['admin', 'search', term],
    queryFn: async () => {
      const { data } = await api.get<AdminSearchResults>('/admin/search', { params: { q: term } });
      return data;
    },
    enabled: term.length >= 2,
    staleTime: 30_000,
  });
}

export interface AdminNotification {
  id: number;
  kind: 'order' | 'low_stock' | 'damage_claim' | 'inquiry' | 'review' | string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string | null;
}

export function useAdminNotifications() {
  return useQuery({
    queryKey: ['admin', 'notifications'],
    queryFn: async () => {
      const { data } = await api.get<{ items: AdminNotification[]; unread: number }>('/admin/notifications');
      return data;
    },
    refetchInterval: 60_000,
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids?: number[]) => {
      await api.post('/admin/notifications/read', { ids: ids ?? null });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'notifications'] }),
  });
}

export function useAdminOrder(id: number | null) {
  return useQuery({
    queryKey: ['admin', 'order', id],
    queryFn: async () => {
      const { data } = await api.get<AdminOrder>(`/admin/orders/${id}`);
      return data;
    },
    enabled: id !== null,
  });
}

export interface InvoiceTaxLine {
  order_item_id: number;
  description: string;
  hsn: string | null;
  quantity: number;
  rate: number;
  taxable_value: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
}

export interface InvoiceTax {
  gstin: string | null;
  legal_name: string;
  address: string;
  state: string | null;
  prices_include_gst: boolean;
  supply_type: 'intra_state' | 'inter_state';
  lines: InvoiceTaxLine[];
  taxable_value: number;
  cgst: number;
  sgst: number;
  igst: number;
  total_tax: number;
  tax_collected_in_total: boolean;
}

export function useInvoiceTax(orderId: number | null, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'invoice-tax', orderId],
    queryFn: async () => {
      const { data } = await api.get<InvoiceTax>(`/admin/orders/${orderId}/invoice-tax`);
      return data;
    },
    enabled: enabled && !!orderId,
  });
}
