import { WifiOff } from 'lucide-react';
import type { Theme } from '../constants';

export function OfflineBanner({ colors, pendingMutations, blockedMutations = 0, isOffline = true }: { colors: Theme; pendingMutations: number, blockedMutations?: number, isOffline?: boolean }) {
  return (
    <div style={{ background: colors.wine, color: colors.cream }} className="flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-medium no-print">
      <WifiOff className="w-3.5 h-3.5" />
      {isOffline ? 'Sin conexión — los cambios se guardarán cuando vuelva la red' : 'Sincronización bloqueada — hay cambios pendientes de revisión'}
      {pendingMutations > 0 && <span className="ml-1">({pendingMutations} pendientes)</span>}
      {blockedMutations > 0 && <span className="ml-1">({blockedMutations} bloqueadas)</span>}
    </div>
  );
}
