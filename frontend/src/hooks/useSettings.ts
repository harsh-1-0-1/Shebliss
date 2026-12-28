import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';

export interface StoreSettings {
  id: number;
  store_name: string;
  support_email: string;
  support_phone: string;
  warehouse_address: string;
  cod_enabled: boolean;
  cod_advance_enabled: boolean;
  cod_advance_type: 'percent' | 'fixed';
  cod_advance_value: number;
  cod_advance_threshold: number;
  cod_advance_above_amount: number;
  cod_advance_discount_percent: number;
  prepaid_discount_percent: number;
  free_shipping_threshold: number;
  flat_shipping_rate: number;
  notify_new_order: boolean;
  notify_low_stock: boolean;
  low_stock_threshold: number;
  low_stock_email_enabled: boolean;
  low_stock_whatsapp_enabled: boolean;
  low_stock_alert_email: string;
  low_stock_alert_whatsapp: string;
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
  return_policy_enabled: boolean;
  return_policy_text: string;
  blocked_states: string[];
  meta_title: string;
  meta_description: string;
  primary_color: string;
  accent_color: string;
  updated_at: string;
}

export type StoreSettingsUpdate = Partial<Omit<StoreSettings, 'id' | 'updated_at'>>;

export function useSettings() {
  return useQuery<StoreSettings>({
    queryKey: ['settings'],
    queryFn: async () => {
      const { data } = await api.get<StoreSettings>('/settings');
      return data;
    },
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: StoreSettingsUpdate) => {
      const { data } = await api.patch<StoreSettings>('/settings', body);
      return data;
    },
    onSuccess: (updated) => {
      qc.setQueryData(['settings'], updated);
      qc.invalidateQueries({ queryKey: ['settings', 'public', 'return-policy'] });
      qc.invalidateQueries({ queryKey: ['settings', 'public', 'payment-options'] });
      qc.invalidateQueries({ queryKey: ['settings', 'public', 'delivery-areas'] });
      qc.invalidateQueries({ queryKey: ['settings', 'low-stock-alerts'] });
    },
  });
}

export interface LowStockAlertStatus {
  threshold: number;
  enabled: boolean;
  email_ready: boolean;
  email_recipients: string[];
  email_note: string;
  whatsapp_ready: boolean;
  whatsapp_recipient: string;
  whatsapp_template: string;
  whatsapp_note: string;
}

export function useLowStockAlertStatus() {
  return useQuery<LowStockAlertStatus>({
    queryKey: ['settings', 'low-stock-alerts'],
    queryFn: async () => {
      const { data } = await api.get<LowStockAlertStatus>('/settings/low-stock-alerts/status');
      return data;
    },
  });
}

export function useSendTestLowStockAlert() {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<{ email: string; whatsapp: string }>('/settings/low-stock-alerts/test');
      return data;
    },
  });
}

export interface PublicReturnPolicy {
  enabled: boolean;
  text: string;
  support_email: string;
  support_phone: string;
}

export function usePublicReturnPolicy() {
  return useQuery<PublicReturnPolicy>({
    queryKey: ['settings', 'public', 'return-policy'],
    queryFn: async () => {
      const { data } = await api.get<PublicReturnPolicy>('/settings/public/return-policy');
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

export interface PublicPaymentOptions {
  cod_enabled: boolean;
  cod_advance_enabled: boolean;
  cod_advance_type: 'percent' | 'fixed';
  cod_advance_value: number;
  cod_advance_threshold: number;
  cod_advance_above_amount: number;
  cod_advance_discount_percent: number;
  prepaid_discount_percent: number;
}

export function usePublicPaymentOptions() {
  return useQuery<PublicPaymentOptions>({
    queryKey: ['settings', 'public', 'payment-options'],
    queryFn: async () => {
      const { data } = await api.get<PublicPaymentOptions>('/settings/public/payment-options');
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

export interface PublicDeliveryAreas {
  blocked_states: string[];
}

export function usePublicDeliveryAreas() {
  return useQuery<PublicDeliveryAreas>({
    queryKey: ['settings', 'public', 'delivery-areas'],
    queryFn: async () => {
      const { data } = await api.get<PublicDeliveryAreas>('/settings/public/delivery-areas');
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];
