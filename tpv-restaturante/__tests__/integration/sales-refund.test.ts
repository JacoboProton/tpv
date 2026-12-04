import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sales } from '../../db/schema'
import { req } from '../helpers/request'

const mocks = vi.hoisted(() => ({
  sale: { paymentIntentId: 'pi_test', refunds: [] as Record<string, unknown>[] },
  stripeRefundCreate: vi.fn(async () => ({ id: 're_test', status: 'succeeded' })),
  update: vi.fn(),
}))

vi.mock('@/lib/rbac', () => ({
  requireRole: () => async () => ({ authorized: true, employee: { id: 'e1', role: 'admin' } }),
}))
vi.mock('@/lib/tenant', () => ({ getTenantId: () => 'default' }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }) }))
vi.mock('@/lib/idempotency', () => ({
  withIdempotency: (_req: unknown, _endpoint: string, handler: () => Promise<Response>) => handler(),
}))
vi.mock('@/lib/payment-logger', () => ({ logPayment: vi.fn() }))
vi.mock('stripe', () => ({
  default: class StripeMock {
    refunds = { create: mocks.stripeRefundCreate }
  },
}))
vi.mock('@/lib/drizzle', () => ({
  getDb: () => ({
    select: () => ({
      from: (table: object) => ({
        where: () => ({
          limit: async () => table === sales ? [mocks.sale] : [],
        }),
      }),
    }),
    update: () => ({
      set: (values: { refunds: Record<string, unknown>[] }) => ({
        where: () => {
          mocks.update(values)
          return Promise.resolve([])
        },
      }),
    }),
  }),
}))

const originalStripeKey = process.env.STRIPE_SECRET_KEY

beforeEach(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test'
  mocks.sale.paymentIntentId = 'pi_test'
  mocks.sale.refunds = []
  mocks.stripeRefundCreate.mockReset()
  mocks.stripeRefundCreate.mockResolvedValue({ id: 're_test', status: 'succeeded' })
  mocks.update.mockClear()
})

describe('PUT /api/sales/refund', () => {
  it('requires an idempotency key', async () => {
    const { PUT } = await import('../../app/api/sales/refund/route')
    const response = await PUT(req('http://localhost/api/sales/refund', {
      method: 'PUT',
      body: { saleId: 'sale-1', refund: { amount: 5, reason: 'requested' } },
    }))

    expect(response.status).toBe(400)
    expect(mocks.stripeRefundCreate).not.toHaveBeenCalled()
  })

  it('passes the request idempotency key to Stripe and stores the refund once', async () => {
    const { PUT } = await import('../../app/api/sales/refund/route')
    const response = await PUT(req('http://localhost/api/sales/refund', {
      method: 'PUT',
      headers: { 'x-idempotency-key': 'refund:sale-1:123456' },
      body: { saleId: 'sale-1', refund: { amount: 5, reason: 'requested' } },
    }))

    expect(response.status).toBe(200)
    expect(mocks.stripeRefundCreate).toHaveBeenCalledWith(
      { payment_intent: 'pi_test', amount: 500, reason: 'requested_by_customer' },
      { idempotencyKey: 'refund:sale-1:123456' },
    )
    expect(mocks.update).toHaveBeenCalledOnce()
  })

  it('does not append a Stripe refund that is already recorded', async () => {
    mocks.sale.refunds = [{ stripeRefundId: 're_test', amount: 5 }]
    const { PUT } = await import('../../app/api/sales/refund/route')
    const response = await PUT(req('http://localhost/api/sales/refund', {
      method: 'PUT',
      headers: { 'x-idempotency-key': 'refund:sale-1:123456' },
      body: { saleId: 'sale-1', refund: { amount: 5, reason: 'requested' } },
    }))

    expect(response.status).toBe(200)
    expect(mocks.update).not.toHaveBeenCalled()
    expect((await response.json()).refunds).toEqual(mocks.sale.refunds)
  })
})

afterEach(() => {
  if (originalStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY
  else process.env.STRIPE_SECRET_KEY = originalStripeKey
})
