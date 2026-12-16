/* oxlint-disable t3code/no-untranslated-copy -- private operator controls */
import { useEffect, useState } from "react";
import { fetchDeliverySidecar } from "~/lib/deliverySidecarFetch";

export type Cadence = { team: number; projects: Record<string, number> };
type Observation = {
  task: string;
  project: string;
  checkedAt: number;
  detail: string;
  notice?: string;
  done: boolean;
};
type Report = { stale: boolean; error: boolean; rows: Observation[]; total: number };

export function cadenceLabel(minutes: number) {
  if (minutes === 0) return "Off";
  return minutes === 1 ? "Every minute" : "Every " + minutes + " minutes";
}

export function usePickupMonitor(enabled: boolean) {
  const [report, setReport] = useState<Report | null>(null);
  const [offline, setOffline] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds the visibility listener, timer and pending fleet read only while mounted.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let reading = false;
    async function read() {
      if (reading || document.hidden || controller.signal.aborted) return;
      reading = true;
      try {
        const response = await fetchDeliverySidecar(
          "/delivery-sidecar/v1/sidecar/pickup",
          AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        );
        const value = (await response.json()) as Report;
        if (!controller.signal.aborted) {
          if (
            response.ok &&
            Array.isArray(value.rows) &&
            typeof value.stale === "boolean" &&
            value.rows.every(
              (row) =>
                typeof row.task === "string" &&
                typeof row.detail === "string" &&
                typeof row.project === "string" &&
                Number.isFinite(row.checkedAt) &&
                (!row.notice || typeof row.notice === "string"),
            )
          ) {
            setReport(value);
            setOffline(false);
          } else setOffline(true);
        }
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
      reading = false;
    }
    void read();
    const timer = window.setInterval(() => void read(), 30000);
    document.addEventListener("visibilitychange", read);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [enabled]);
  return { report, offline };
}
export function PickupMonitor({
  monitor,
  project,
  report,
  offline,
}: {
  monitor: Cadence;
  project: string;
  report: Report | null;
  offline: boolean;
}) {
  const interval = monitor.projects[project] ?? monitor.team;
  const rows = report?.rows.filter((row) => !project || row.project === project) ?? [];
  const unavailable = offline || report?.stale || report?.error;
  return (
    <section className="rounded-lg border px-4 py-3 text-sm" aria-label="Background pickup">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Background pickup</strong>
        <span className="rounded-md bg-muted px-2 py-1">
          {project && monitor.projects[project] !== undefined ? "Project" : "Team"} ·{" "}
          {cadenceLabel(interval)}
        </span>
      </div>
      <p className="mt-1 text-muted-foreground">
        {interval
          ? "The fleet checks saved requests even when this app is closed."
          : "Automatic checks are off for this scope. You can still check pickup manually."}
      </p>
      {unavailable && (
        <p role="status" className="mt-2 text-warning">
          Monitor unavailable or delayed. Showing the last known results. You can still check
          manually.
        </p>
      )}
      {interval > 0 && report && !unavailable && report.total === 0 && (
        <p className="mt-2 text-muted-foreground">No pending requests to check.</p>
      )}
      {rows.length > 0 && (
        <ul className="mt-2 divide-y">
          {rows.map((row) => (
            <li key={row.task} className="py-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">
                  {row.task} · {row.project}
                </span>
                <span className="text-xs text-muted-foreground">
                  {new Date(row.checkedAt * 1000).toLocaleString()}
                </span>
              </div>
              <p>{row.detail}</p>
              {row.notice && <p className="text-warning">{row.notice}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
