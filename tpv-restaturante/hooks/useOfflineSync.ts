'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { onNetworkChange, getMutations, getDueMutations, updateMutation, removeMutation, blockMutation, retryMutation, MAX_ATTEMPTS, validateMutationPayload } from '../lib/offline'
import { advanceLocalClock, mergeLocalClock } from '../lib/floor-vc'
import { rebaseFloorSnapshot } from '../lib/floor-rebase'

const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

function isRetryableStatus(status: number): boolean {
  return TRANSIENT_STATUS.has(status)
}

function isTransientError(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof Error && /network|fetch|load failed|Failed to fetch/i.test(err.message))
}

function buildHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (typeof window !== 'undefined') {
    if (window.__employeeId) h['x-employee-id'] = window.__employeeId
    if (window.__employeeRole) h['x-employee-role'] = window.__employeeRole
    h['x-tenant-id'] = localStorage.getItem('tpv:tenant') || 'default'
    const did = localStorage.getItem('tpv:device_id')
    if (did) h['x-device-id'] = did
    const apiKey = process.env.NEXT_PUBLIC_TPV_API_KEY
    if (apiKey) h['x-tpv-key'] = apiKey
  }
  return h
}

function isVectorClock(value: unknown): value is Record<string, number> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.values(value).every(item => typeof item === 'number')
}

async function rebaseQueuedFloor(mutation: ReturnType<typeof getMutations>[number], headers: Record<string, string>): Promise<void> {
  if (mutation.method !== 'PUT' || mutation.basePayload === undefined) {
    blockMutation(mutation.id, 'Conflicto 409 del piso: no hay una base para conciliar el cambio local')
    return
  }

  const response = await fetch('/api/floor', { method: 'GET', headers })
  if (!response.ok) throw new Error(`No se pudo leer el piso del servidor: HTTP ${response.status}`)

  const serverFloor: unknown = await response.json()
  if (typeof serverFloor !== 'object' || serverFloor === null || !('vectorClock' in serverFloor) ||
      !isVectorClock(serverFloor.vectorClock)) {
    blockMutation(mutation.id, 'Conflicto 409 del piso: el servidor devolvió un reloj inválido')
    return
  }

  const rebased = rebaseFloorSnapshot(mutation.basePayload, mutation.payload, serverFloor)
  if (!rebased.ok) {
    blockMutation(mutation.id, `Conflicto 409 del piso: ${rebased.reason}`)
    return
  }

  mergeLocalClock(serverFloor.vectorClock)
  const clock = advanceLocalClock()
  updateMutation(mutation.id, {
    payload: { ...rebased.floor, ...clock },
    basePayload: serverFloor,
    attempts: 0,
    nextRetryAt: Date.now(),
    lastError: 'Conflicto conciliado; reintentando sincronización',
  })
}

export function useOfflineSync() {
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' && !navigator.onLine
  )
  const [pendingMutations, setPendingMutations] = useState(0)
  const [blockedMutations, setBlockedMutations] = useState(0)
  const processingRef = useRef(false)

  const processMutations = useCallback(async () => {
    if (processingRef.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    processingRef.current = true
    try {
      const due = getDueMutations()
      if (due.length === 0) {
        const mutations = getMutations()
        setPendingMutations(mutations.length)
        setBlockedMutations(mutations.filter(m => m.blocked).length)
        return
      }
      for (const m of due) {
        if (m.blocked) continue
        const validation = validateMutationPayload(m.key, m.payload, m.method)
        if (!validation.ok) {
          blockMutation(m.id, `Mutación inválida: ${validation.error}`)
          continue
        }
        try {
          const h = buildHeaders()
          h['x-idempotency-key'] = m.idempotencyKey
          const res = await fetch(m.key, { method: m.method, headers: h, body: JSON.stringify(m.payload) })
          if (res.ok) {
            removeMutation(m.id)
            continue
          }
          if (isRetryableStatus(res.status)) {
            const nextAttempts = m.attempts + 1
            retryMutation(m.id, nextAttempts, `HTTP ${res.status}`)
          } else if (res.status === 409) {
            if (m.key === '/api/sales') {
              blockMutation(m.id, 'HTTP 409 — conflicto de venta. Requiere revisión')
            } else if (m.key === '/api/floor') {
              try {
                await rebaseQueuedFloor(m, buildHeaders())
              } catch (err) {
                const nextAttempts = m.attempts + 1
                const message = err instanceof Error ? err.message : String(err)
                retryMutation(m.id, nextAttempts, `No se pudo conciliar el piso: ${message}`)
              }
            } else {
              blockMutation(m.id, 'HTTP 409 — conflicto de sincronización. Requiere revisión')
            }
          } else {
            blockMutation(m.id, `HTTP ${res.status} — requiere revisión`)
          }
        } catch (err) {
          if (!isTransientError(err)) {
            blockMutation(m.id, err instanceof Error ? err.message : String(err))
            continue
          }
          const nextAttempts = m.attempts + 1
          if (m.key === '/api/floor' && nextAttempts >= MAX_ATTEMPTS) {
            blockMutation(m.id, `Sin conexión tras ${MAX_ATTEMPTS} intentos; cambio de piso conservado para revisión`)
            continue
          }
          retryMutation(m.id, nextAttempts, err instanceof Error ? err.message : String(err))
        }
      }
    } finally {
      processingRef.current = false
      const mutations = getMutations()
      setPendingMutations(mutations.length)
      setBlockedMutations(mutations.filter(m => m.blocked).length)
    }
  }, [])

  useEffect(() => {
    const mutations = getMutations()
    setPendingMutations(mutations.length)
    setBlockedMutations(mutations.filter(m => m.blocked).length)
    const unsub = onNetworkChange(online => {
      setIsOffline(!online)
      if (online) processMutations()
    })
    const interval = setInterval(() => {
      setPendingMutations(getMutations().length)
      if (navigator.onLine) processMutations()
    }, 5000)
    return () => { unsub(); clearInterval(interval) }
  }, [processMutations])

  return { isOffline, pendingMutations, blockedMutations }
}
