/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { Link } from "@tanstack/react-router";
import { ChevronRight, Clock3, CornerDownRight, Inbox as InboxIcon } from "lucide-react";
import { Input } from "~/components/ui/input";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  decideRequest,
  inboxRequestId,
  inboxSearch,
  manageInboxCard,
  type Inbox,
  type InboxItem,
  type Severity,
} from "~/lib/sidecarApi";

const heading: Record<Severity, string> = {
  action: "Needs a decision",
  warning: "Review",
  info: "Updates",
};
const order = ["action", "warning", "info"] as const;
const colours = {
  action: "bg-warning",
  warning: "bg-info",
  info: "bg-muted-foreground",
};

export function CardAction({
  item,
  onRefresh,
  allowClose = false,
}: {
  item: InboxItem;
  onRefresh: () => void;
  allowClose?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = allowClose && !item.dismissed ? inboxRequestId(item) : null;
  const label = item.dismissed ? "Restore" : "Ignore";
  if (!request && !item.cardToken) return null;
  const apply = async (close: boolean) => {
    if (busy || (close && !request)) return;
    setBusy(true);
    setError(null);
    const signal = AbortSignal.timeout(15000);
    try {
      const result =
        close && request
          ? await decideRequest(request, "dismiss", signal)
          : await manageInboxCard(item, signal);
      if (result.ok) {
        setConfirming(false);
        onRefresh();
      } else setError(result.message);
    } catch {
      setError("Could not confirm the change. Refresh before trying again.");
    }
    setBusy(false);
  };
  return (
    <div className="grid min-w-0 max-w-sm gap-1">
      {confirming ? (
        <div className="grid gap-2 rounded-md border p-3">
          <p>
            Close this request for everyone? This can unblock the task without granting approval.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void apply(true)}
            >
              Close as unnecessary
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {item.cardToken && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={label + " · " + item.title}
              disabled={busy}
              onClick={() => void apply(false)}
            >
              {busy ? "Saving…" : label}
            </Button>
          )}
          {request && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={"Close request · " + item.title}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Close request…
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function displayTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Item({
  item,
  onRefresh,
  groupedByTask,
}: {
  item: InboxItem;
  onRefresh: () => void;
  groupedByTask: boolean;
}) {
  const search = inboxSearch(item.link);
  const task = search?.fleetTask || item.taskId || search?.ticket;
  const due = displayTime(item.deadline);
  const ignoredAt = displayTime(item.ignoredAt);
  const prefix = [task, item.taskId].find((id) => id && item.title.startsWith(id + ": "));
  const title = prefix ? item.title.slice(prefix.length + 2) : item.title;
  const reference = search?.request ? null : (item.requestId ?? inboxRequestId(item));
  const open = search?.request
    ? "Review request"
    : search?.fleetTask
      ? "Open task"
      : search?.view === "sidecar"
        ? "Open settings"
        : search?.run || search?.ticket
          ? "View run"
          : search?.view === "quality"
            ? "Open quality"
            : "Open fleet";
  return (
    <li className="flex min-w-0 flex-wrap items-start gap-x-5 gap-y-2 px-3 py-3 text-sm wrap-anywhere hover:bg-muted/20 @lg:px-4">
      <div className="grid min-w-0 flex-1 basis-96 gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <span className={"size-2 rounded-full " + colours[item.severity]} />
            {heading[item.severity]}
          </span>
          {task && !(groupedByTask && search?.fleetTask) && (
            <strong className="text-foreground">{task}</strong>
          )}
          {item.kind !== "needs-human" && (
            <span className="first-letter:uppercase">
              {item.kind === "ready-for-pr" ? "Ready for PR" : item.kind.replaceAll(/[-_]/g, " ")}
            </span>
          )}
          {(due || item.expired) && (
            <span
              className={
                "inline-flex items-center gap-1 font-medium tabular-nums " +
                (item.expired ? "text-destructive" : "text-foreground")
              }
            >
              <Clock3 aria-hidden className="size-3.5 text-warning" />
              {item.expired ? "Expired" : "Due"} {due}
            </span>
          )}
          {item.stale && <span className="font-medium text-warning">Outdated</span>}
        </div>
        <h3 className="font-semibold">{title}</h3>
        {item.nextAction && (
          <p className="flex max-w-prose items-start gap-1.5">
            <CornerDownRight aria-hidden className="mt-0.5 size-4 shrink-0 text-info" />
            <span>
              <span className="sr-only">Next step </span>
              {item.nextAction}
            </span>
          </p>
        )}
        {!item.nextAction && item.detail && (
          <p className="max-w-prose text-muted-foreground">{item.detail}</p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground empty:hidden">
          {item.owner && (
            <span>
              Action for <strong className="font-medium text-foreground">{item.owner}</strong>
            </span>
          )}
          {item.taskOwner && (
            <span>
              Task owner <strong className="font-medium text-foreground">{item.taskOwner}</strong>
            </span>
          )}
          {item.dismissed && (item.ignoredBy || ignoredAt) && (
            <span>
              Ignored{item.ignoredBy && " by " + item.ignoredBy}
              {ignoredAt && " on " + ignoredAt}
            </span>
          )}
        </div>
        {((item.nextAction && item.detail) || reference) && (
          <details className="text-muted-foreground">
            <summary className="w-fit cursor-pointer text-xs hover:text-foreground">
              Alert details
            </summary>
            {item.nextAction && <p className="mt-1 whitespace-pre-wrap">{item.detail}</p>}
            {reference && (
              <p>
                Request <code>{reference}</code>
              </p>
            )}
          </details>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-start gap-1">
        {search && search.view !== "inbox" && (
          <Link
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:text-xs"
            to="/delivery"
            search={search}
          >
            {open}
          </Link>
        )}
        <CardAction item={item} onRefresh={onRefresh} allowClose />
      </div>
    </li>
  );
}

function ClearOutdated({ items, onRefresh }: { items: InboxItem[]; onRefresh: () => void }) {
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const clear = async () => {
    setBusy(true);
    let failed = 0;
    for (const item of items) {
      try {
        if (!(await manageInboxCard(item, AbortSignal.timeout(8000))).ok) failed++;
      } catch {
        failed++;
      }
    }
    setBusy(false);
    setPending(false);
    if (failed)
      setMessage("Could not clear " + failed + ". Refresh and check the remaining alerts.");
    onRefresh();
  };
  return (
    <div className="text-sm">
      {pending ? (
        <div className="rounded-lg border p-3">
          <p>
            Move these outdated alerts to Ignored for everyone? All tasks and requests will remain
            open.
          </p>
          <ul className="my-2 max-h-40 list-inside list-disc overflow-auto text-muted-foreground">
            {items.map((item) => (
              <li className="wrap-anywhere" key={item.id}>
                {item.title}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => void clear()}>
              {busy ? "Clearing…" : "Move to Ignored"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setPending(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setPending(true)}>
          Clear outdated ({items.length})
        </Button>
      )}
      {message && <p role="alert">{message}</p>}
    </div>
  );
}

export function InboxPanel({ inbox, onRefresh }: { inbox: Inbox | null; onRefresh: () => void }) {
  const [ignored, setIgnored] = useState(false);
  const [priority, setPriority] = useState<Severity | null>(null);
  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState("task");
  if (!inbox)
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <p role="status">The sidecar inbox is unavailable. Check the connection above.</p>
        <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
          Retry
        </Button>
      </div>
    );
  const query = search.trim().toLowerCase();
  const ignoredCount = inbox.items.filter((item) => item.dismissed).length;
  const notified = inbox.channels.filter((channel) => channel !== "stdout");
  const matches = inbox.items.filter(
    (item) =>
      Boolean(item.dismissed) === ignored &&
      (!query ||
        [
          item.title,
          item.detail,
          item.kind.replaceAll(/[-_]/g, " "),
          item.id,
          item.taskId,
          item.owner,
          item.taskOwner,
          item.ignoredBy,
          item.threadId,
          item.requestId,
          item.nextAction,
          inboxSearch(item.link)?.fleetTask,
        ].some((value) => value?.toLowerCase().includes(query))),
  );
  const visible = matches.filter((item) => !priority || priority === item.severity);
  const outdated = visible.filter(
    (item) =>
      !item.dismissed &&
      item.cardToken &&
      item.stale &&
      item.severity !== "action" &&
      !inboxRequestId(item),
  );
  const tasks = new Set<string>();
  const grouped = new Map<string, InboxItem[]>();
  for (const severity of order) {
    for (const item of visible) {
      if (item.severity !== severity) continue;
      const task = inboxSearch(item.link)?.fleetTask;
      if (task) tasks.add(task);
      const key =
        groupBy === "task"
          ? (task ?? "Other alerts")
          : groupBy === "owner"
            ? item.owner || "Unassigned"
            : heading[severity];
      const group = grouped.get(key) ?? [];
      group.push(item);
      grouped.set(key, group);
    }
  }

  return (
    <section
      className="@container mt-4 grid min-w-0 max-w-5xl grid-cols-1 gap-3 text-sm wrap-anywhere"
      aria-label="Delivery inbox"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <InboxIcon className="size-5 text-info" aria-hidden />
          Team inbox
        </h2>
        <div role="group" aria-label="Alert visibility" className="flex flex-wrap gap-1">
          {[false, true].map((hidden) => (
            <Button
              key={String(hidden)}
              size="sm"
              variant={hidden === ignored ? "default" : "ghost"}
              type="button"
              aria-pressed={hidden === ignored}
              onClick={() => {
                if (ignored === hidden) return;
                setIgnored(hidden);
                setPriority(null);
                setSearch("");
              }}
            >
              {hidden
                ? "Ignored (" + ignoredCount + ")"
                : "Active (" + (inbox.items.length - ignoredCount) + ")"}
            </Button>
          ))}
        </div>
      </div>
      {(inbox.partial || inbox.truncated) && (
        <p role="status" className="border-l-2 border-warning bg-warning/10 px-3 py-2">
          {inbox.partial
            ? "Some inbox data could not be loaded."
            : "Only part of the inbox is shown."}{" "}
          Counts and filters apply to loaded alerts only.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-64">
          <Input
            type="search"
            aria-label="Search inbox"
            placeholder="Find a task, person or request"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="h-8 max-w-full rounded-md border bg-background px-2 text-sm"
          aria-label="Group by"
          value={groupBy}
          onChange={(e) => setGroupBy(e.target.value)}
        >
          <option value="task">Group by task</option>
          <option value="priority">Group by priority</option>
          <option value="owner">Group by action recipient</option>
        </select>
      </div>
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label="Filter by priority"
      >
        {([null, ...order] as const).map((key) => (
          <Button
            key={key ?? "all"}
            size="sm"
            type="button"
            variant={priority === key ? "outline" : "ghost"}
            aria-pressed={priority === key}
            onClick={() => setPriority(key)}
          >
            {key ? heading[key] : "All"} (
            {key ? matches.filter((i) => i.severity === key).length : matches.length})
          </Button>
        ))}
        {tasks.size > 0 && (
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {tasks.size} linked {tasks.size === 1 ? "task" : "tasks"}
          </span>
        )}
        {(search || priority) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setSearch("");
              setPriority(null);
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs leading-5 text-muted-foreground">
        <p className="max-w-3xl">
          {ignored
            ? "Restore returns an alert to the team inbox. Open a task or request to see its current status."
            : "Open to review. Ignore hides an alert for everyone until restored. Tasks and requests stay open."}
        </p>
        {outdated.length > 0 && (
          <div className="grid min-w-0 justify-items-start gap-1">
            <ClearOutdated
              key={outdated.map((i) => i.cardToken).join(",")}
              items={outdated}
              onRefresh={onRefresh}
            />
            <span>Moves matching outdated notices to Ignored for everyone.</span>
          </div>
        )}
      </div>
      {inbox.configError && (
        <p className="text-sm text-destructive" role="alert">
          Notification settings are invalid and defaults are in use: {inbox.configError}
        </p>
      )}
      {!visible.length && (
        <p className="rounded-lg border p-4 text-sm" role="status">
          {query || priority
            ? "No loaded alerts match your filters."
            : ignored
              ? "No ignored alerts in this list."
              : inbox.partial || inbox.truncated
                ? "No active alerts in the loaded portion."
                : ignoredCount
                  ? "All loaded alerts are in Ignored. Requests may still need a decision."
                  : "No active alerts in this inbox."}
        </p>
      )}
      {visible.length > 0 && (
        <div className="divide-y overflow-clip rounded-lg border">
          {Array.from(grouped, ([key, items]) => (
            <details open key={groupBy + key} className="group/task min-w-0">
              <summary className="flex cursor-pointer list-none items-center gap-2 bg-info/7 px-3 py-2 hover:bg-info/12">
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground group-open/task:rotate-90"
                />
                <span className="font-semibold">{key}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                  {items.length} {items.length === 1 ? "alert" : "alerts"}
                </span>
              </summary>
              <ul className="divide-y">
                {items.map((item) => (
                  <Item
                    key={item.id}
                    item={item}
                    onRefresh={onRefresh}
                    groupedByTask={groupBy === "task"}
                  />
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
      {notified.length > 0 && (
        <p className="text-xs text-muted-foreground">
          New items are also sent to {notified.join(", ")}.
        </p>
      )}
    </section>
  );
}
