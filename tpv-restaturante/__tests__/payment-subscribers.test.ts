import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eventBus } from '../lib/event-bus'
import { enqueueMutation } from '../lib/offline'
import { registerPaymentSubscribers } from '../application/subscribers/payment-subscribers'

vi.mock('@/lib/offline', () => ({ enqueueMutation: vi.fn() }))
vi.mock('@/components/constants', () => ({ euros: (amount: number) => String(amount) }))

const showToast = vi.fn()

beforeEach(() => {
  eventBus.clear('payment:refunded')
  eventBus.clear('payment:completed')
  vi.clearAllMocks()
})

afterEach(() => {
  eventBus.clear('payment:refunded')
  eventBus.clear('payment:completed')
  vi.unstubAllGlobals()
})

describe('payment refund subscriber', () => {
  it('sends an idempotency key with the normal refund request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ stripeRefundId: 're_123' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    registerPaymentSubscribers({ showToast })

    eventBus.emit('payment:refunded', {
      saleId: 'sale-1',
      amount: 12,
      reason: 'requested',
      employeeName: 'Alice',
      timestamp: 123456,
    })

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    expect(fetchMock.mock.calls[0][1].headers['x-idempotency-key']).toBe('refund:sale-1:123456')
  })

  it('reuses the same idempotency key when queuing a failed request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    registerPaymentSubscribers({ showToast })

    eventBus.emit('payment:refunded', {
      saleId: 'sale-1',
      amount: 12,
      reason: 'requested',
      employeeName: 'Alice',
      timestamp: 123456,
    })

    await vi.waitFor(() => expect(enqueueMutation).toHaveBeenCalledOnce())
    expect(enqueueMutation).toHaveBeenCalledWith(expect.objectContaining({
      key: '/api/sales/refund',
      idempotencyKey: 'refund:sale-1:123456',
    }))
  })
})
