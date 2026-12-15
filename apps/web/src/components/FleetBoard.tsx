/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { CardAction } from "~/components/InboxPanel";
import { FlowDiagram } from "~/components/FlowDiagram";
import {
  FLEET_STATES,
  buildPipelineFlow,
  buildTaskFlow,
  buildTrackFlow,
  phaseLabels,
  stateLabels,
  staleLabels,
  type FleetState,
  type FleetTask,
  type FleetTrack,
} from "~/lib/fleetFlow";
import {
  decideRequest,
  formatAge,
  inboxSearch,
  inboxRequestId,
  type InboxItem,
  updateFleetTrack,
  type FleetOverview,
  type Inbox,
} from "~/lib/sidecarApi";

const badge: Record<FleetState, string> = {
  running: "border-info text-info",
  "in-review": "border-info text-info",
  draft: "border-border text-muted-foreground",
  merged: "border-success text-success",
  closed: "border-destructive text-destructive",
  "awaiting-publication": "border-warning text-warning",
  validated: "border-success text-success",
  idle: "border-border text-muted-foreground",
  new: "border-border",
};
const PAGE = 60;

const groups = [
  ["person", "Waiting for a person"],
  ["check", "Needs a check"],
  ["active", "In progress"],
  ["waiting", "Queued or waiting"],
  ["finished", "Finished"],
] as const;
type Group = (typeof groups)[number][0];

function groupOf(task: FleetTask): Group {
  const track = task.track;
  if (
    track?.openRequests.length ||
    track?.phase === "waiting-human" ||
    track?.waitingOn?.kind === "human"
  )
    return "person";
  if (track) {
    if (track.phase === "blocked") return "check";
    if (track.phase === "done") return "finished";
    return track.phase === "running" && !track.waitingOn ? "active" : "waiting";
  }
  if (task.state === "closed" || task.state === "merged" || task.state === "validated")
    return "finished";
  if (
    task.stale.length ||
    task.state === "idle" ||
    task.state === "awaiting-publication" ||
    failedChecks(task)
  )
    return "check";
  return task.state === "new" ? "waiting" : "active";
}

function failedChecks(task: FleetTask) {
  const ci = task.statuses?.ci;
  return (
    ci?.exactHead === true &&
    (ci.failedSteps.length > 0 || ["failure", "failed", "fail"].includes(ci.state))
  );
}

function nextStep(task: FleetTask, focusRequest?: string) {
  const track = task.track;
  if (track) {
    const request = focusRequest
      ? track.openRequests.find((item) => item.id === focusRequest)
      : track.openRequests[0];
    if (request)
      return `${request.grantor} · ${request.action}${!focusRequest && track.openRequests.length > 1 ? " (+" + (track.openRequests.length - 1) + " more)" : ""}`;
    if (focusRequest) return null;
    if (track.waitingOn) return `Waiting for ${track.waitingOn.who} · ${track.waitingOn.action}`;
    if (track.phase === "blocked")
      return track.doing || "Ask the owner what is blocking this task.";
    return track.doing || track.statusLine;
  }
  if (task.stale.includes("head-moved"))
    return "The pull request changed. Verify the latest commit before relying on earlier checks.";
  if (groupOf(task) === "finished")
    return task.stale.includes("leftovers")
      ? "Workspace or snapshots remain. Review them before cleanup."
      : null;
  if (failedChecks(task))
    return "Checks failed on the latest recorded commit. Review the failures below.";
  if (task.state === "awaiting-publication")
    return "Validation passed. Check whether a pull request should be published.";
  if (task.stale.includes("idle") || task.state === "idle")
    return "No recent activity. Check whether this task still needs work.";
  if (task.state === "in-review")
    return "Open the pull request to check reviews and required changes.";
  return null;
}

function ageOf(stamp: string | null): string {
  if (!stamp) return "never";
  const time = Date.parse(stamp);
  return Number.isNaN(time)
    ? "unknown"
    : formatAge(Math.max(0, Math.round((Date.now() - time) / 1000)));
}

