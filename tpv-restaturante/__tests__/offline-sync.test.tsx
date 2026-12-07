import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOfflineSync } from '../hooks/useOfflineSync'
import { enqueueMutation, getMutations, MAX_ATTEMPTS, setMutations } from '../lib/offline'

function OfflineSyncProbe() {
  const { pendingMutations, blockedMutations } = useOfflineSync()
  return createElement('output', null, `${pendingMutations}:${blockedMutations}`)
}

describe('useOfflineSync failure handling', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    localStorage.clear()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    container = document.createElement('div')
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  })

  it('keeps a mutation blocked after a permanent 4xx response', async () => {
    enqueueMutation({ key: '/api/test', method: 'POST', payload: { id: 'm1' }, coalesce: false })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400 }))

    await act(async () => root.render(createElement(OfflineSyncProbe)))
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(getMutations()[0].blocked).toBe(true))
    })

    expect(getMutations()).toHaveLength(1)
    expect(getMutations()[0].lastError).toContain('HTTP 400')
    expect(container.textContent).toBe('1:1')
  })

  it('keeps a mutation blocked rather than deleting it after retry exhaustion', async () => {
    enqueueMutation({ key: '/api/test', method: 'POST', payload: { id: 'm1' }, coalesce: false })
    setMutations(getMutations().map(mutation => ({ ...mutation, attempts: MAX_ATTEMPTS - 1 })))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))

    await act(async () => root.render(createElement(OfflineSyncProbe)))
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(getMutations()[0].blocked).toBe(true))
    })

    expect(getMutations()).toHaveLength(1)
    expect(getMutations()[0].lastError).toContain('se agotaron los reintentos')
    expect(container.textContent).toBe('1:1')
  })
})
