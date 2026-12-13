const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1'

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
    this.name = 'ApiError'
  }
}

let refreshInFlight: Promise<boolean> | null = null

export async function apiRequest<T>(path: string, init?: RequestInit, allowRefresh = true): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { Accept: 'application/json', ...(init?.body && !isFormData ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  })
  const refreshExcluded = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'].includes(path)
  if (response.status === 401 && allowRefresh && !refreshExcluded) {
    if (!refreshInFlight) {
      refreshInFlight = fetch(`${API_BASE_URL}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } }).then((refresh) => refresh.ok).catch(() => false).finally(() => { refreshInFlight = null })
    }
    if (await refreshInFlight) return apiRequest<T>(path, init, false)
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as { message?: string } | null
    throw new ApiError(detail?.message ?? `Request failed (${response.status})`, response.status)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
