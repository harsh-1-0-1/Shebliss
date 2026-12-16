type ValidationIssue = { msg?: string };

type ApiErrorLike = {
  response?: { data?: { detail?: string | ValidationIssue[] }; status?: number };
  message?: string;
};

export function getApiErrorDetail(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const e = err as ApiErrorLike;
    const detail = e.response?.data?.detail;
    if (typeof detail === 'string' && detail) return detail;
    if (Array.isArray(detail)) {
      const text = detail.map((d) => (d?.msg ?? '').replace(/^Value error, /, '')).filter(Boolean).join('; ');
      return text || fallback;
    }
    if (e.message) return e.message;
  }
  return fallback;
}

export function isUnauthorizedError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    return (err as ApiErrorLike).response?.status === 401;
  }
  return false;
}
