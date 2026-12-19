import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';

export interface CmsPage {
  id: number;
  title: string;
  slug: string;
  body: string;
  is_published: boolean;
  seo_title: string | null;
  seo_description: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export type CmsPageInput = Pick<CmsPage, 'title' | 'body' | 'is_published' | 'seo_title' | 'seo_description'> & { slug: string | null };

export type MenuName = 'header' | 'footer';
export type MenuLinkType = 'category' | 'page' | 'product' | 'url';

export interface MenuItemNode {
  id?: number;
  label: string;
  link_type: MenuLinkType;
  target_id: number | null;
  url: string | null;
  children: MenuItemNode[];
}

export interface MenuLink {
  label: string;
  href: string;
  children: MenuLink[];
}

export interface MediaItem {
  key: string;
  url: string | null;
  filename: string | null;
  used_by: string[];
  uploaded_in_library: boolean;
  can_delete: boolean;
  created_at: string | null;
}

export function useAdminPages(search = '') {
  return useQuery({
    queryKey: ['admin', 'pages', search],
    queryFn: async () => {
      const { data } = await api.get<CmsPage[]>('/admin/content/pages', { params: search ? { search } : {} });
      return data;
    },
  });
}

export function useSavePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: number | null; body: CmsPageInput }) => {
      const { data } = id
        ? await api.patch<CmsPage>(`/admin/content/pages/${id}`, body)
        : await api.post<CmsPage>('/admin/content/pages', body);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'pages'] });
      qc.invalidateQueries({ queryKey: ['page'] });
      qc.invalidateQueries({ queryKey: ['policy-pages'] });
    },
  });
}

export function useDeletePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/admin/content/pages/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'pages'] }),
  });
}

export function useAdminMenu(menu: MenuName) {
  return useQuery({
    queryKey: ['admin', 'menu', menu],
    queryFn: async () => {
      const { data } = await api.get<MenuItemNode[]>(`/admin/content/menus/${menu}`);
      return data;
    },
  });
}

export function useSaveMenu(menu: MenuName) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (items: MenuItemNode[]) => {
      const strip = ({ label, link_type, target_id, url }: MenuItemNode) => ({
        label: label.trim(),
        link_type,
        target_id: link_type === 'url' ? null : target_id,
        url: link_type === 'url' ? url : null,
      });
      const payload = items.map((item) => ({ ...strip(item), children: item.children.map(strip) }));
      const { data } = await api.put<MenuItemNode[]>(`/admin/content/menus/${menu}`, { items: payload });
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(['admin', 'menu', menu], data);
      qc.invalidateQueries({ queryKey: ['menu', menu] });
    },
  });
}

export function useMenu(menu: MenuName) {
  return useQuery({
    queryKey: ['menu', menu],
    queryFn: async () => {
      const { data } = await api.get<MenuLink[]>(`/menus/${menu}`);
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

export function usePublicPage(slug: string | undefined) {
  return useQuery({
    queryKey: ['page', slug],
    queryFn: async () => {
      const { data } = await api.get<CmsPage>(`/pages/${slug}`);
      return data;
    },
    enabled: !!slug,
    retry: false,
  });
}

export function usePolicyPages() {
  return useQuery({
    queryKey: ['policy-pages'],
    queryFn: async () => {
      const { data } = await api.get<{ title: string; slug: string }[]>('/pages/policies');
      return data;
    },
    staleTime: 10 * 60 * 1000,
  });
}

export function useMediaLibrary(params: { search?: string; unused?: boolean; page: number }) {
  return useQuery({
    queryKey: ['admin', 'media', params],
    queryFn: async () => {
      const { data } = await api.get<{ items: MediaItem[]; total: number; page: number; pages: number }>(
        '/admin/content/media',
        { params: { ...params, search: params.search || undefined, unused: params.unused || undefined } },
      );
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useUploadMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('image', file);
      const { data } = await api.post<MediaItem>('/admin/content/media', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'media'] }),
  });
}

export function useDeleteMedia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (key: string) => {
      await api.delete('/admin/content/media', { params: { key } });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'media'] }),
  });
}

export interface PublicIntegrations {
  ga4_measurement_id: string;
  gtm_container_id: string;
  meta_pixel_id: string;
  search_console_verification: string;
}

export function usePublicIntegrations() {
  return useQuery({
    queryKey: ['public-integrations'],
    queryFn: async () => {
      const { data } = await api.get<PublicIntegrations>('/settings/public/integrations');
      return data;
    },
    staleTime: 30 * 60 * 1000,
    retry: false,
  });
}