function ciText(statuses: NonNullable<FleetTask["statuses"]>): string {
  const ci = statuses.ci;
  if (ci.state === "not-recorded") return "Not recorded for this task";
  const head = ci.head ? ` on ${ci.head.slice(0, 10)}` : "";
  const by = ci.source === "sidecar-checks" ? `, run by the sidecar ${ageOf(ci.checkedAt)}` : "";
  const failed = ci.failedSteps.length > 0 ? `; failed: ${ci.failedSteps.join(", ")}` : "";
  if (ci.exactHead === true) return `${ci.state}${head} (matches the PR head${by})${failed}`;
  if (ci.exactHead === false) return `${ci.state}${head} (NOT the PR head, so it does not count)`;
  return `${ci.state}${head} (head match unknown)`;
}

function ScopePanel({ overview }: { overview: FleetOverview }) {
  const scope = overview.scope;
  if (!scope) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        This update has no information about repository coverage or the last GitHub check.
      </p>
    );
  }
  const github = scope.github;
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        Data sources · {scope.repositories.length} repositories · GitHub checked{" "}
        {github.lastCheckedAt ? ageOf(github.lastCheckedAt) : "never"}
      </summary>
      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1">
        <dt className="text-muted-foreground">Snapshot built</dt>
        <dd>{overview.generatedAt || "Unknown"}</dd>
        <dt className="text-muted-foreground">Tasks covered</dt>
        <dd>
          {scope.tasksShown.toLocaleString()} of {scope.tasksOnDisk.toLocaleString()} on disk
          {scope.tasksTruncated && " (the list is cut off; older tasks are not shown)"}
        </dd>
        <dt className="text-muted-foreground">GitHub last checked</dt>
        <dd>
          {github.lastCheckedAt
            ? `${github.lastCheckedAt} (${ageOf(github.lastCheckedAt)})`
            : "Never. Pull request states are unknown."}
          {github.oldestOpenCheckAt &&
            ` · oldest open pull request check ${ageOf(github.oldestOpenCheckAt)}`}
          {!github.queriedThisRun && " · not queried on the latest run"}
        </dd>
        <dt className="text-muted-foreground">Not covered</dt>
        <dd>
          Check and deployment results come from saved reports. The deployment source is{" "}
          {scope.sources.deployment ?? "not recorded"}.
        </dd>
        <dt className="text-muted-foreground">Repositories</dt>
        <dd className="grid gap-1">
          {scope.repositories.map((item) => (
            <span key={item.repository}>
              <span className="font-mono">{item.repository}</span> · {item.tasks.toLocaleString()}{" "}
              tasks · {item.withPullRequest.toLocaleString()} with a pull request
              {item.pullRequestUnknown > 0 && ` (${item.pullRequestUnknown} state unknown)`}
            </span>
          ))}
        </dd>
      </dl>
    </details>
  );
}

function matches(
  task: FleetTask,
  states: ReadonlySet<string>,
  flag: string,
  text: string,
  phase: string,
): boolean {
  if (states.size > 0 && ((task.track && !task.hasRepositoryTask) || !states.has(task.state)))
    return false;
  if (flag === "any-stale" ? task.stale.length === 0 : flag !== "" && !task.stale.includes(flag))
    return false;
  if (
    phase === "requests" ? !task.track?.openRequests.length : phase && task.track?.phase !== phase
  )
    return false;
  const needle = text.trim().toLowerCase();
  return (
    needle === "" ||
    (task.track?.owner ?? "").toLowerCase().includes(needle) ||
    (task.track?.waitingOn?.who ?? "").toLowerCase().includes(needle) ||
    task.track?.openRequests.some((request) =>
      [request.grantor, request.action, request.id].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    ) ||
    (task.track?.doing ?? "").toLowerCase().includes(needle) ||
    task.task.toLowerCase().includes(needle) ||
    (task.title ?? "").toLowerCase().includes(needle) ||
    (task.publication?.branch ?? "").toLowerCase().includes(needle) ||
    (task.repository ?? "").toLowerCase().includes(needle)
  );
}

