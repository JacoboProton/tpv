import { eventBus, type PaymentRefundedEvent, type PaymentCompletedEvent } from '@/lib/event-bus'
import { euros } from '@/components/constants'
import { enqueueMutation } from '@/lib/offline'

export function registerPaymentSubscribers(deps: {
  showToast: (msg: string) => void
}) {
  eventBus.on('payment:refunded', async (data: PaymentRefundedEvent) => {
    const idempotencyKey = data.idempotencyKey
    const refundBody = {
      saleId: data.saleId,
      refund: {
        amount: data.amount,
        reason: data.reason,
        employeeName: data.employeeName,
        timestamp: data.timestamp,
      },
    }
    const queueRefund = () => enqueueMutation({
      key: '/api/sales/refund',
      method: 'PUT',
      payload: refundBody,
      idempotencyKey,
    })
    try {
      const res = await fetch('/api/sales/refund', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-idempotency-key': idempotencyKey },
        body: JSON.stringify(refundBody),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({})) as { error?: string }
        const saved = queueRefund()
        deps.showToast(saved
          ? `Error en devolución: ${errData.error || res.status}. Guardada para revisión`
          : `Error en devolución: ${errData.error || res.status}. No se pudo guardar; reintente manualmente`)
      } else {
        const resData = await res.json() as { stripeRefundId?: string }
        if (resData.stripeRefundId) {
          deps.showToast(`Devolución de ${euros(data.amount)} procesada en Stripe (${resData.stripeRefundId})`)
        } else {
          deps.showToast(`Devolución de ${euros(data.amount)} registrada (efectivo/offline)`)
        }
      }
    } catch {
      const saved = queueRefund()
      deps.showToast(saved
        ? 'Sin conexión — la devolución se guardará cuando vuelva la red'
        : 'Sin conexión — no se pudo guardar la devolución; reintente manualmente')
    }
  })

  eventBus.on('payment:completed', async (data: PaymentCompletedEvent) => {
    const body = { saleId: data.saleId, payments: data.payments }
    const idempotencyKey = `payments:${data.saleId}:${data.timestamp}`
    const queuePaymentUpdate = () => enqueueMutation({
      key: '/api/sales',
      method: 'PATCH',
      payload: body,
      idempotencyKey,
    })
    try {
      const res = await fetch('/api/sales', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-idempotency-key': idempotencyKey },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const saved = queuePaymentUpdate()
        deps.showToast(saved
          ? 'Bizum pendiente de sincronización; guardado para revisión'
          : 'No se pudo guardar la confirmación de Bizum; reintente manualmente')
        return
      }
    } catch {
      const saved = queuePaymentUpdate()
      deps.showToast(saved
        ? 'Bizum pendiente de sincronización; guardado sin conexión'
        : 'No se pudo guardar la confirmación de Bizum; reintente manualmente')
      return
    }
    deps.showToast('Bizum confirmado')
  })
}
