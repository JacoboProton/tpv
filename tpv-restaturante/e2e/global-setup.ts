import 'dotenv/config';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Client } from 'pg';
import { seedEmployees } from '../lib/seed';

// Reset determinístico del estado de las mesas para la suite E2E.
// Los runs interrumpidos pueden dejar las mesas en 'ocupada', lo que hace
// que no aparezca el botón "Usar" (solo se muestra en mesas libres) y
// rompe el flujo completo desde la primera interacción.
export default async function globalSetup() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.warn('E2E: DATABASE_URL no definido, se omite reset de mesas.');
    return;
  }
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    const res = await client.query(
      "UPDATE tables SET status='libre', order_id=null, reserved='null'::jsonb, order_ids='[]'::jsonb, reserved_for=null, is_fiado=false"
    );
    console.log(`E2E: mesas reiniciadas a 'libre' (${res.rowCount})`);
    const employees = seedEmployees();
    for (const employee of employees) {
      const pinHash = bcrypt.hashSync(
        createHash('sha256').update(employee.pin, 'utf8').digest('hex'),
        10,
      );
      await client.query(
        `INSERT INTO employees (id, tenant_id, name, pin, pin_hash, role, personal_discount_enabled, monthly_limit, monthly_used, monthly_used_month)
         VALUES ($1, 'default', $2, '', $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id, tenant_id) DO UPDATE SET
           name = EXCLUDED.name,
           pin = EXCLUDED.pin,
           pin_hash = EXCLUDED.pin_hash,
           role = EXCLUDED.role,
           personal_discount_enabled = EXCLUDED.personal_discount_enabled,
           monthly_limit = EXCLUDED.monthly_limit,
           monthly_used = EXCLUDED.monthly_used,
           monthly_used_month = EXCLUDED.monthly_used_month`,
        [
          employee.id,
          employee.name,
          pinHash,
          employee.role,
          employee.personalDiscountEnabled,
          employee.monthlyLimit,
          employee.monthlyUsed,
          employee.monthlyUsedMonth,
        ],
      );
    }
    console.log(`E2E: empleados de seed sincronizados (${employees.length})`);
  } catch (e) {
    console.error('E2E: no se pudo preparar el estado de prueba:', e);
    throw e;
  } finally {
    await client.end().catch(() => {});
  }
}