function pullRequestText(task: FleetTask): string {
  const pr = task.publication;
  if (!pr) return "No pull request";
  const state = pr.state === "open" ? (pr.draft ? "draft" : "open") : pr.state;
  return `#${pr.pr} ${state}`;
}

function TrackEditor({
  task,
  track,
  onRefresh,
}: {
  task: string;
  track: FleetTrack;
  onRefresh: () => void;
}) {
  const [owner, setOwner] = useState(track.owner ?? "");
  const [doing, setDoing] = useState(track.doing ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = {
    ...(owner !== (track.owner ?? "") ? { owner } : {}),
    ...(doing !== (track.doing ?? "") ? { doing } : {}),
  };
  return (
    <form
      className="mt-3 grid gap-2 rounded-md border p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || Object.keys(changes).length === 0) return;
        setBusy(true);
        setError(null);
        const result = await updateFleetTrack(task, changes, AbortSignal.timeout(15000));
        if (result.ok) onRefresh();
        else setError(result.message);
        setBusy(false);
      }}
    >
      <label className="grid gap-1">
        Owner
        <Input
          value={owner}
          disabled={busy}
          maxLength={80}
          onChange={(event) => setOwner(event.target.value)}
        />
      </label>
      <label className="grid gap-1">
        Current or next action
        <Input
          value={doing}
          disabled={busy}
          maxLength={280}
          onChange={(event) => setDoing(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || Object.keys(changes).length === 0}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
        {Object.keys(changes).length > 0 && (
          <Button
            type="button"
            disabled={busy}
            variant="outline"
            onClick={() => {
              setOwner(track.owner ?? "");
              setDoing(track.doing ?? "");
              setError(null);
            }}
          >
            Discard changes
          </Button>
        )}
      </div>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function TrackPanel({
  task,
  focusRequest,
  onRefresh,
}: {
  task: FleetTask;
  focusRequest?: string | undefined;
  onRefresh: () => void;
}) {
  const track = task.track;
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; decision: "resolve" | "dismiss" } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const targeted = useRef<HTMLDivElement>(null);
  const [openedAt] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Move DOM focus to the request selected by the Delivery link.
  useEffect(() => {
    if (focusRequest) targeted.current?.focus();
  }, [focusRequest]);
  if (!track) return null;
  const waiting = track.waitingOn;
  const requests = focusRequest
    ? track.openRequests.filter((request) => request.id === focusRequest)
    : track.openRequests;
  const decide = async (id: string, decision: "resolve" | "dismiss") => {
    if (busy) return;
    setBusy(id);
    setError(null);
    const result = await decideRequest(id, decision, AbortSignal.timeout(15000));
    setBusy(null);
    setConfirm(null);
    if (result.ok) onRefresh();
    else setError(result.message);
  };
  return (
    <div className="mt-3 grid gap-3">
      <div className="grid min-w-0 gap-2">
        {track.doing && (
          <p>
            <strong>Current work</strong> · {track.doing}
          </p>
        )}
        {!focusRequest &&
          requests.length === 0 &&
          (waiting?.kind === "human" || track.phase === "waiting-human" ? (
            <p>No request has been recorded. Ask the owner to create one.</p>
          ) : (
            track.phase === "blocked" && (
              <p>Ask the owner what needs to change before work can continue.</p>
            )
          ))}
        {focusRequest && requests.length === 0 && (
          <p role="status">This request is no longer open on {task.task}.</p>
        )}
        {focusRequest && track.openRequests.length > requests.length && (
          <Link
            className="underline"
            to="/delivery"
            search={{ view: "fleet", fleetTask: task.task }}
          >
            Show all requests for {task.task}
          </Link>
        )}
        {requests.map((request) => (
          <div
            className={`rounded-md border p-2 ${request.id === focusRequest ? "border-warning" : ""}`}
            key={request.id}
            ref={request.id === focusRequest ? targeted : undefined}
            tabIndex={request.id === focusRequest ? -1 : undefined}
          >
            <p>
              <strong>{request.grantor}</strong> · {request.action}
            </p>
            {request.deadline && (
              <div>
                <p className="text-muted-foreground">Deadline {request.deadline}</p>
                {Date.parse(request.deadline) < openedAt && (
                  <p className="text-warning">Deadline passed</p>
                )}
              </div>
            )}
            {confirm?.id === request.id ? (
              <div className="mt-2 grid gap-2">
                <p>
                  {confirm.decision === "resolve"
                    ? "Confirm only if the requested work is already done or permission was granted separately."
                    : "Close this request only if the work is no longer needed."}{" "}
                  This may let work continue. It does not grant approval.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void decide(request.id, confirm.decision)}
                  >
                    {busy
                      ? "Saving…"
                      : confirm.decision === "resolve"
                        ? "Confirm done"
                        : "Confirm closure"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => setConfirm(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirm({ id: request.id, decision: "resolve" })}
                >
                  Mark done
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => setConfirm({ id: request.id, decision: "dismiss" })}
                >
                  Close as unnecessary
                </Button>
              </div>
            )}
          </div>
        ))}
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
      <details>
        <summary className="cursor-pointer font-medium">Edit owner or next action</summary>
        <TrackEditor
          key={JSON.stringify([track.owner, track.doing])}
          task={task.task}
          track={track}
          onRefresh={onRefresh}
        />
      </details>
      <details className="min-w-0">
        <summary className="cursor-pointer text-muted-foreground">Progress and references</summary>
        <FlowDiagram flow={buildTrackFlow(task)} label={`${task.task} status`} />
        <dl className="grid grid-cols-1 sm:grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2">
          {track.threadIds.length > 0 && (
            <>
              <dt className="text-muted-foreground">Thread</dt>
              <dd className="break-all font-mono">{track.threadIds.join(", ")}</dd>
            </>
          )}
          {track.links.length > 0 && (
            <>
              <dt className="text-muted-foreground">Links</dt>
              <dd className="grid gap-1">
                {track.links.map((link) => (
                  <a
                    className="break-all underline"
                    href={link}
                    key={link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link}
                  </a>
                ))}
              </dd>
            </>
          )}
        </dl>
      </details>
    </div>
  );
}

