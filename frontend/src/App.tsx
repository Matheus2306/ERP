import { useEffect, useState } from 'react'
import { api } from './api'

export function App() {
  const [status, setStatus] = useState('Consultando conexão…')
  useEffect(() => {
    const request = new AbortController()
    api('/health', { signal: request.signal })
      .then(() => setStatus('API e banco conectados'))
      .catch(() => { if (!request.signal.aborted) setStatus('Conexão indisponível') })
    return () => request.abort()
  }, [])

  return (
    <main className="setup">
      <span className="brand-mark" aria-hidden="true">V</span>
      <h1>Vértice ERP</h1>
      <p role="status">{status}</p>
    </main>
  )
}
