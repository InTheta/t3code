/* oxlint-disable t3code/no-untranslated-copy -- private operator controls */
import { PickupMonitor, usePickupMonitor, type Cadence } from "./PickupMonitor";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { SymphonyRules, type Rules, type Update } from "./SymphonyRules";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { fetchDeliverySidecar, sendDeliverySidecar } from "~/lib/deliverySidecarFetch";

type Defaults = { route: "check" | "symphony"; slots: number };
type Snapshot = {
  monitor?: Cadence;
  policy?: Rules;
  overrides?: Record<string, Partial<Rules>>;
  policyLog?: Array<{ at: number; mode: string; project: string; task: string; reason: string }>;
  warnings?: string[];
  notifications?: string[];
  projects: string[];
  tracker: string;
  revision: string;
  native: number;
  team: number;
  defaults: Record<string, Defaults>;
  busy?: number;
  blockers: string[];
  task?: string;
  project?: string;
  commit?: string;
  owner?: string;
  phase?: string;
  ticket?: string;
  queued?: boolean;
  pickup?: string;
  recent?: Array<{ task: string; project: string; requestedAt: number }>;
  ready?: number;
  projectReady?: number;
};
const endpoint = "/delivery-sidecar/v1/sidecar/symphony";
const initial: Defaults = { route: "check", slots: 1 };
function parse(value: unknown): Snapshot | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Partial<Snapshot>;
  return Array.isArray(data.projects) &&
    data.projects.every((p) => typeof p === "string") &&
    Array.isArray(data.blockers) &&
    data.blockers.every((p) => typeof p === "string") &&
    typeof data.tracker === "string" &&
    typeof data.revision === "string" &&
    typeof data.native === "number" &&
    typeof data.team === "number" &&
    data.defaults &&
    typeof data.defaults === "object"
    ? (data as Snapshot)
    : null;
}
export async function readSymphony(signal: AbortSignal) {
  try {
    const response = await fetchDeliverySidecar(endpoint, signal);
    return response.ok ? parse(await response.json()) : null;
  } catch {
    return null;
  }
}
const field = "h-9 w-full rounded-md border bg-background px-3 text-sm";
const label = "grid gap-1.5 text-sm font-medium";
export function SymphonyPanel({
  snapshot,
  taskId,
  repository,
}: {
  snapshot: Snapshot | null;
  taskId?: string | undefined;
  repository?: string | undefined;
}) {
  const [data, setData] = useState(snapshot);
  const [project, setProject] = useState(repository ?? "");
  const [task, setTask] = useState(taskId ?? "");
  const [team, setTeam] = useState(String(snapshot?.team ?? 1));
  const [slots, setSlots] = useState(String(snapshot?.defaults[project]?.slots ?? 1));
  const [route, setRoute] = useState<Defaults["route"]>(
    snapshot?.defaults[project]?.route ?? "check",
  );
  const [prepare, setPrepare] = useState(route === "symphony");
  const [result, setResult] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState("");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const { report, offline } = usePickupMonitor(!!data?.monitor);
  if (!data)
    return (
      <div className="rounded-lg border p-5">
        <h2 className="font-semibold">Symphony unavailable</h2>
        <p className="mt-2 text-sm">
          Connect a fleet host running Symphony, then refresh Delivery. Direct T3 chats remain
          available.
        </p>
      </div>
    );
  const defaults = data.defaults[project] ?? initial;
  const valid = data.projects.includes(project);
  const dirty =
    Number(team) !== data.team || Number(slots) !== defaults.slots || route !== defaults.route;
  const validLimits = [team, slots].every((v) => /^[1-9][0-9]?$/.test(v) && Number(v) <= 32);
  const observed = report?.rows.find((row) => row.task === task && row.project === project);
  const taskOk = /^GH-[1-9][0-9]{0,8}$/.test(task);
  const limit = Math.min(data.native, data.team, defaults.slots);
  function reset() {
    setResult(null);
    setMessage("");
  }
  function choose(selected: string) {
    if (!data) return;
    setProject(selected);
    reset();
    setTeam(String(data.team));
    const d = data.defaults[selected] ?? initial;
    setRoute(d.route);
    setSlots(String(d.slots));
    setPrepare(d.route === "symphony");
  }
  function act(action: "check" | "run" | "save", update?: Update) {
    return submit(action, update).finally(() => setPending(""));
  }
  async function submit(action: "check" | "run" | "save", update?: Update) {
    if (!data || pending || (action === "run" && (!prepare || !result?.ticket))) return;
    const body = update
      ? { action, project, revision: data.revision, ...update }
      : action === "save"
        ? {
            action,
            project,
            revision: data.revision,
            team: Number(team),
            slots: Number(slots),
            route,
          }
        : { action, project, task, ticket: action === "run" ? result?.ticket : undefined };
    setPending(action);
    reset();
    try {
      const response = await sendDeliverySidecar(
        endpoint,
        JSON.stringify(body),
        AbortSignal.timeout(18000),
      );
      const value: unknown = await response.json();
      const next = parse(value);
      if (!response.ok || !next) {
        setMessage(
          value && typeof value === "object" && "error" in value && typeof value.error === "string"
            ? value.error
            : "Could not confirm the result. Refresh and check the tracker.",
        );
        return;
      }
      if (action === "save") {
        setData(next);
        setEditing(false);
        setPrepare(route === "symphony");
        setMessage(
          update
            ? update.scope === "team"
              ? "Team policy saved."
              : "Project policy saved."
            : "Saved for the team. Existing runs keep their slots.",
        );
      } else if (next.task === task && next.project === project) {
        if (next.revision !== data.revision) {
          setMessage("Settings changed. Refresh before continuing.");
          return;
        }
        if (next.recent) setData({ ...data, recent: next.recent, policyLog: next.policyLog ?? [] });
        setResult(next);
      } else setMessage("The response was for another task. Refresh before continuing.");
    } catch {
      setMessage(
        "No confirmed result. Check admission again to recover the original request before retrying.",
      );
    }
  }
  return (
    <section className="mx-auto grid max-w-4xl gap-4">
      <header>
        <h2 className="text-lg font-semibold">Run with Symphony</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Queue an admitted task for a native worker. The tracker controls readiness. Release
          approvals stay separate.
        </p>
      </header>
      <div className="grid grid-cols-3 divide-x rounded-lg border bg-muted/20 text-sm">
        {[
          ["Native limit", data.native],
          ["Running or retrying", result?.busy ?? data.busy ?? "Unknown"],
          ["Project limit", valid ? limit : "Select project"],
        ].map(([name, n]) => (
          <div key={name} className="min-w-0 p-3">
            <div className="text-muted-foreground">{name}</div>
            <strong className="text-xl tabular-nums">{n}</strong>
          </div>
        ))}
      </div>
      {data.monitor && (
        <PickupMonitor monitor={data.monitor} project={project} offline={offline} report={report} />
      )}
      <fieldset disabled={!!pending} className="grid min-w-0 gap-4">
        <fieldset disabled={editing} className="grid min-w-0 gap-4">
          {data.recent && data.recent.length > 0 && (
            <details className="rounded-lg border p-3 text-sm">
              <summary className="cursor-pointer font-medium">
                Recent Symphony requests · {data.recent.length}
              </summary>
              <p className="mt-2 text-muted-foreground">
                Select a request and check its current status. This never starts a second worker.
              </p>
              <div className="mt-2 divide-y">
                {data.recent.map((row) => (
                  <button
                    key={row.task}
                    type="button"
                    disabled={dirty}
                    className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left hover:underline"
                    onClick={() => {
                      choose(row.project);
                      setTask(row.task);
                    }}
                  >
                    <span>
                      {row.task} · {row.project}
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(row.requestedAt).toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </details>
          )}
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className={label}>
              Coding project
              <select
                className={field}
                value={project}
                onChange={(e) => {
                  choose(e.target.value);
                }}
              >
                <option value="">Select a repository</option>
                {!valid && project && <option value={project}>{project}</option>}
                {data.projects.map((p) => (
                  <option value={p} key={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Symphony tracker task
              <Input
                value={task}
                placeholder="GH-123"
                onChange={(e) => {
                  const text = e.target.value.trim();
                  const issue =
                    /^https:\/\/github\.com\/([^/]+\/[^/]+)\/issues\/([1-9]\d{0,8})\/?(?:[?#].*)?$/iu.exec(
                      text,
                    );
                  const number =
                    issue?.[1]?.toLowerCase() === data.tracker.toLowerCase()
                      ? issue?.[2]
                      : /^#?([1-9]\d{0,8})$/u.exec(text)?.[1];
                  setTask(number ? "GH-" + number : text.toUpperCase());
                  reset();
                }}
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={prepare}
              onChange={(e) => {
                setPrepare(e.target.checked);
                reset();
              }}
            />
            Prepare a Symphony launch after checking this task
          </label>
          <div className="rounded-lg border p-3 text-sm" aria-live="polite">
            <strong>
              {!valid
                ? "Select an admitted project"
                : !taskOk
                  ? "Identify the tracker issue"
                  : result?.queued || result?.pickup
                    ? "Follow the existing request"
                    : result?.blockers.length
                      ? "Resolve the checks below"
                      : result?.ticket
                        ? "Review the exact candidate"
                        : "Ready to check admission"}
            </strong>
            <p className="text-muted-foreground">
              {task && !taskOk
                ? "Use a number, GH-123, or an issue URL from " + data.tracker + "."
                : "Project limit " +
                  limit +
                  " · Team limit " +
                  Math.min(data.native, data.team) +
                  " · " +
                  (data.busy ?? 0) +
                  " busy. Checking never starts a worker."}
            </p>
            {valid && taskOk && !prepare && !result?.queued && !result?.pickup ? (
              <Button
                disabled={dirty || editing}
                onClick={() => {
                  setPrepare(true);
                  void act("check");
                }}
              >
                Preview Symphony launch
              </Button>
            ) : null}
          </div>
          {project && !valid && (
            <p role="alert">
              This repository is outside the current profile. Ask the operator to review source
              admission.
            </p>
          )}
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              Project defaults &amp; team capacity · {data.team} team slots
            </summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className={label}>
                Project launch default
                <select
                  className={field}
                  value={route}
                  onChange={(e) => {
                    setRoute(e.target.value === "check" ? "check" : "symphony");
                    reset();
                  }}
                >
                  <option value="check">Check only</option>
                  <option value="symphony">Symphony after review</option>
                </select>
              </label>
              <label className={label}>
                Project slots
                <Input
                  type="number"
                  min={1}
                  max={32}
                  value={slots}
                  onChange={(e) => {
                    setSlots(e.target.value);
                    reset();
                  }}
                />
              </label>
              <label className={label}>
                Team slots across projects
                <Input
                  type="number"
                  min={1}
                  max={32}
                  value={team}
                  onChange={(e) => {
                    setTeam(e.target.value);
                    reset();
                  }}
                />
              </label>
            </div>
            <p className="my-3 text-muted-foreground">
              These limits apply to new T3 admissions. Project defaults apply here and when opening
              a Fleet task. The lowest limit wins.{" "}
              {validLimits
                ? "After saving, this project can use up to " +
                  Math.min(Number(team), Number(slots), data.native) +
                  " concurrent workers."
                : "Use whole numbers from 1 to 32."}{" "}
              Raising the native limit requires a reviewed host profile.
            </p>
            <Button
              size="sm"
              disabled={!valid || !dirty || !validLimits}
              onClick={() => void act("save")}
            >
              Save defaults
            </Button>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={dirty || !valid || !taskOk} onClick={() => void act("check")}>
              {pending === "check"
                ? "Checking…"
                : result?.pickup ||
                    data.recent?.some((row) => row.task === task && row.project === project)
                  ? "Check pickup"
                  : "Check admission"}
            </Button>
            <span className="text-sm text-muted-foreground">
              {dirty ? "Save your changes first." : data.tracker}
            </span>
          </div>
        </fieldset>
        {editing && (
          <p role="status" className="text-sm">
            Save or discard your policy edits to continue.
          </p>
        )}
        {data.policy && (
          <SymphonyRules
            onDraft={(value) => {
              setEditing(value);
              reset();
            }}
            key={data.revision + project}
            monitor={data.monitor}
            policy={data.policy}
            project={valid ? project : ""}
            overrides={data.overrides?.[project] ?? {}}
            locked={dirty}
            save={(update) => void act("save", update)}
          />
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {result?.warnings?.map((reason) => (
          <p key={reason} role="status" className="border-l-2 border-warning px-3 text-sm">
            Warning · {reason}
          </p>
        ))}
        {result?.notifications?.map((reason) => (
          <p key={reason} role="status" className="border-l-2 border-primary px-3 text-sm">
            Team inbox · {reason}
          </p>
        ))}
        {(result ?? data).blockers.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-warning/50 bg-warning/5 p-4 text-sm"
          >
            <strong>Admission blocked</strong>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {(result ?? data).blockers.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        {result && (
          <article className="grid gap-3 rounded-lg border p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {task} · {project}
              </strong>
              <a
                className="underline"
                href={"https://github.com/" + data.tracker + "/issues/" + task.slice(3)}
                target="_blank"
                rel="noreferrer"
              >
                Open tracker issue
              </a>
            </div>
            {result.commit && (
              <div className="break-all">
                Owner · {result.owner}
                <br />
                Stage · {result.phase}
                <br />
                Commit · <code>{result.commit}</code>
              </div>
            )}
            {result.ready !== undefined && (
              <span>
                Slots in use or reserved · {result.ready} across the team, {result.projectReady} for
                this project
              </span>
            )}
            {result.queued || result.pickup ? (
              <p role="status">
                {observed && !offline && !report?.stale
                  ? observed.detail
                  : (result.pickup ??
                    "Marked ready. See background pickup for the latest check.")}{" "}
                <Link
                  className="underline"
                  to="/delivery"
                  search={{ view: "fleet", fleetTask: task }}
                >
                  Follow in Fleet
                </Link>
              </p>
            ) : (
              result.ticket &&
              result.blockers.length === 0 && (
                <div>
                  {prepare ? (
                    <Launch onClick={() => void act("run")} />
                  ) : (
                    <p role="status">
                      Eligible. Check only is selected. Enable launch preparation above and check
                      again to run.
                    </p>
                  )}
                </div>
              )
            )}
          </article>
        )}
        {pending === "run" && <p role="status">Requesting readiness…</p>}
      </fieldset>
      {!!data.policyLog?.length && (
        <details className="rounded-lg border px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">Recent policy matches</summary>
          <ul className="divide-y">
            {data.policyLog.map((row) => (
              <li key={[row.at, row.project, row.task, row.reason].join("/")} className="py-2">
                <div className="text-xs text-muted-foreground">
                  {new Date(row.at * 1000).toLocaleString()} · {row.project} · {row.task} ·{" "}
                  {row.mode}
                </div>
                {row.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
function Launch({ onClick }: { onClick: () => void }) {
  return (
    <div className="mt-2 grid justify-items-start gap-2">
      <p>This moves the pending issue to ready and allows a worker to start.</p>
      <Button onClick={onClick}>Run with Symphony</Button>
    </div>
  );
}
