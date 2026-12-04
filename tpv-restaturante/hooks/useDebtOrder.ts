'use client'

import { useEffect } from 'react'
import type { Floor, Sale, Table, CurrentUser } from '../domain/types'
import { enqueueMutation } from '../lib/offline'
import { createDebtOrder } from '../domain/payments/debt'
import { getLastFloor, saveFloor } from '../lib/api'

interface UseDebtOrderProps {
  selectedTable: Table | null
  selectedTableId: string | null
  currentUser: CurrentUser | null
  sales: Sale[]
  floor: Floor
  setFloor: (f: Floor) => void
  showToast: (msg: string) => void
  debtFloorRef: React.MutableRefObject<Floor | null>
}

export function useDebtOrder({
  selectedTable, selectedTableId, currentUser, sales, floor,
  setFloor, showToast, debtFloorRef,
}: UseDebtOrderProps) {
  useEffect(() => {
    if (!selectedTableId || !selectedTable?.isFiado || selectedTable?.orderId || !currentUser) return
    const lastFiadoSale = [...sales]
      .filter((s: Sale) => s.tableId === selectedTableId && s.isFiado)
      .sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt)))[0]
    if (!lastFiadoSale) return
    debtFloorRef.current = createDebtOrder(floor, selectedTableId, lastFiadoSale)
  }, [selectedTableId, currentUser])

  useEffect(() => {
    if (!debtFloorRef.current) return
    const f = debtFloorRef.current
    const basePayload = getLastFloor()
    debtFloorRef.current = null
    setFloor(f)
    ;(async () => {
      try { await saveFloor(f) }
      catch {
        const saved = enqueueMutation({
          key: '/api/floor',
          method: 'PUT',
          payload: f,
          basePayload,
          idempotencyKey: `floor:${Date.now()}`,
        })
        showToast(saved
          ? 'Sin conexión — la deuda se guardará cuando vuelva la red'
          : 'No se pudo guardar la sala localmente; vuelve a intentarlo')
      }
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
