import { ChevronDown, Database } from "lucide-react";
import { MetricSkeletonGrid } from "../../components/MetricSkeleton";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useSelection } from "../../context/SelectionContext";
import { useIsMobile } from "../../hooks/useIsMobile";
import { usePageVisibility } from "../../hooks/usePageVisibility";
import { api } from "../../services/api";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { PageHeader } from "../../components/PageHeader";
import { FreshnessIndicator } from "../../components/FreshnessIndicator";
import { GatewayStatusBadge } from "../../components/GatewayStatusBadge";
import { IrrigationStatusBadge } from "./dashboard/IrrigationStatusBadge";
import { usePropertyGatewayStatus } from "../../hooks/usePropertyGatewayStatus";
import { useModules } from "../../hooks/useModules";
import type { PaginatedResponse, ReadingResponse, ReadingSeriesPoint } from "../../types/api";
import {
  getClientDashboardPreferences,
  getMyDashboardPreferences,
  type DashboardCardKey,
} from "../../services/dashboardPreferences";
import { toCurrentReadings, toChartReadings, type ChartReading } from "./dashboard/readings";
import { ExternalDataCards } from "./dashboard/ExternalDataCards";
import {
  DASHBOARD_REFRESH_MS,
  defaultSemaphore,
  getConnectionState,
  getIrrigationDisplayState,
  getIrrigationStatusLabel,
  resolveVisibleCards,
  type PriorityKey,
  type PriorityStatusItem,
  type SemaphoreLevel,
} from "./dashboard/helpers";
/** `embedded`: dentro de Área › Ahora, donde el encabezado y la elección de área ya los da el Área. */
export function ClientDashboard({ embedded = false }: { embedded?: boolean } = {}) {
  const isMobile = useIsMobile();
  const isPageVisible = usePageVisibility();
  const live = isLiveDemo();
  const refresh = refreshMs(DASHBOARD_REFRESH_MS);
  const { user } = useAuth();
  const {
    properties,
    areas,
    selectedProperty,
    selectedArea,
    setSelectedProperty,
    setSelectedArea
  } = useSelection();

  const gatewayStatus = usePropertyGatewayStatus(selectedProperty?.id);
  // El semáforo depende de los umbrales (módulo de alertas, Fase 2): sin él no se muestra.
  const showSemaphore = useModules().alerts;
  const filteredAreas = selectedProperty
    ? areas.filter(a => a.property_id === selectedProperty.id)
    : [];

  const areaId = selectedArea?.id;
  const [snapshot, setSnapshot] = useState<{
    areaId: number;
    reading: ReadingResponse | null;
    history: ChartReading[];
    /** Modo demostración: lecturas de los últimos minutos, una por una. */
    live: ChartReading[];
    semaphore: Record<PriorityKey, SemaphoreLevel>;
    error: string | null;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const [, tick] = useState(0);
  const activeSnapshot = snapshot?.areaId === areaId ? snapshot : null;
  const currentReadings = toCurrentReadings(activeSnapshot?.reading ?? null);
  const connectionState = getConnectionState(currentReadings.lastUpdate);
  const irrigationState = getIrrigationDisplayState(currentReadings.irrigationActive, connectionState);

  // Preferencias de dashboard: el cliente las resuelve en /clients/me; el admin,
  // para el cliente del predio seleccionado. Si no hay configuración o la llamada
  // falla, `cards` queda en null y se aplica la regla automática.
  const isAdmin = user?.rol === "admin";
  // Solo el admin depende del cliente del predio seleccionado; así el cliente no
  // vuelve a pedir sus preferencias cada vez que cambia el predio.
  const preferencesClientId = isAdmin ? (selectedProperty?.client_id ?? null) : null;
  const [cards, setCards] = useState<DashboardCardKey[] | null>(null);
  const [preferencesResolved, setPreferencesResolved] = useState(false);
  const loading = Boolean(areaId && (!activeSnapshot || !preferencesResolved));

  useEffect(() => {
    let cancelled = false;
    setPreferencesResolved(false);
    const loadPreferences = async () => {
      try {
        const preferences = !isAdmin
          ? await getMyDashboardPreferences()
          : preferencesClientId != null
            ? await getClientDashboardPreferences(preferencesClientId)
            : null;
        if (!cancelled) setCards(preferences?.cards ?? null);
      } catch {
        // Sin preferencias disponibles (403, red, etc.): nunca romper el dashboard.
        if (!cancelled) setCards(null);
      } finally {
        if (!cancelled) setPreferencesResolved(true);
      }
    };
    void loadPreferences();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, preferencesClientId]);

  const visibleCards = useMemo(
    () => resolveVisibleCards(cards, activeSnapshot?.reading ?? null),
    [cards, activeSnapshot],
  );

  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), refresh);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (selectedProperty && filteredAreas.length > 0 && !selectedArea) {
      setSelectedArea(filteredAreas[0]);
    }
  }, [selectedProperty, filteredAreas, selectedArea, setSelectedArea]);

  useEffect(() => {
    if (!areaId || !isPageVisible) return;
    let cancelled = false;
    let inFlight = false;
    const fetchData = async () => {
      if (inFlight) return;
      inFlight = true;
      const params = { irrigation_area_id: areaId };
      const [latest, history, priority, recent] = await Promise.allSettled([
        api.get<ReadingResponse | null>("/readings/latest", { params }),
        // Últimas 24 h promediadas cada 10 min: la gráfica cubre el día entero sin importar cada cuánto llegan lecturas.
        api.get<ReadingSeriesPoint[]>("/readings/series", { params: { ...params, bucket_minutes: 10, start_date: new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 10) } }),
        api.get<{ items: PriorityStatusItem[] }>("/readings/priority-status", { params }),
        live
          ? api.get<PaginatedResponse<ReadingResponse>>("/readings", { params: { ...params, page: 1, per_page: LIVE_POINTS } })
          : Promise.resolve(null),
      ]);
      inFlight = false;
      if (cancelled) return;
      const semaphore = { ...defaultSemaphore };
      if (priority.status === "fulfilled") {
        for (const item of priority.value.data.items ?? []) {
          if (item.parameter in semaphore &&
            (item.level === "optimal" || item.level === "warning" || item.level === "critical")) {
            semaphore[item.parameter as PriorityKey] = item.level;
          }
        }
      }
      const latestReading = latest.status === "fulfilled" ? latest.value.data : null;
      if (latestReading?.soil?.humidity == null) semaphore["soil.humidity"] = null;
      if (latestReading?.irrigation?.flow_per_minute == null) semaphore["irrigation.flow_per_minute"] = null;
      if (latestReading?.environmental?.eto == null) semaphore["environmental.eto"] = null;
      setSnapshot({
        areaId,
        reading: latestReading,
        history: history.status === "fulfilled" ? toChartReadings(history.value.data).filter((point) => point.fullTime.getTime() >= Date.now() - 24 * 3600_000) : [],
        live: recent.status === "fulfilled" && recent.value ? toChartReadings(recent.value.data.data) : [],
        semaphore,
        error: latest.status === "rejected" ? "No se pudo cargar la última lectura." :
          history.status === "rejected" ? "No se pudieron cargar las lecturas recientes." : null,
      });
    };
    void fetchData();
    const timer = window.setInterval(() => void fetchData(), refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [areaId, isPageVisible, retry, refresh, live]);


  return (
    <div className={embedded ? "overflow-x-hidden" : "min-h-screen p-4 md:p-6 lg:p-8 overflow-x-hidden"}>
      {/* Encabezado: quién y cuándo; después, qué predio y área se ven, y su estado (la frescura va una sola vez) */}
      <div className="mb-4 md:mb-5 animate-fade-in-up">
        {!embedded && (
          <>
            <PageHeader
          title={`Hola, ${user?.nombre || "Usuario"}`}
          subtitle={new Date().toLocaleDateString("es-MX", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
          })}
        />

        <div role="group" aria-label="Predio y área de riego" className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <div className="relative sm:min-w-[220px]">
            <select
              aria-label="Predio"
              className="min-h-[44px] w-full appearance-none cursor-pointer rounded-[var(--radius)] border border-[var(--border-subtle)] bg-[var(--surface-card-primary)] py-2 pl-4 pr-10 font-medium text-[var(--text-body)] transition-colors hover:bg-[var(--hover-overlay)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              value={selectedProperty?.id ?? ""}
              onChange={(e) => {
                const prop = properties.find(p => p.id === Number(e.target.value));
                setSelectedProperty(prop || null);
                setSelectedArea(null);
              }}
            >
              <option value="" disabled>Seleccione predio...</option>
              {properties.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
          </div>

          {(selectedProperty || filteredAreas.length > 0) && (
            <div className="relative sm:min-w-[220px]">
              <select
                aria-label="Área de riego"
                className="min-h-[44px] w-full appearance-none cursor-pointer rounded-[var(--radius)] border border-[var(--border-subtle)] bg-[var(--surface-card-primary)] py-2 pl-4 pr-10 font-medium text-[var(--text-body)] transition-colors hover:bg-[var(--hover-overlay)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                value={selectedArea?.id ?? ""}
                onChange={(e) => {
                  const area = areas.find(a => a.id === Number(e.target.value));
                  setSelectedArea(area || null);
                }}
              >
                <option value="" disabled>Seleccione área...</option>
                {filteredAreas.map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
            </div>
          )}
        </div>

          </>
        )}

        <div className={`${embedded ? "" : "mt-4 "}flex flex-wrap items-start gap-x-6 gap-y-3`}>
          {currentReadings.lastUpdate && <FreshnessIndicator lastUpdate={currentReadings.lastUpdate} />}
          {embedded && visibleCards.has("irrigation.status") && activeSnapshot?.reading && (
            <IrrigationStatusBadge state={irrigationState} label={getIrrigationStatusLabel(irrigationState)} />
          )}
          {gatewayStatus && <GatewayStatusBadge status={gatewayStatus.status} edgeStatus={gatewayStatus.edge_status} />}
        </div>
      </div>

      {!selectedArea ? (
        <EmptyState icon={Database} title="Selecciona un área de riego" />
      ) : (
        <>
          {activeSnapshot?.error && (
            <ErrorState message={activeSnapshot.error} onRetry={() => setRetry((value) => value + 1)} />
          )}
          {loading ? <div role="status" aria-label="Cargando lecturas"><MetricSkeletonGrid count={isMobile ? 3 : 6} /></div> : !activeSnapshot?.reading ? (
            !activeSnapshot?.error && <EmptyState icon={Database} title="Sin lecturas" description="Esta área todavía no tiene datos de sensores." />
          ) : (
            <AreaNowView
              historicalData={activeSnapshot.history}
              liveData={activeSnapshot.live}
              currentReadings={currentReadings}
              prioritySemaphore={activeSnapshot.semaphore}
              showSemaphore={showSemaphore}
              visibleCards={visibleCards}
              live={live}
            />
          )}
          {visibleCards.has("sources.external") && (
            <ExternalDataCards key={selectedArea.id} areaId={selectedArea.id} />
          )}
        </>
      )}
    </div>
  );
}

import { AreaNowView } from "./dashboard/AreaNowView";
import { isLiveDemo, refreshMs } from "../../utils/liveDemo";

/** En modo demostración la gráfica de Ahora muestra las últimas ~5 min (150 lecturas cada 2 s). */
const LIVE_POINTS = 150;
