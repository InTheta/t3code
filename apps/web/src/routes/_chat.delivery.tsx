/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import {
  Link,
  createFileRoute,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";

import type { ReactNode } from "react";

import { SymphonyPanel, readSymphony } from "~/components/SymphonyPanel";
import { FleetBoard } from "~/components/FleetBoard";
import { InboxPanel } from "~/components/InboxPanel";
import { HandoffHealth } from "~/components/HandoffHealth";
import { ManagedRunEvidence } from "~/components/ManagedRunEvidence";
import { QualityPanel } from "~/components/QualityPanel";
import { SidecarSettings } from "~/components/SidecarSettings";
import { deliveryCiRun, parseDeliveryPullRequestUrl } from "~/lib/deliveryPullRequest";
import { fetchDeliverySidecar } from "~/lib/deliverySidecarFetch";
import { parseManagedRunId, readManagedRunResult } from "~/lib/managedRunDelivery";
import {
  readFleetOverview,
  readInbox,
  readProposals,
  readProvenance,
  readObserved,
  readQuality,
  readSidecarStatus,
  readSidecarConnection,
} from "~/lib/sidecarApi";
import {
  readPullRequestDelivery,
  type PullRequestDelivery,
} from "~/lib/pullRequestDeliveryEvidence";

interface Delivery {
  version: 1;
  ticket: string;
  owner: string;
  stage: string;
  pullRequest: { number: number; head: string; url: string };
  ci: { status: string; head?: string; url?: string };
  implementation: {
    patchSha: string;
    model: string;
    effort: string;
    reserved: number;
    metered: number | null;
  };
  qa: { verdict: string; threadId: string; traceId: string };
}

const views = [
  ["inbox", "Inbox"],
  ["fleet", "Fleet"],
  ["symphony", "Symphony"],
  ["evidence", "Run details"],
  ["quality", "Quality"],
  ["sidecar", "Storage & cleanup"],
] as const;
type DeliveryView = (typeof views)[number][0];

const validTicket = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const commitSha = /^[a-f0-9]{40}$/;

function readDeliveryShape(value: unknown, ticket: string): Delivery | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Delivery>;
  if (
    row.version !== 1 ||
    row.ticket !== ticket ||
    typeof row.owner !== "string" ||
    typeof row.stage !== "string" ||
    typeof row.pullRequest?.head !== "string" ||
    typeof row.pullRequest.head !== "string" ||
    !commitSha.test(row.pullRequest.head) ||
    typeof row.pullRequest.url !== "string" ||
    !/^https:\/\//.test(row.pullRequest.url) ||
    !Number.isInteger(row.pullRequest.number) ||
    typeof row.ci?.status !== "string" ||
    typeof row.implementation?.patchSha !== "string" ||
    !commitSha.test(row.implementation.patchSha) ||
    typeof row.implementation.model !== "string" ||
    typeof row.implementation.effort !== "string" ||
    !Number.isSafeInteger(row.implementation.reserved) ||
    (row.implementation.metered !== null && !Number.isSafeInteger(row.implementation.metered)) ||
    typeof row.qa?.verdict !== "string" ||
    typeof row.qa.threadId !== "string" ||
    typeof row.qa.traceId !== "string"
  )
    return null;
  return row as Delivery;
}

async function readDelivery(ticket: string, signal: AbortSignal): Promise<Delivery | null> {
  try {
    const response = await fetchDeliverySidecar(
      `/delivery-sidecar/v1/${encodeURIComponent(ticket)}`,
      signal,
    );
    return response.ok ? readDeliveryShape(await response.json(), ticket) : null;
  } catch {
    return null;
  }
}

function CiRunLink({ repository, runId }: { repository: string; runId?: number | undefined }) {
  const run = deliveryCiRun(repository, runId);
  if (!run) return null;
  if (!run.href) return ` · ${run.label}`;
  return (
    <>
      {" · "}
      <a className="underline" href={run.href} target="_blank" rel="noreferrer">
        {run.label}
      </a>
    </>
  );
}

