import { api } from "./api";
import type { PaginatedResponse, ReadingResponse, ReadingSeriesPoint } from "../types/api";

export async function fetchReadingPage(query: string, page: number, perPage: number, signal: AbortSignal) {
  const params = new URLSearchParams(query);
  params.set("page", String(page));
  params.set("per_page", String(perPage));
  return (await api.get<PaginatedResponse<ReadingResponse>>(`/readings?${params}`, { signal })).data;
}

/**
 * Serie para gráficas: el servidor promedia por intervalos de `bucketMinutes`, así la gráfica cubre todo el rango
 * aunque el área mande una lectura cada 10 min o cada 2 s. La tabla y la exportación siguen dando cada registro.
 */
export async function fetchChartSeries(query: string, bucketMinutes: number, signal: AbortSignal) {
  const params = new URLSearchParams(query);
  params.set("bucket_minutes", String(bucketMinutes));
  return (await api.get<ReadingSeriesPoint[]>(`/readings/series?${params}`, { signal })).data;
}

/** `true` si el área ha enviado al menos una lectura (`/readings/latest` devuelve `null` si nunca reportó). */
export async function areaHasReadings(irrigationAreaId: number, signal: AbortSignal): Promise<boolean> {
  const { data } = await api.get(`/readings/latest?irrigation_area_id=${irrigationAreaId}`, { signal });
  return data != null;
}
