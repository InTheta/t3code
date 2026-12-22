import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Metric from "effect/Metric";

const retries = Metric.counter("t3_writer_retries_total", {
  incremental: true,
  description: "Writer conflict retries scheduled in the outbox.",
});
const resolved = Metric.counter("t3_writer_waits_total", {
  incremental: true,
  description: "Writer waits by final disposition.",
});
const elapsed = Metric.timer("t3_writer_wait_duration", {
  description: "Time from the first writer conflict until release, interruption or failure.",
});

// Only correlate within this process. Never export a thread, run, provider message or prompt.
const starts = new Map<string, number>();
export const writerBlocked = Effect.fnUntraced(function* (id: string) {
  if (starts.has(id)) return;
  const now = yield* Clock.currentTimeMillis;
  if (starts.size >= 4096) starts.delete(starts.keys().next().value!);
  starts.set(id, now);
});
export const retryScheduled = Metric.update(retries, 1);
export const writerFinished = Effect.fnUntraced(function* (
  id: string,
  outcome: "released" | "cancelled" | "exhausted" | "failed",
) {
  const start = starts.get(id);
  if (start === undefined) return;
  starts.delete(id);
  const now = yield* Clock.currentTimeMillis;
  yield* Metric.update(Metric.withAttributes(resolved, [["outcome", outcome]]), 1);
  yield* Metric.update(
    Metric.withAttributes(elapsed, [["outcome", outcome]]),
    Duration.millis(Math.max(0, now - start)),
  );
});
