import { Page, expect } from '@playwright/test';

// Para los tests de login: flujo completo de autenticación vía UI.
export async function loginAsAdmin(page: Page) {
  await page.goto('/', { timeout: 20000 });
  const resetStatus = await page.evaluate(async () => {
    const response = await fetch('/api/test/reset-rate-limits', { method: 'POST' });
    return response.status;
  });
  expect(resetStatus, 'E2E rate limits must reset before each admin login').toBe(200);
  await expect(page.getByText('LA COMANDA')).toBeVisible({ timeout: 15000 });
  await page.getByText('ENTRADA').click();
  await expect(page.getByText('Selecciona tu usuario')).toBeVisible({ timeout: 8000 });
  await page.getByRole('button', { name: /Administrador/ }).first().click();
  await expect(page.getByText('Introduce tu PIN de 4 dígitos')).toBeVisible({ timeout: 8000 });
  let verificationRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/employees' && request.method() === 'POST') {
      verificationRequests++;
    }
  });
  const verificationResponse = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/employees' && response.request().method() === 'POST',
    { timeout: 15000 },
  );
  for (const d of ['1', '2', '3', '4']) {
    await page.getByRole('button', { name: d, exact: true }).click();
  }
  const response = await verificationResponse;
  expect(response.status(), 'PIN verification request failed before salon navigation').toBe(200);
  await expect(page.getByText('SALÓN')).toBeVisible({ timeout: 15000 });
  expect(verificationRequests, 'PIN entry must submit exactly one verification request').toBe(1);
  await expect(page.getByText('Mesa 1')).toBeVisible({ timeout: 10000 });
}
