/**
 * Modo demostración en vivo: `?vivo=1` en cualquier URL lo enciende para la pestaña (sessionStorage)
 * y `?vivo=0` lo apaga. Encendido, las pantallas «en vivo» se actualizan cada 2 s en lugar de cada 30 s
 * y la gráfica de Ahora muestra los últimos minutos. Pensado para demos con el simulador en modo `demo-live`;
 * sin el parámetro el comportamiento es el normal.
 */
const KEY = "liveDemo";
export const LIVE_REFRESH_MS = 2_000;

export function isLiveDemo(): boolean {
  if (typeof window === "undefined") return false;
  const flag = new URLSearchParams(window.location.search).get("vivo");
  if (flag === "1") window.sessionStorage.setItem(KEY, "1");
  if (flag === "0") window.sessionStorage.removeItem(KEY);
  return window.sessionStorage.getItem(KEY) === "1";
}

/** Intervalo de actualización: 2 s en modo demostración, `normalMs` en uso normal. */
export function refreshMs(normalMs: number): number {
  return isLiveDemo() ? LIVE_REFRESH_MS : normalMs;
}
