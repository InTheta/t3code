/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { useEffect, useState } from "react";
import { readHandoffHealth } from "~/lib/sidecarApi";

export function HandoffHealth() {
  const [health, setHealth] = useState<Awaited<ReturnType<typeof readHandoffHealth>>>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Poll the watcher without reloading the board or discarding edits.
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      const snapshot = await readHandoffHealth(
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      );
      if (!controller.signal.aborted) setHealth(snapshot);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);
  if (!health)
    return (
      <p className="mt-1 text-sm text-muted-foreground">
        {health === undefined
          ? "Checking the local handoff watcher…"
          : "Local handoff watcher status unavailable."}
      </p>
    );
  const { state, checked, retrying, stalled, age, freshness } = health;
  const warning =
    freshness === "stale" ||
    (state !== "disabled" &&
      state !== "starting" &&
      (state !== "ready" || freshness !== "current" || !!retrying || stalled.length > 0));
  if (!warning && state === "ready")
    return (
      <p className="mt-1 text-xs text-muted-foreground">
        Watcher connected · {checked ?? 0} handoffs checked
        {age !== null ? " · checked " + age + "s before refresh" : ""}
      </p>
    );
  if (!warning && state === "disabled") return null;
  return (
    <div className="mt-2 flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <strong className={warning ? "text-warning" : "text-foreground"}>
        Local handoff watcher ·{" "}
        {freshness === "stale"
          ? "stale · last state "
          : freshness === "unknown" && state !== "disabled" && state !== "starting"
            ? "heartbeat unknown · reported "
            : ""}
        {state.replaceAll("_", " ")}
      </strong>
      {age !== null && <span>Heartbeat {age}s ago at refresh</span>}
      {checked !== null && <span>{checked} checked</span>}
      {retrying !== null && <span>{retrying} retrying</span>}
      {stalled.map(({ reason, total }) => (
        <span className="text-warning" key={reason}>
          {total} {reason}
        </span>
      ))}
    </div>
  );
}
