import type { ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardCardKey } from "../../../services/dashboardPreferences";
import type { CurrentReadings, ChartReading } from "./readings";
import { getHumidityAxisDomain, type PriorityKey, type SemaphoreLevel } from "./helpers";
import { NO_DATA } from "../../../utils/metricFormat";
import { SemaphorePill } from "./SemaphorePill";

const panel = "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)]";

/** Un valor ya formateado con su unidad; «Sin datos» va sin unidad (nunca un 0 inventado). */
function Value({ value, unit, big = false }: { value: string; unit: string; big?: boolean }) {
  const missing = value === NO_DATA;
  return (
    <p className={`font-mono-data font-medium ${big ? (missing ? "text-2xl leading-tight text-[var(--text-muted)]" : "text-[34px] leading-tight text-[var(--accent-green)]") : "text-xl"}`}>
      {value}{!missing && <> <small className="font-sans text-sm text-[var(--text-muted)]">{unit}</small></>}
    </p>
  );
}

function Measure({ label, value, unit, wide = false }: { label: string; value: string; unit: string; wide?: boolean }) {
  const missing = value === NO_DATA;
  return (
    <div className={`bg-[var(--card)] px-4 py-3 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className={`font-mono-data font-medium leading-tight ${missing ? "text-lg text-[var(--text-muted)]" : "text-2xl text-[var(--accent-green)]"}`}>
        {value}{!missing && <> <small className="font-sans text-sm font-normal text-[var(--text-muted)]">{unit}</small></>}
      </dd>
    </div>
  );
}

/** Un grupo de mediciones: cabecera verde suave con marca lima y las cifras en celdas separadas por líneas finas. */
function MeasureGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
      <h3 className="group-title bg-[var(--accent-soft)] px-4 py-2.5 text-sm">{title}</h3>
      <dl className="grid grid-cols-2 gap-px bg-[var(--border)]">{children}</dl>
    </div>
  );
}

/**
 * Área › Ahora: primero lo prioritario (humedad, flujo, E.T.O.), después la tendencia de 24 h y,
 * al final, las demás mediciones. Misma estructura en escritorio y móvil.
 */
export function AreaNowView({
  historicalData,
  liveData = [],
  currentReadings,
  prioritySemaphore,
  showSemaphore,
  visibleCards,
  live = false,
}: {
  historicalData: ChartReading[];
  /** Modo demostración: lecturas de los últimos minutos (vacío fuera de ese modo). */
  liveData?: ChartReading[];
  currentReadings: CurrentReadings;
  prioritySemaphore: Record<PriorityKey, SemaphoreLevel>;
  /** Semáforo de umbrales; se oculta con el módulo de alertas apagado. */
  showSemaphore: boolean;
  visibleCards: Set<DashboardCardKey>;
  /** Modo demostración (`?vivo=1`): gráficas de los últimos minutos con hora a segundos. */
  live?: boolean;
}) {
  const priority: { key: DashboardCardKey; sem: PriorityKey; title: ReactNode; value: string; unit: string; extra?: ReactNode }[] = [
    { key: "priority.humidity", sem: "soil.humidity", title: "Humedad del Suelo", value: currentReadings.soilHumidity, unit: "%" },
    {
      key: "priority.flow", sem: "irrigation.flow_per_minute", title: "Flujo de Agua", value: currentReadings.waterFlow, unit: "L/min",
      extra: (
        <>
          <div className="-mx-1 mt-2 h-10" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={historicalData.slice(-24)}>
                <Area type="monotone" dataKey="waterFlow" stroke="var(--accent-primary)" fill="var(--accent-primary)" fillOpacity={0.12} strokeWidth={1.5} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Acumulado: <span className="font-mono-data">{currentReadings.accumulatedWater}</span>{currentReadings.accumulatedWater !== NO_DATA && " L"}</p>
        </>
      ),
    },
    { key: "priority.eto", sem: "environmental.eto", title: <abbr title="Evapotranspiración" className="no-underline">E.T.O.</abbr>, value: currentReadings.eto, unit: "mm/día" },
  ];
  const shown = priority.filter((p) => visibleCards.has(p.key));

  return (
    <div className="space-y-6">
      {shown.length > 0 && (
        <section aria-label="Datos prioritarios" className={`${panel} focus-block`}>
          <div className={`grid divide-y divide-[var(--border)] md:divide-x md:divide-y-0 ${shown.length === 1 ? "md:grid-cols-1" : shown.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
            {shown.map((p) => (
              <div key={p.key} className="min-w-0 p-4 md:p-5">
                <h2 className="text-sm font-semibold text-[var(--text-muted)]">{p.title}</h2>
                <Value value={p.value} unit={p.unit} big />
                {showSemaphore && <div className="mt-1"><SemaphorePill level={prioritySemaphore[p.sem]} /></div>}
                {p.extra}
              </div>
            ))}
          </div>
        </section>
      )}

      {visibleCards.has("soil.chart") && (
        <section className={`${panel} p-4 md:p-5`}>
          <h2 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
            Humedad del suelo · últimas 24 h
          </h2>
          {historicalData.length === 0 && <p className="text-sm text-[var(--text-muted)]">Sin lecturas recientes para graficar.</p>}
          <div className="h-[220px] min-h-[220px] md:h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={historicalData} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
                <defs>
                  <linearGradient id="colorHumidity" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--accent-primary)" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="var(--accent-primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="time" stroke="var(--text-muted)" style={{ fontSize: "12px" }} minTickGap={40} interval="preserveStartEnd" tick={{ fill: "var(--text-muted)" }} />
                <YAxis stroke="var(--text-muted)" style={{ fontSize: "12px" }} unit="%" domain={getHumidityAxisDomain(historicalData.map((point) => point.soilHumidity))} allowDecimals={false} tick={{ fill: "var(--text-muted)" }} />
                <Tooltip contentStyle={{ backgroundColor: "var(--bg-elevated)", border: "1px solid var(--border-strong)", borderRadius: "var(--radius)", padding: "8px 12px", color: "var(--text-main)" }} />
                <Area type="monotone" dataKey="soilHumidity" stroke="var(--accent-primary)" strokeWidth={2} fill="url(#colorHumidity)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {live && (
        <section aria-labelledby="vivo-h" className="space-y-3">
          <h2 id="vivo-h" className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            En vivo · últimos minutos
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-primary)]">Demostración · cada 2 s</span>
          </h2>
          <div className="grid gap-6 md:grid-cols-3">
            <LiveChart title="Humedad del suelo" unit="%" dataKey="soilHumidity" data={liveData} />
            <LiveChart title="Flujo de agua" unit="L/min" dataKey="waterFlow" data={liveData} />
            <LiveChart title="E.T.O." unit="mm/día" dataKey="eto" data={liveData} />
          </div>
        </section>
      )}

      {(visibleCards.has("soil.details") || visibleCards.has("environmental.details")) && (
        <section aria-labelledby="otras-h">
          <h2 id="otras-h" className="mb-2 text-sm font-semibold">Otras mediciones</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {visibleCards.has("soil.details") && (
              <MeasureGroup title="Suelo">
                <Measure label="Conductividad" value={currentReadings.soilConductivity} unit="dS/m" />
                <Measure label="Temperatura" value={currentReadings.soilTemp} unit="°C" />
                <Measure wide label="Potencial hídrico" value={currentReadings.waterPotential} unit="MPa" />
              </MeasureGroup>
            )}
            {visibleCards.has("environmental.details") && (
              <MeasureGroup title="Ambiental">
                <Measure label="Temperatura del aire" value={currentReadings.airTemp} unit="°C" />
                <Measure label="Humedad relativa" value={currentReadings.relativeHumidity} unit="%" />
                <Measure label="Viento" value={currentReadings.windSpeed} unit="km/h" />
                <Measure label="Radiación solar" value={currentReadings.solarRadiation} unit="W/m²" />
              </MeasureGroup>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/** Gráfica secundaria del modo demostración en vivo (últimos minutos, hora a segundos). */
function LiveChart({ title, unit, dataKey, data }: { title: string; unit: string; dataKey: "soilHumidity" | "waterFlow" | "eto"; data: ChartReading[] }) {
  return (
    <section className={`${panel} p-4 md:p-5`}>
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <div className="h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="clock" stroke="var(--text-muted)" style={{ fontSize: "12px" }} minTickGap={40} interval="preserveStartEnd" tick={{ fill: "var(--text-muted)" }} />
            <YAxis stroke="var(--text-muted)" style={{ fontSize: "12px" }} unit={` ${unit}`} width={80} tick={{ fill: "var(--text-muted)" }} />
            <Tooltip contentStyle={{ backgroundColor: "var(--bg-elevated)", border: "1px solid var(--border-strong)", borderRadius: "var(--radius)", padding: "8px 12px", color: "var(--text-main)" }} />
            <Area type="monotone" dataKey={dataKey} stroke="var(--accent-primary)" strokeWidth={2} fill="var(--accent-primary)" fillOpacity={0.12} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