function RepositoryDetails({ task }: { task: FleetTask }) {
  return (
    <>
      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1">
        <dt className="text-muted-foreground">Repository</dt>
        <dd>{task.repository ?? "Unknown"}</dd>
        {task.statuses && (
          <>
            <dt className="text-muted-foreground">Task status</dt>
            <dd>{stateLabels[task.state]}</dd>
            <dt className="text-muted-foreground">Pull request status</dt>
            <dd>
              {task.statuses.pullRequest
                ? `${pullRequestText(task)} · checked ${ageOf(task.statuses.pullRequest.checkedAt)}`
                : "No pull request"}
            </dd>
            <dt className="text-muted-foreground">Automated checks</dt>
            <dd>{ciText(task.statuses)}</dd>
            <dt className="text-muted-foreground">Deployment</dt>
            <dd>
              {task.statuses.deployment.state === "not-recorded"
                ? "Not recorded for this task"
                : `${task.statuses.deployment.state}${task.statuses.deployment.environment ? ` in ${task.statuses.deployment.environment}` : ""}${task.statuses.deployment.sha ? ` at ${task.statuses.deployment.sha.slice(0, 10)}` : ""}`}
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Pull request</dt>
        <dd>
          {task.publication?.url ? (
            <a className="underline" href={task.publication.url} target="_blank" rel="noreferrer">
              {pullRequestText(task)}
            </a>
          ) : (
            pullRequestText(task)
          )}
          {task.publication?.branch && (
            <span className="text-muted-foreground"> · {task.publication.branch}</span>
          )}
          {task.stale.includes("head-moved") &&
            " · the PR head is not the commit that was published"}
        </dd>
        <dt className="text-muted-foreground">Validated commit</dt>
        <dd className="break-all font-mono">{task.validated?.sha ?? "None"}</dd>
        <dt className="text-muted-foreground">Workspace</dt>
        <dd>
          {task.workspace.exists
            ? `Present, idle ${task.workspace.idleDays ?? "?"} days${task.workspace.stale ? " (stale)" : ""}`
            : "None"}
        </dd>
        <dt className="text-muted-foreground">Snapshots</dt>
        <dd>{task.snapshots.toLocaleString()}</dd>
        <dt className="text-muted-foreground">Last activity</dt>
        <dd>{task.lastActivity ?? "Unknown"}</dd>
        {task.stale.length > 0 && (
          <>
            <dt className="text-muted-foreground">Needs attention</dt>
            <dd>{task.stale.map((item) => staleLabels[item] ?? item).join(" · ")}</dd>
          </>
        )}
      </dl>
      <details className="mt-3 min-w-0">
        <summary className="cursor-pointer text-muted-foreground">Progress diagram</summary>
        <FlowDiagram flow={buildTaskFlow(task)} label={`${task.task} journey`} />
      </details>
    </>
  );
}

export function FleetBoard({
  overview,
  inbox,
  focusTask,
  focusRequest,
  onRefresh,
}: {
  overview: FleetOverview | null;
  inbox?: Inbox | null | undefined;
  focusTask?: string | undefined;
  focusRequest?: string | undefined;
  onRefresh: () => void;
}) {
  const [states, setStates] = useState<ReadonlySet<string>>(new Set());
  const [group, setGroup] = useState<Group | null>(null);
  const [phase, setPhase] = useState("");
  const [flag, setFlag] = useState("");
  const [text, setText] = useState("");
  const [shown, setShown] = useState(PAGE);

  if (overview === null) {
    return (
      <div className="mt-4 grid justify-items-start gap-2 text-sm">
        <p role="status">
          The task list is unavailable. Check the Delivery connection and try again.
        </p>
        <Button type="button" variant="outline" onClick={onRefresh}>
          Retry
        </Button>
      </div>
    );
  }

  const filtered = overview.tasks.filter((task) =>
    focusTask ? task.task === focusTask : matches(task, states, flag, text, phase),
  );
  const sections = groups.map(([key, title]) => ({
    key,
    title,
    tasks: filtered.filter((task) => groupOf(task) === key),
  }));
  const visible = sections.flatMap((section) =>
    !focusTask && group && section.key !== group ? [] : section.tasks,
  );
  const advancedCount = states.size + Number(Boolean(phase)) + Number(Boolean(flag));
  const alerts = new Map<string, InboxItem[]>();
  for (const item of inbox?.items ?? []) {
    const link = inboxSearch(item.link);
    const target = link?.view === "fleet" ? link.fleetTask : undefined;
    if (
      target &&
      item.cardToken &&
      (!focusTask || !focusRequest || inboxRequestId(item) === focusRequest)
    ) {
      const items = alerts.get(target) ?? [];
      items.push(item);
      alerts.set(target, items);
    }
  }
  const staleTotal = overview.tasks.filter((task) => task.stale.length > 0).length;
  const toggle = (state: string) => {
    const next = new Set(states);
    if (next.has(state)) next.delete(state);
    else next.add(state);
    setStates(next);
    setShown(PAGE);
  };

  return (
    <section
      className="mt-4 grid min-w-0 max-w-5xl grid-cols-1 gap-4 [overflow-wrap:anywhere]"
      aria-label="Fleet board"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="min-w-0">
          <h2 className="font-semibold">{focusTask ? "Task details" : "Tasks by status"}</h2>
          <p className="mt-1 text-muted-foreground">
            {overview.tasks.length.toLocaleString()} tasks ·{" "}
            {overview.ageSeconds === null
              ? "Update time unknown"
              : `Updated ${formatAge(overview.ageSeconds)}`}
            {!overview.summary.pullRequestStateKnown && " · Pull request status unverified"}
            {overview.scope?.tasksTruncated && " · Some older tasks are missing"}
          </p>
        </div>
        <Button variant="outline" type="button" onClick={onRefresh}>
          Refresh tasks
        </Button>
      </div>

      {focusTask && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>Task {focusTask}</span>
          <Link className="underline" to="/delivery" search={{ view: "fleet" }}>
            Show all tasks
          </Link>
        </div>
      )}
      {!focusTask && (
        <>
          <p className="text-sm text-muted-foreground">
            Open a task to see who can help, manage requests or check progress.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            <Button
              type="button"
              variant={!group ? "default" : "outline"}
              size="sm"
              aria-pressed={!group}
              onClick={() => {
                setGroup(null);
                setShown(PAGE);
              }}
            >
              All · {filtered.length}
            </Button>
            {sections
              .filter((section) => section.tasks.length || group === section.key)
              .map((section) => (
                <Button
                  key={section.key}
                  type="button"
                  size="sm"
                  variant={group === section.key ? "default" : "outline"}
                  aria-pressed={group === section.key}
                  onClick={() => {
                    setGroup(group === section.key ? null : section.key);
                    setShown(PAGE);
                  }}
                >
                  {section.title} · {section.tasks.length}
                </Button>
              ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <div className="min-w-0 flex-auto">
              <Input
                type="search"
                aria-label="Search tasks"
                value={text}
                placeholder="Search tasks, requests, people or repositories"
                onChange={(event) => {
                  setText(event.target.value);
                  setShown(PAGE);
                }}
              />
            </div>
            {(advancedCount > 0 || text || group) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStates(new Set());
                  setText("");
                  setFlag("");
                  setPhase("");
                  setGroup(null);
                  setShown(PAGE);
                }}
              >
                Clear filters
              </Button>
            )}
            <p className="text-muted-foreground" role="status">
              {Math.min(shown, visible.length)} of {visible.length} shown
            </p>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">
              More filters{advancedCount > 0 && ` · ${advancedCount} applied`}
            </summary>
            <div className="mt-3 grid min-w-0 grid-cols-1 gap-3">
              {overview.tasks.some((task) => !task.track || task.hasRepositoryTask) && (
                <>
                  <span className="font-medium">Repository tasks</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by state">
                    {FLEET_STATES.filter((state) => (overview.summary.byState[state] ?? 0) > 0).map(
                      (state) => (
                        <Button
                          key={state}
                          type="button"
                          size="sm"
                          aria-pressed={states.has(state)}
                          variant={states.has(state) ? "default" : "outline"}
                          onClick={() => {
                            setPhase("");
                            toggle(state);
                          }}
                        >
                          {stateLabels[state]} · {overview.summary.byState[state]}
                        </Button>
                      ),
                    )}
                  </div>
                </>
              )}
              {(phase || overview.tasks.some((task) => task.track)) && (
                <>
                  <span className="font-medium">Tracked work</span>
                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="group"
                    aria-label="Filter by track"
                  >
                    {Object.entries({ requests: "Open requests", ...phaseLabels }).map(
                      ([key, label]) => (
                        <Button
                          key={key}
                          type="button"
                          size="sm"
                          variant={phase === key ? "default" : "outline"}
                          aria-pressed={phase === key}
                          onClick={() => {
                            setStates(new Set());
                            setFlag("");
                            setPhase(phase === key ? "" : key);
                            setShown(PAGE);
                          }}
                        >
                          {label}
                        </Button>
                      ),
                    )}
                  </div>
                </>
              )}
              {staleTotal > 0 && (
                <div className="grid gap-2">
                  <span className="font-medium">Warnings</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by warning">
                    {Object.entries({ "any-stale": "Any warning", ...staleLabels }).map(
                      ([key, label]) => {
                        const count =
                          key === "any-stale" ? staleTotal : overview.summary.staleByFlag[key];
                        return count ? (
                          <Button
                            key={key}
                            type="button"
                            variant={flag === key ? "default" : "outline"}
                            size="sm-multiline"
                            aria-pressed={flag === key}
                            onClick={() => {
                              setPhase("");
                              setFlag(flag === key ? "" : key);
                              setShown(PAGE);
                            }}
                          >
                            {label} · {count}
                          </Button>
                        ) : null;
                      },
                    )}
                  </div>
                </div>
              )}
            </div>
          </details>
        </>
      )}
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground" role="status">
          {focusTask
            ? `${focusTask} is missing from the current Fleet overview. Refresh to check again.`
            : overview.tasks.length === 0
              ? "No tasks have been recorded yet."
              : "No tasks match. Try clearing your filters."}
        </p>
      ) : (
        <ul className="grid min-w-0 grid-cols-1 gap-2">
          {visible.slice(0, shown).map((task, index) => {
            const previous = visible[index - 1];
            const category = groupOf(task);
            const step = nextStep(task, focusTask ? focusRequest : undefined);
            const section = sections.find((item) => item.key === category);
            const activeAlerts =
              alerts.get(task.task)?.filter((item) => !item.dismissed).length ?? 0;
            return (
              <li className="min-w-0" key={task.task}>
                {!focusTask && (!previous || groupOf(previous) !== category) && (
                  <h3 className="mb-2 mt-3 text-sm font-semibold">
                    {section?.title} · {section?.tasks.length}
                  </h3>
                )}
                <details
                  open={focusTask === task.task || undefined}
                  className="min-w-0 rounded-lg border p-3 text-sm"
                >
                  <summary className="cursor-pointer rounded-sm focus-visible:outline-2">
                    <span className="font-medium">{task.title || task.task}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span
                        className={`rounded-full border px-2 py-0.5 ${task.track ? (category === "person" || category === "check" ? "border-warning text-warning" : "border-border") : badge[task.state]}`}
                      >
                        {task.track
                          ? (phaseLabels[task.track.phase] ?? task.track.phase)
                          : stateLabels[task.state]}
                      </span>
                      {task.title && task.title !== task.task && (
                        <span className="font-mono">{task.task}</span>
                      )}
                      {task.track ? (
                        <span>
                          {task.track.owner ? `Owner · ${task.track.owner}` : "Unassigned"}
                        </span>
                      ) : (
                        <>
                          {task.repository && <span>{task.repository}</span>}
                          {task.publication && <span>{pullRequestText(task)}</span>}
                        </>
                      )}
                      {task.lastActivity && <span>Updated {ageOf(task.lastActivity)}</span>}
                      {activeAlerts > 0 && (
                        <span className="text-warning">
                          {activeAlerts} {activeAlerts === 1 ? "alert" : "alerts"}
                        </span>
                      )}
                    </span>
                    {step && <span className="mt-2 block">{step}</span>}
                  </summary>
                  {/^GH-[1-9][0-9]*$/.test(task.task) &&
                    !focusRequest &&
                    (!task.track || task.hasRepositoryTask) && (
                      <Link
                        className="my-2 inline-flex rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
                        to="/delivery"
                        search={{
                          view: "symphony",
                          fleetTask: task.task,
                          repository: task.repository ?? undefined,
                        }}
                      >
                        Run with Symphony
                      </Link>
                    )}
                  {focusTask && focusRequest && !task.track && (
                    <p role="status">This request is no longer open on {task.task}.</p>
                  )}
                  {task.track ? (
                    <TrackPanel
                      task={task}
                      focusRequest={focusTask ? focusRequest : undefined}
                      onRefresh={onRefresh}
                    />
                  ) : null}
                  {alerts.get(task.task)?.map((item) => (
                    <div
                      className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border p-2"
                      key={item.id}
                    >
                      <div className="min-w-0 flex-auto">
                        <p>{item.title}</p>
                        <p className="text-muted-foreground">
                          {item.dismissed
                            ? "Ignored in the inbox."
                            : "Ignore hides this alert from the inbox."}{" "}
                          {inboxRequestId(item) && "The request stays open."}
                        </p>
                      </div>
                      <CardAction item={item} onRefresh={onRefresh} />
                    </div>
                  ))}
                  {(!task.track || task.hasRepositoryTask) && <RepositoryDetails task={task} />}
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {shown < visible.length && (
        <div>
          <Button variant="outline" type="button" onClick={() => setShown(shown + PAGE)}>
            Show {Math.min(PAGE, visible.length - shown)} more
          </Button>
        </div>
      )}
      {!focusTask && (
        <details className="min-w-0 text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            Repository coverage and progress
          </summary>
          <ScopePanel overview={overview} />
          <FlowDiagram
            flow={buildPipelineFlow(overview.summary.pipeline)}
            label="Where tasks are in the pipeline"
          />
        </details>
      )}
    </section>
  );
}
