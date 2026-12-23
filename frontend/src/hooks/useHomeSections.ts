import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import type { AdminHomeSection, HomeSection } from '@/types';

export interface HomeSectionInput {
  title?: string;
  subtitle?: string | null;
  is_active?: boolean;
  product_ids?: number[];
}

export function useHomeSections() {
  return useQuery<HomeSection[]>({
    queryKey: ['home-sections'],
    queryFn: () => api.get('/home-sections').then((r) => r.data),
    staleTime: 5 * 60 * 1000,
  });
}

export function useAdminHomeSections() {
  return useQuery<AdminHomeSection[]>({
    queryKey: ['admin', 'home-sections'],
    queryFn: () => api.get('/home-sections/admin').then((r) => r.data),
  });
}

function useInvalidateSections() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['admin', 'home-sections'] }),
      qc.invalidateQueries({ queryKey: ['home-sections'] }),
    ]);
}

export function useSaveHomeSection() {
  const invalidate = useInvalidateSections();
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: HomeSectionInput }) =>
      (id ? api.put(`/home-sections/admin/${id}`, body) : api.post('/home-sections/admin', body)).then(
        (r) => r.data as AdminHomeSection,
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteHomeSection() {
  const invalidate = useInvalidateSections();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/home-sections/admin/${id}`),
    onSuccess: invalidate,
  });
}

export function useReorderHomeSections() {
  const invalidate = useInvalidateSections();
  return useMutation({
    mutationFn: (ids: number[]) => api.patch('/home-sections/admin/reorder', { ids }),
    onSettled: invalidate,
  });
}
