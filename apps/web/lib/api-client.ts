function getApiBaseUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_API_URL?.trim()
  if (!configuredUrl) {
    throw new Error('NEXT_PUBLIC_API_URL is not configured. Set it to the SupportAI API base URL, for example http://localhost:4000/api/v1.')
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(configuredUrl)
  } catch {
    throw new Error('NEXT_PUBLIC_API_URL must be an absolute HTTP or HTTPS URL.')
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('NEXT_PUBLIC_API_URL must use HTTP or HTTPS.')
  }
  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new Error('NEXT_PUBLIC_API_URL must not contain credentials, a query string, or a fragment.')
  }

  return `${parsedUrl.origin}${parsedUrl.pathname.replace(/\/+$/, '')}`
}

export function getApiOrigin() {
  return new URL(getApiBaseUrl()).origin
}

function apiUrl(path: string) {
  if (!path.startsWith('/')) throw new Error('API paths must start with a slash.')
  return `${getApiBaseUrl()}${path}`
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message)
    this.name = 'ApiError'
  }
}

let refreshInFlight: Promise<boolean> | null = null

async function fetchApi(path: string, init: RequestInit = {}) {
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  if (init.body && !isFormData && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')

  return fetch(apiUrl(path), { ...init, credentials: 'include', headers })
}

export async function apiRequest<T>(path: string, init?: RequestInit, allowRefresh = true): Promise<T> {
  const response = await fetchApi(path, init)
  const refreshExcluded = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'].includes(path)
  if (response.status === 401 && allowRefresh && !refreshExcluded) {
    if (!refreshInFlight) {
      refreshInFlight = fetchApi('/auth/refresh', { method: 'POST' }).then((refresh) => refresh.ok).catch(() => false).finally(() => { refreshInFlight = null })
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
