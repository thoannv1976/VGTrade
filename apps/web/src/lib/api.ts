/**
 * Minimal typed client for the VGTrade REST API.
 * The caller passes a Firebase ID token; the server performs all authorization.
 */
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8081/api/v1';

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId?: string;
  details?: unknown;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = 'ApiError';
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { idToken?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const { idToken, headers, ...rest } = init;
  const res = await fetchImpl(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: {
      'content-type': 'application/json',
      ...(idToken ? { authorization: `Bearer ${idToken}` } : {}),
      ...headers,
    },
  });
  if (!res.ok) {
    let body: ApiErrorBody = { code: 'INTERNAL', message: res.statusText || 'Request failed' };
    try {
      const json = (await res.json()) as { error?: ApiErrorBody };
      if (json.error) body = json.error;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, body);
  }
  return (await res.json()) as T;
}
