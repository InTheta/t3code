/* oxlint-disable t3code/no-untranslated-copy -- fork-only operator screen, English only */
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  inboxRequestId,
  inboxSearch,
  manageInboxCard,
  type Inbox,
  type InboxItem,
  type Severity,
} from "~/lib/sidecarApi";

const heading: Record<Severity, string> = {
  action: "Needs you",
  warning: "Worth a look",
  info: "For your information",
};
const badge: Record<Severity, string> = {
  action: "border-warning text-warning",
  warning: "border-border text-muted-foreground",
  info: "border-success text-success",
};

export function CardAction({ item, onRefresh }: { item: InboxItem; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = inboxRequestId(item);
  if (!requestId && !item.cardToken) return null;
  const label = requestId ? "Not needed" : item.dismissed ? "Restore alert" : "Dismiss alert";
  return (
    <div className="grid justify-items-start gap-1">
      <button
        className="rounded-md border px-3 py-1 disabled:opacity-50"
        type="button"
        disabled={busy}
        aria-label={`${label}: ${item.title}`}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const result = await manageInboxCard(item, new AbortController().signal);
          if (result.ok) onRefresh();
          else setError(result.message);
          setBusy(false);
        }}
      >
        {label}
      </button>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Item({ item, onRefresh }: { item: InboxItem; onRefresh: () => void }) {
  const search = inboxSearch(item.link);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-normal ${badge[item.severity]}`}
          >
            {item.kind.replaceAll("-", " ")}
          </span>
          {item.title}
        </p>
        <p className="mt-1 text-muted-foreground">{item.detail}</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {search && (
          <Link className="rounded-md border px-3 py-1" to="/delivery" search={search}>
            Open
          </Link>
        )}
        <CardAction item={item} onRefresh={onRefresh} />
      </div>
    </li>
  );
}

export function InboxPanel({ inbox, onRefresh }: { inbox: Inbox | null; onRefresh: () => void }) {
  const [showDismissed, setShowDismissed] = useState(false);
  if (inbox === null) {
    return (
      <p className="mt-4 max-w-2xl text-sm" role="status">
        The sidecar inbox is unavailable.
      </p>
    );
  }
  const groups = (["action", "warning", "info"] as const).map((severity) => ({
    severity,
    items: inbox.items.filter(
      (item) => item.severity === severity && Boolean(item.dismissed) === showDismissed,
    ),
  }));
  const dismissedCount = inbox.items.filter((item) => item.dismissed).length;
  const notified = inbox.channels.filter((channel) => channel !== "stdout");
  return (
    <section className="mt-4 grid max-w-3xl gap-4" aria-label="Needs you">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">
          {notified.length > 0
            ? `New items are also sent to ${notified.join(", ")}.`
            : "No chat notifications are set up. Items only appear here."}
        </p>
        {(dismissedCount > 0 || showDismissed) && (
          <button
            className="rounded-md border px-3 py-1"
            type="button"
            aria-pressed={showDismissed}
            onClick={() => setShowDismissed(!showDismissed)}
          >
            {showDismissed ? "Show active alerts" : `Show dismissed (${dismissedCount})`}
          </button>
        )}
        <button className="rounded-md border px-3 py-1" type="button" onClick={onRefresh}>
          Refresh
        </button>
      </div>
      {inbox.configError && (
        <p className="text-sm text-destructive" role="alert">
          Notification settings are invalid and defaults are in use: {inbox.configError}
        </p>
      )}
      {groups.every((group) => group.items.length === 0) && (
        <p className="rounded-lg border p-4 text-sm" role="status">
          {showDismissed ? "No dismissed alerts." : "Nothing is waiting on you."}
        </p>
      )}
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <div key={group.severity}>
            <h2 className="mb-2 font-medium">
              {heading[group.severity]} · {group.items.length}
            </h2>
            <ul className="grid gap-2">
              {group.items.map((item) => (
                <Item item={item} key={item.id} onRefresh={onRefresh} />
              ))}
            </ul>
          </div>
        ))}
      {inbox.truncated && (
        <p className="text-sm text-muted-foreground">Only the first 200 items are shown.</p>
      )}
      <p className="text-xs text-muted-foreground">
        Dismissing an alert leaves its task and publication state intact.
      </p>
    </section>
  );
}
