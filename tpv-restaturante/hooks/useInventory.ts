'use client'

import { useState, useMemo, useCallback } from 'react'
import type { Catalog, NewProductInput, Offer, Combo, MealMenu, PriceRule } from '../domain/types'
import { saveCatalog, saveOffers, saveCombos, saveMealMenus, savePriceRules } from '../lib/api'
import { enqueueMutation } from '../lib/offline'
import { clone } from '../components/constants'
import { eventBus } from '../lib/event-bus'
import { createProduct, ensureCategoryExists, removeProduct, detectStockChanges, addProductToCatalog, setProductField, getLowStockProducts } from '../domain/catalog/product-operations'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isCatalog(v: unknown): v is Catalog {
  return isRecord(v) && Array.isArray(v.products) && Array.isArray(v.categories)
}

function queueOfflineMutation(
  input: Parameters<typeof enqueueMutation>[0],
  showToast: (msg: string) => void,
  message: string,
) {
  showToast(enqueueMutation(input)
    ? message
    : 'No se pudo guardar el cambio localmente; vuelve a intentarlo')
}

interface UseInventoryProps {
  catalog: Catalog
  setCatalog: (c: Catalog) => void
  offers: Offer[]
  setOffers: (o: Offer[]) => void
  combos: Combo[]
  setCombos: (c: Combo[]) => void
  showToast: (msg: string) => void
}

export function useInventory({ catalog, setCatalog, offers, setOffers, combos, setCombos, showToast }: UseInventoryProps) {

  const [newProductOpen, setNewProductOpen] = useState<boolean>(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const lowStockProducts = useMemo(() => getLowStockProducts(catalog), [catalog])

  const persistCatalog = useCallback(async (next: Catalog) => {
    setCatalog(next)
    try { await saveCatalog(next) }
    catch {
      queueOfflineMutation(
        { key: '/api/catalog', method: 'PUT', payload: next, idempotencyKey: `catalog:${Date.now()}` },
        showToast,
        'Sin conexión — el catálogo se guardará cuando vuelva la red',
      )
    }
  }, [setCatalog, showToast])

  const addProduct = useCallback((p: NewProductInput) => {
    persistCatalog(addProductToCatalog(catalog, p))
    setNewProductOpen(false)
  }, [catalog, persistCatalog])

  const updateProductField = useCallback((id: string, field: string, value: string | number | boolean) => {
    const next = setProductField(catalog, id, field, value)
    if (!next) return
    const deltas = detectStockChanges(catalog, next, id)
    deltas.forEach(d => eventBus.emit('stock:changed', { ...d, reason: 'manual' }))
    persistCatalog(next)
  }, [catalog, persistCatalog])

  const deleteProduct = useCallback((id: string) => {
    persistCatalog(removeProduct(catalog, id))
    setConfirmDeleteId(null)
  }, [catalog, persistCatalog])

  const saveOffersFn = useCallback(async (next: Offer[]) => {
    setOffers(next)
    try { await saveOffers(next) }
    catch {
      queueOfflineMutation(
        { key: '/api/offers', method: 'PUT', payload: next, idempotencyKey: `offers:${Date.now()}` },
        showToast,
        'Sin conexión — las ofertas se guardarán cuando vuelva la red',
      )
    }
  }, [showToast])

  const saveCombosFn = useCallback(async (next: Combo[]) => {
    setCombos(next)
    try { await saveCombos(next) }
    catch {
      queueOfflineMutation(
        { key: '/api/combos', method: 'PUT', payload: next, idempotencyKey: `combos:${Date.now()}` },
        showToast,
        'Sin conexión — los combos se guardarán cuando vuelva la red',
      )
    }
  }, [showToast])

  const saveMealMenusFn = useCallback(async (next: MealMenu[]) => {
    try { await saveMealMenus(next) }
    catch {
      queueOfflineMutation(
        { key: '/api/meal-menus', method: 'PUT', payload: next, idempotencyKey: `meal-menus:${Date.now()}` },
        showToast,
        'Sin conexión — los menús se guardarán cuando vuelva la red',
      )
    }
    const updatedMenus = { ...catalog, mealMenus: next }
    setCatalog(updatedMenus)
  }, [setCatalog, showToast])

  const savePriceRulesFn = useCallback(async (rules: PriceRule[]) => {
    try { await savePriceRules(rules) }
    catch {
      queueOfflineMutation(
        { key: '/api/price-rules', method: 'PUT', payload: rules, idempotencyKey: `price-rules:${Date.now()}` },
        showToast,
        'Sin conexión — las reglas se guardarán cuando vuelva la red',
      )
    }
    const updatedRules = { ...catalog, priceRules: rules }
    setCatalog(updatedRules)
  }, [setCatalog, showToast])

  const saveCarrusel = useCallback(async (data: unknown) => {
    const payload = JSON.stringify({ action: 'reorder-carousel', data })
    try {
      await fetch('/api/catalog', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: payload })
    } catch {
      queueOfflineMutation(
        { key: '/api/catalog', method: 'PATCH', payload: { action: 'reorder-carousel', data }, idempotencyKey: `carrusel:${Date.now()}` },
        showToast,
        'Sin conexión — el carrusel se guardará cuando vuelva la red',
      )
    }
    const updated: unknown = await fetch('/api/catalog').then(r => r.json())
    if (isCatalog(updated)) setCatalog(updated)
  }, [setCatalog, showToast])

  const saveCartas = useCallback(async (next: Catalog) => {
    setCatalog(next)
    const { categories, products, combos } = next
    try {
      await saveCatalog({ categories, products, combos: combos || catalog.combos || [] })
      showToast('✓ Guardado')
    } catch (e) {
      showToast('Error: ' + (e instanceof Error ? e.message : 'desconocido'))
    }
  }, [catalog, setCatalog, showToast])

  return {
    newProductOpen, setNewProductOpen,
    confirmDeleteId, setConfirmDeleteId,
    lowStockProducts,
    addProduct,
    updateProductField,
    deleteProduct,
    persistCatalog,
    saveOffers: saveOffersFn,
    saveCombos: saveCombosFn,
    saveMealMenus: saveMealMenusFn,
    savePriceRules: savePriceRulesFn,
    saveCarrusel,
    saveCartas,
  }
}
