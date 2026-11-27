export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.method && options.method !== 'GET') headers.set('X-ERP-Request', '1')
  if (options.body != null) headers.set('Content-Type', 'application/json')
  const response = await fetch('/api' + path, { ...options, headers, credentials: 'same-origin' })
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login' && path !== '/auth/me') {
      window.dispatchEvent(new Event('erp:session-ended'))
    }
    const problem = await response.json().catch(() => null)
    throw new ApiError(response.status, problem?.detail ?? ({
      400: 'Confira os dados informados.',
      401: 'Sua sessão expirou. Entre novamente.',
      403: 'Seu perfil não tem permissão para esta operação.',
      404: 'Registro não encontrado.',
      409: 'O registro mudou. Atualize a página e tente novamente.',
    }[response.status] ?? 'Não foi possível concluir a solicitação.'))
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Não foi possível conectar ao ERP. Tente novamente.'
}
