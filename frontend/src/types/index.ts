export interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  is_admin: boolean;
  is_staff?: boolean;
  has_password?: boolean;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
  image_url: string | null;
  is_active: boolean;
  sort_order: number;
  hsn_code?: string | null;
  gst_rate?: number | null;
  children?: Category[];
}

export interface FAQItem {
  question: string;
  answer: string;
}

export interface Product {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  original_price: number | null;
  cost_price?: number | null;
  stock_qty: number;
  category_id: number;
  additional_category_ids?: number[];
  images: string[];
  tags: string[];
  badge: string | null;
  is_active: boolean;
  created_at: string;
  variants: ProductVariants | null;
  faqs?: FAQItem[] | null;
  care_tips?: string[];
  styling_tips?: string[];
  shipping_info?: string | null;
  more_info?: string | null;
}

export interface HomeSection {
  id: number;
  title: string;
  subtitle: string | null;
  products: Product[];
}

export interface HomeSectionProductBrief {
  id: number;
  name: string;
  slug: string;
  price: number;
  image: string | null;
  is_active: boolean;
}

export interface AdminHomeSection {
  id: number;
  title: string;
  subtitle: string | null;
  sort_order: number;
  is_active: boolean;
  products: HomeSectionProductBrief[];
}

// New flexible variant system types
export interface VariantOption {
  id: string;
  name: string;
  price: number;
  cost?: number | null;
  /** Legacy per-option stock — no longer used for availability (stock_map is the
   *  source of truth per combination). Retained in the API as the migration source. */
  stock?: number;
  images?: string[];
  color_hex?: string;
  /** Color family slug for filtering (e.g., 'emerald', 'rani-pink') */
  color_family?: string;
}

export interface VariantGroup {
  id: string;
  label: string;
  required?: boolean;
  /** When true, the storefront renders every defined option regardless of stock
   *  (e.g. always show Small/Medium/Large); colour groups without this keep hiding
   *  out-of-stock options. */
  always_show_options?: boolean;
  options: VariantOption[];
}

export interface ProductVariants {
  variant_groups: VariantGroup[];
  default_image?: string;
  /** Per-combination stock, keyed by combo_key (option IDs joined by "__"). Dense: every combo has a row, 0 = out of stock. */
  stock_map?: Record<string, number>;
  /** Per-combination images, keyed by combo_key (admin combinations table). */
  image_map?: Record<string, string[]>;
}

// Old variant types - kept for backward compatibility during migration
export interface ProductVariantColor {
  name: string;
  hex: string;
  slug: string;
  image_url?: string;
}

export interface ProductVariantPotType {
  name: string;
  slug: string;
  price_modifier: number;
  image_url?: string;
}

export interface ProductVariantSize {
  name: string;
  slug: string;
  price_modifier: number;
  description?: string;
}

// Old format - deprecated but kept for backward compatibility
export interface ProductVariantsOld {
  colors: ProductVariantColor[];
  pot_types: ProductVariantPotType[];
  sizes?: ProductVariantSize[];
  image_map: Record<string, string[]>;
  default_image: string;
  stock: Record<string, number>;
}

export interface ProductListResponse {
  items: Product[];
  total: number;
  page: number;
  pages: number;
  limit: number;
}

export interface ReviewSummary {
  average_rating: number;
  review_count: number;
  rating_counts: Record<number, number>;
}

export interface ProductReview {
  id: number;
  product_id: number;
  user_id: number | null;
  author_name: string;
  rating: number;
  title: string | null;
  body: string | null;
  is_verified_purchase: boolean;
  helpful_count: number;
  created_at: string;
  updated_at: string;
}

export interface ReviewListResponse {
  items: ProductReview[];
  summary: ReviewSummary;
  total: number;
  page: number;
  pages: number;
  limit: number;
}

// Variant snapshot entry for order history display
export interface VariantSnapshotEntry {
  label: string;
  name: string;
  price: number;
}

// Selected options can be:
// - Old format: { "color": "terracotta", "pot_type": "ceramic" }
// - New format: ["opt_1", "opt_2"]
// - Or with snapshot: { "option_ids": ["opt_1"], "snapshot": [{label, name, price}] }
export type SelectedOptions = 
  | Record<string, string>  // Old format
  | string[]                // New format (list of option IDs)
  | {                       // New format with snapshot (from orders)
      option_ids: string[];
      snapshot: VariantSnapshotEntry[];
    }
  | null;

export interface CartItemProduct {
  id: number;
  name: string;
  slug: string;
  price: number;
  original_price: number | null;
  images: string[];
  variants: ProductVariants | ProductVariantsOld | null;
}

export interface CartItem {
  id: number;
  product_id: number;
  quantity: number;
  selected_options: SelectedOptions;
  product: CartItemProduct;
  line_total: number;
  resolved_image_url: string;
  unit_price: number;
  available_stock: number;
  stock_warning: boolean;
}

export interface Cart {
  id: number;
  user_id: number | null;
  session_id: string | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
}

export interface Address {
  id: number;
  user_id: number;
  full_name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
  alt_phone?: string | null;
  address_type?: 'home' | 'work' | 'other' | null;
  is_default: boolean;
}