function PullRequestEvidence({ delivery }: { delivery: PullRequestDelivery }) {
  const { pullRequest, candidate, qa, ci } = delivery;
  const run = parseManagedRunId(delivery.managedRunId);
  const fields: ReadonlyArray<readonly [string, ReactNode]> = [
    ["Current PR commit", pullRequest.head],
    ["Verified candidate", candidate ?? "No managed candidate"],
    ["QA reviewed commit", qa.head ?? "Unavailable"],
    ["Independent QA", qa.freshness === "stale" ? `${qa.status} (stale)` : qa.status],
    ["CI tested commit", ci.head ?? "Unavailable"],
    [
      "CI",
      <>
        {ci.head && ci.head !== pullRequest.head ? "stale" : ci.status}
        <CiRunLink repository={pullRequest.repository} runId={ci.runId} />
      </>,
    ],
    ...(delivery.previousCi && delivery.previousCi.head !== pullRequest.head
      ? ([
          ["Previous CI commit", delivery.previousCi.head],
          [
            "Previous CI",
            <>
              stale
              <CiRunLink repository={pullRequest.repository} runId={delivery.previousCi.runId} />
            </>,
          ],
        ] as const)
      : []),
  ];
  return (
    <article className="mt-4 max-w-2xl rounded-lg border p-4">
      <h2 className="font-medium">
        {pullRequest.repository} #{pullRequest.number}
      </h2>
      {run && (
        <Link className="mt-2 inline-block text-sm underline" to="/delivery" search={{ run }}>
          Open managed run
        </Link>
      )}
      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        {fields.map(([label, value]) => (
          <div className="contents" key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

const managedRunFailures = {
  forbidden: "T3 denied access to managed run evidence.",
  missing: "The sidecar has no record of this run in the configured workspace.",
  invalid: "The sidecar returned invalid evidence for this run.",
  unreachable: "T3 could not reach the managed run endpoint.",
};

function DeliveryPage() {
  const router = useRouter();
  const navigate = useNavigate({ from: Route.fullPath });
  const {
    ticket,
    pr,
    run,
    fleetTask,
    request,
    repository,
    view = ticket || run || pr ? "evidence" : "inbox",
  } = Route.useSearch();
  const {
    delivery,
    pullRequestDelivery,
    managedRun,
    fleet,
    symphony,
    sidecar,
    proposals,
    connection,
    inbox,
    quality,
    observed,
    provenance,
  } = Route.useLoaderData();
  const visibleCount = inbox?.items.filter((item) => !item.dismissed).length ?? 0;
  const source = connection.hosts.find(
    (host) => host.role === (connection.mode === "local" ? "local" : "fleet"),
  );
  const generated = inbox && Date.parse(inbox.generatedAt);
  const refreshed =
    typeof generated === "number" && Number.isFinite(generated) ? new Date(generated) : null;
  const loading = useRouterState({ select: (state) => state.isLoading });
  const ciStatus =
    delivery?.ci.status === "passed" && delivery.ci.head !== delivery.pullRequest.head
      ? "stale"
      : delivery?.ci.status;
  const fields = delivery
    ? [
        ["Owner", delivery.owner],
        ["Stage", delivery.stage],
        ["Model", [delivery.implementation.model, delivery.implementation.effort].join(" · ")],
        ["Reserved tokens", delivery.implementation.reserved.toLocaleString()],
        ["Observed usage", delivery.implementation.metered?.toLocaleString() ?? "Unknown"],
        ["Reviewed patch", delivery.implementation.patchSha],
        ["Independent QA", delivery.qa.verdict],
        ["QA thread", delivery.qa.threadId],
        ["Langfuse trace", delivery.qa.traceId],
        ["Current PR commit", delivery.pullRequest.head],
        ["CI evidence commit", delivery.ci.head ?? "Unavailable"],
        ["CI", ciStatus],
      ]
    : [];

  return (
    <main className="min-h-0 min-w-0 flex-1 overflow-auto px-4 py-5 sm:px-7">
      <header className="grid max-w-5xl gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Delivery</h1>
          <div className="flex flex-wrap items-center gap-3">
            {refreshed && (
              <time dateTime={refreshed.toISOString()} className="text-xs text-muted-foreground">
                Inbox snapshot ·{" "}
                {refreshed.toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            )}
            <button
              type="button"
              className="rounded-md border bg-background px-3 py-1 text-sm hover:bg-muted disabled:opacity-60"
              disabled={loading}
              onClick={() => void router.invalidate()}
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-x-5 gap-y-1 text-xs">
          <details className="min-w-0">
            <summary className="cursor-pointer py-1 text-muted-foreground">
              <span className={connection.problem ? "font-medium text-warning" : "text-foreground"}>
                {connection.problem
                  ? "Check connection"
                  : connection.mode === "local"
                    ? "Local workspace"
                    : "Shared workspace"}
              </span>
              {source && <span className="wrap-anywhere"> · {source.name}</span>}
            </summary>
            <ul className="grid gap-1 py-2">
              {connection.hosts.map((host) => (
                <li key={host.role} className="wrap-anywhere">
                  {host.role === "local" ? "Local activity" : "Shared tasks"} · {host.name} ·{" "}
                  <code>{host.build ?? "Unknown build"}</code>
                </li>
              ))}
            </ul>
            <p className="max-w-md text-muted-foreground">
              {connection.mode === "hybrid"
                ? "The local watcher follows handoffs. Your team shares the remote inbox and task list."
                : connection.mode === "fleet"
                  ? "This workspace runs on a remote server."
                  : connection.mode === "local"
                    ? "This workspace uses the local sidecar."
                    : "The source could not be verified."}
            </p>
          </details>
          <HandoffHealth key={connection.mode ?? "unknown"} />
        </div>
        {connection.problem && (
          <p role="status" className="rounded-md border border-warning/40 px-3 py-2 text-sm">
            {connection.problem}
          </p>
        )}
        <nav className="flex flex-wrap gap-x-5 border-b text-sm" aria-label="Delivery views">
          {views.map(([id, label]) => (
            <Link
              key={id}
              to="/delivery"
              search={{ view: id }}
              aria-current={view === id ? "page" : undefined}
              className={`flex items-center gap-2 border-b-2 py-2 ${view === id ? "border-foreground font-semibold" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {label}
              {id === "inbox" && inbox && visibleCount > 0 && (
                <span className="rounded bg-muted px-1.5 text-xs tabular-nums">
                  {visibleCount}
                  {inbox.partial || inbox.truncated ? "+" : ""}
                </span>
              )}
            </Link>
          ))}
        </nav>
      </header>
      <div aria-busy={loading} inert={loading} className="min-w-0">
        {view === "inbox" && (
          <InboxPanel inbox={inbox} onRefresh={() => void router.invalidate()} />
        )}
        {view === "symphony" && (
          <SymphonyPanel
            key={JSON.stringify([repository, fleetTask, symphony])}
            snapshot={symphony}
            taskId={fleetTask}
            repository={repository}
          />
        )}
        {view === "fleet" && (
          <FleetBoard
            overview={fleet}
            inbox={inbox}
            focusTask={fleetTask}
            focusRequest={request}
            onRefresh={() => void router.invalidate()}
          />
        )}
        {view === "quality" && (
          <QualityPanel
            quality={quality}
            observed={observed}
            trace={provenance}
            onRefresh={() => void router.invalidate()}
          />
        )}
        {view === "sidecar" && (
          <SidecarSettings
            status={sidecar}
            proposals={proposals}
            onChanged={() => void router.invalidate()}
          />
        )}
      </div>
      {view === "evidence" && (
        <>
          <form
            className="mt-4 flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("ticket");
              if (typeof value === "string" && validTicket.test(value)) {
                void navigate({ search: { ticket: value } });
              }
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Ticket
              <input
                key={ticket}
                className="rounded-md border bg-transparent px-3 py-1"
                defaultValue={ticket}
                maxLength={64}
                name="ticket"
                pattern="[A-Za-z0-9][A-Za-z0-9_\-]{0,63}"
                required
              />
            </label>
            <button className="rounded-md border px-3 py-1 text-sm" type="submit">
              Open ticket
            </button>
          </form>
          <form
            className="mt-4 flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("pr");
              if (typeof value === "string" && parseDeliveryPullRequestUrl(value)) {
                void navigate({ search: { pr: value.trim() } });
              } else {
                const field = event.currentTarget.elements.namedItem("pr");
                if (field instanceof HTMLInputElement) {
                  field.setCustomValidity("Enter a GitHub pull request URL.");
                  field.reportValidity();
                }
              }
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Pull request URL
              <input
                key={pr}
                className="rounded-md border bg-transparent px-3 py-1"
                defaultValue={pr}
                name="pr"
                type="url"
                required
                onInput={(event) => event.currentTarget.setCustomValidity("")}
              />
            </label>
            <button className="rounded-md border px-3 py-1 text-sm" type="submit">
              Open Delivery
            </button>
          </form>
          <form
            className="mt-4 flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = parseManagedRunId(new FormData(event.currentTarget).get("run"));
              if (value) {
                void navigate({ search: { run: value } });
              } else {
                const field = event.currentTarget.elements.namedItem("run");
                if (field instanceof HTMLInputElement) {
                  field.setCustomValidity("Enter a managed run UUID.");
                  field.reportValidity();
                }
              }
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Managed run ID
              <input
                key={run}
                className="rounded-md border bg-transparent px-3 py-1"
                defaultValue={run}
                name="run"
                required
                onInput={(event) => event.currentTarget.setCustomValidity("")}
              />
            </label>
            <button className="rounded-md border px-3 py-1 text-sm" type="submit">
              Open managed run
            </button>
          </form>
          {run && (loading || managedRun?.failure) && (
            <p className="mt-4 text-sm" role="status">
              {loading
                ? "Reading managed run…"
                : managedRun?.failure?.kind === "http"
                  ? `The managed run endpoint returned HTTP ${managedRun.failure.status}.`
                  : managedRun?.failure && managedRunFailures[managedRun.failure.kind]}
            </p>
          )}
          {managedRun?.run && !loading && <ManagedRunEvidence run={managedRun.run} />}
          {!run && pr && (loading || !pullRequestDelivery) && (
            <p className="mt-4 text-sm" role="status">
              {loading
                ? "Reading pull request evidence…"
                : "Pull request evidence unavailable. Check GitHub access and the sidecar connection."}
            </p>
          )}
          {pullRequestDelivery && !loading && (
            <PullRequestEvidence delivery={pullRequestDelivery} />
          )}
          {!run && ticket && (loading || !delivery) && (
            <p className="mt-4 text-sm" role="status">
              {loading ? "Reading delivery evidence…" : "Delivery sidecar unavailable."}
            </p>
          )}
          {delivery && !loading && (
            <article className="mt-4 max-w-2xl rounded-lg border p-4">
              <h2 className="font-medium">
                {delivery.ticket} ·{" "}
                <a
                  className="underline"
                  href={delivery.pullRequest.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  PR #{delivery.pullRequest.number}
                </a>
              </h2>
              <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
                {fields.map(([label, value]) => (
                  <div className="contents" key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="break-all">{value}</dd>
                  </div>
                ))}
              </dl>
            </article>
          )}
        </>
      )}
    </main>
  );
}

export const Route = createFileRoute("/_chat/delivery")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    ticket?: string | undefined;
    pr?: string | undefined;
    run?: string | undefined;
    trace?: string | undefined;
    view?: DeliveryView | undefined;
    fleetTask?: string | undefined;
    request?: string | undefined;
    repository?: string | undefined;
  } => ({
    repository:
      typeof search.repository === "string" &&
      /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(search.repository)
        ? search.repository
        : undefined,
    view: views.find(([id]) => id === search.view)?.[0],
    fleetTask:
      typeof search.fleetTask === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/.test(search.fleetTask)
        ? search.fleetTask
        : undefined,
    request:
      typeof search.request === "string" && /^[a-f0-9]{16}$/.test(search.request)
        ? search.request
        : undefined,
    ticket:
      typeof search.ticket === "string" && validTicket.test(search.ticket)
        ? search.ticket
        : undefined,
    pr:
      typeof search.pr === "string" && parseDeliveryPullRequestUrl(search.pr)
        ? search.pr
        : undefined,
    run: parseManagedRunId(search.run),
    trace: parseManagedRunId(search.trace),
  }),
  loaderDeps: ({ search }) => ({
    ticket: search.ticket,
    pr: search.pr,
    run: search.run,
    trace: search.trace,
    view: search.view,
  }),
  loader: async ({ abortController, deps }) => {
    const signal = AbortSignal.any([abortController.signal, AbortSignal.timeout(20000)]);
    const [
      delivery,
      pullRequestDelivery,
      managedRun,
      fleet,
      symphony,
      sidecar,
      proposals,
      connection,
      inbox,
      quality,
      observed,
      provenance,
    ] = await Promise.all([
      !deps.run && !deps.pr && deps.ticket ? readDelivery(deps.ticket, signal) : null,
      !deps.run && deps.pr ? readPullRequestDelivery(deps.pr, signal) : null,
      deps.run ? readManagedRunResult(deps.run, signal) : null,
      deps.view === "fleet" ? readFleetOverview(signal) : null,
      deps.view === "symphony" ? readSymphony(signal) : null,
      deps.view === "sidecar" ? readSidecarStatus(signal) : null,
      deps.view === "sidecar" ? readProposals(signal) : null,
      readSidecarConnection(signal),
      readInbox(signal),
      deps.view === "quality" ? readQuality(signal) : null,
      deps.view === "quality" ? readObserved(signal) : null,
      deps.view === "quality" && deps.trace ? readProvenance(deps.trace, signal) : null,
    ]);
    return {
      delivery,
      pullRequestDelivery,
      managedRun,
      fleet,
      symphony,
      sidecar,
      proposals,
      connection,
      inbox,
      quality,
      observed,
      provenance,
    };
  },
  component: DeliveryPage,
});
