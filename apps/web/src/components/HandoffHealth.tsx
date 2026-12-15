/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { useEffect, useState } from "react";
import { readHandoffHealth } from "~/lib/sidecarApi";

const nextStep: Record<string, string> = {
  "worker idle": "Check the worker’s last run before assigning more work.",
  "missing output": "The worker finished without a result. Check the original thread.",
  "unverified run": "Compare the worker run and candidate before continuing.",
  "retry exhausted": "Automatic retries stopped. Check the lead for a receipt before retrying.",
  held: "A result was held for review. Check its candidate and output.",
};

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
  if (health === undefined)
    return <span className="py-1 text-muted-foreground">Checking handoffs…</span>;
  if (!health)
    return (
      <span className="py-1 text-muted-foreground" role="status">
        Handoff status unavailable. Check the sidecar connection.
      </span>
    );
  const { state, age, checked, stalled, retrying, freshness } = health;
  const summary = {
    ready: "Watcher connected",
    disabled: "Handoffs off",
    starting: "Watcher starting",
    attention: "Review handoffs",
    configuration_error: "Check watcher settings",
    credential_unavailable: "Reconnect watcher credentials",
    t3_unavailable: "Watcher cannot reach T3",
  }[state];
  const stale = freshness === "stale";
  const uncertain = freshness === "unknown" && state === "ready";
  const warning =
    stale ||
    uncertain ||
    state === "attention" ||
    !!retrying ||
    stalled.length > 0 ||
    state.endsWith("unavailable") ||
    state === "configuration_error";
  const label = stale
    ? "Watcher stopped reporting"
    : uncertain
      ? "Watcher heartbeat unknown"
      : state === "ready" && warning
        ? "Review handoffs"
        : summary;
  return (
    <details className="max-w-lg min-w-0" key={label} open={warning}>
      <summary
        className={
          warning
            ? "cursor-pointer py-1 font-medium text-warning"
            : "cursor-pointer py-1 text-muted-foreground"
        }
      >
        {label}
      </summary>
      <div className="grid gap-1 rounded-md border p-3 text-sm">
        {state === "disabled" ? (
          <p>This service does not wake leads automatically.</p>
        ) : (
          <p className="text-muted-foreground">
            The watcher checks assigned workers and returns results to the lead.
          </p>
        )}
        {stale && <p>Check the watcher before resending work. These counts may be out of date.</p>}
        {state === "t3_unavailable" && (
          <p>Check that T3 is running. The watcher will reconnect automatically.</p>
        )}
        {state === "credential_unavailable" && (
          <p>
            Check the watcher’s pairing in Sharing &amp; access. Do not change thread permissions.
          </p>
        )}
        {state === "configuration_error" && (
          <p>Check the environment and port in the handoff settings.</p>
        )}
        {uncertain && (
          <p>Refresh after checking the sidecar version. This report has no verified timestamp.</p>
        )}
        {checked !== null && (
          <p>
            Last poll · {checked} checked · {retrying ?? 0} retrying
          </p>
        )}
        {age !== null && (
          <p className="text-xs text-muted-foreground">Heartbeat age at last poll · {age}s</p>
        )}
        {stalled.map(({ reason, total }) => (
          <p key={reason}>
            <strong>
              {total} {reason}
            </strong>{" "}
            · {nextStep[reason] ?? "Inspect the original worker and lead."}
          </p>
        ))}
      </div>
    </details>
  );
}