export interface CheckoutDetails {
  is_gift?: boolean;
  gift_message?: string;
  hide_prices?: boolean;
  delivery_instructions?: string;
  gstin?: string;
  business_name?: string;
  whatsapp_updates?: boolean;
}

export interface OrderItem {
  id: number;
  product_id: number | null;
  product_slug?: string | null;
  product_name: string | null;
  quantity: number;
  unit_price: number;
  selected_options: SelectedOptions;
  resolved_image_url: string | null;
  unit_cost?: number | null;
}

export interface OrderUser {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
}

export interface Order {
  id: number;
  cost_total?: number | null;
  items_missing_cost?: number;
  user_id: number;
  status: string;
  total_amount: number;
  subtotal?: number | null;
  discount_amount?: number;
  coupon_code?: string | null;
  payment_id: string | null;
  payment_method: string;
  payment_status: string;
  address_id: number;
  created_at: string;
  partial_refund_amount?: number;
  courier?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  discount_lines?: { coupon_id: number; label: string; code: string | null; amount: number; free_shipping: boolean; automatic: boolean }[] | null;
  reminder_sent_at?: string | null;
  archived_at?: string | null;
  shipping_amount?: number;
  payment_discount_amount?: number;
  advance_amount?: number;
  advance_paid_amount?: number;
  checkout_details?: CheckoutDetails | null;
  user: OrderUser | null;
  address: Address | null;
  items: OrderItem[];
}

export interface OrderEvent {
  id: number;
  kind: string;
  message: string;
  actor: string | null;
  created_at: string | null;
}

export interface OrderRefund {
  id: number;
  razorpay_refund_id: string;
  amount: number;
  created_at: string | null;
}

export interface AdminOrder extends Order {
  events: OrderEvent[];
  refunds: OrderRefund[];
}

export interface OrderListResponse {
  items: Order[];
  total: number;
  page: number;
  pages: number;
}

export type DamageClaimStatus =
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'replacement_shipped'
  | 'refund_issued'
  | 'closed';

export interface DamageClaim {
  id: number;
  ticket_id: string;
  user_id: number;
  order_id: number;
  order_item_id: number | null;
  issue_type: string;
  description: string;
  photo_urls: string[];
  status: DamageClaimStatus;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
  user: OrderUser | null;
  order: Order | null;
}

export interface DamageClaimListResponse {
  items: DamageClaim[];
  total: number;
  page: number;
  pages: number;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface CheckoutResponse {
  order_id: number;
  razorpay_order_data?: {
    key_id: string;
    order_id: string | null;
    amount: number;
    currency: string;
    name: string;
    description: string;
    prefill: Record<string, string>;
    notes: Record<string, string>;
  };
}

export type BannerPlacement =
  | 'hero'
  | 'announcement'
  | 'page'
  | 'themed'
  | 'strip'
  | 'menu_banner'
  | 'mobile_promo'
  | 'corporate_gifting'
  | 'customer_photos'
  | 'reels'
  | 'home_collection'
  | 'editorial'
  | 'product_detail'
  | 'product_spec';

export interface Banner {
  id: number;
  title: string;
  subtitle?: string;
  cta_text?: string;
  cta_link?: string;
  image_url?: string;
  image_url_mobile?: string | null;
  badge_text?: string;
  bg_color: string;
  text_color: string;
  position: number;
  placement: BannerPlacement;
  target_path?: string | null;
  products_tag?: string | null;
  is_active: boolean;
  valid_from?: string;
  valid_until?: string;
  created_at?: string;
  updated_at?: string;
}

export interface BlogPost {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  cover_image_url: string | null;
  category: string;
  author_name: string;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
}

export interface BlogListResponse {
  items: BlogPost[];
  total: number;
  page: number;
  pages: number;
  limit: number;
}

export interface StoryProductInfo {
  id: number;
  name: string;
  price: number;
  original_price?: number | null;
  thumbnail?: string | null;
}

export interface Story {
  id: number;
  video: string;
  thumbnail?: string | null;
  caption?: string | null;
  linked_product_id?: number | null;
  display_order: number;
  is_active: boolean;
  is_placeholder?: boolean;
  linked_product?: StoryProductInfo | null;
}

export interface Testimonial {
  id: number;
  name: string;
  rating: number;
  quote: string;
  item_purchased?: string | null;
  location?: string | null;
  avatar_url?: string | null;
  is_verified: boolean;
  is_featured: boolean;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  support_email: string;
  support_phone: string;
  warehouse_address: string;
  cod_enabled: boolean;
  free_shipping_threshold: number;
  flat_shipping_rate: number;
  notify_new_order: boolean;
  notify_low_stock: boolean;
  abandoned_cart_reminders_enabled: boolean;
  abandoned_cart_delay_hours: number;
  gstin: string;
  business_legal_name: string;
  business_address: string;
  business_state: string;
  prices_include_gst: boolean;
  default_gst_rate: number;
  ga4_measurement_id: string;
  gtm_container_id: string;
  meta_pixel_id: string;
  search_console_verification: string;
  meta_title: string;
  meta_description: string;
  primary_color: string;
  accent_color: string;
  updated_at: string;
}
