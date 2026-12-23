import type { ThreadPullRequestLink } from "@t3tools/contracts";

type Link = Pick<
  ThreadPullRequestLink,
  "host" | "repository" | "number" | "linkedAt" | "url" | "source"
> & {
  snapshot: Pick<
    NonNullable<ThreadPullRequestLink["snapshot"]>,
    "title" | "headBranch" | "baseBranch" | "state" | "closedAt" | "mergedAt"
  > | null;
};

// A second connector can finish a request after GitHub returned only an interactive form.
// Never infer a successful write from chat text or a branch name alone.
export function linkedGitHubForm(input: unknown, createdAt: string, links: readonly Link[]) {
  if (!input || typeof input !== "object") return null;
  const { owner, repo, head, base, title } = input as Record<string, unknown>;
  if (
    typeof owner !== "string" ||
    typeof repo !== "string" ||
    !/^[a-z0-9-]+$/i.test(owner) ||
    !/^[a-z0-9_.-]+$/i.test(repo)
  )
    return null;
  const repository = (owner + "/" + repo).toLowerCase();
  const start = Date.parse(createdAt);
  const matches = links.filter((link) => {
    const pr = link.snapshot;
    const end = pr?.mergedAt ?? pr?.closedAt;
    return (
      link.host === "github.com" &&
      link.source !== "stack-dismissed" &&
      link.repository.toLowerCase() === repository &&
      link.url.toLowerCase() === "https://github.com/" + repository + "/pull/" + link.number &&
      Date.parse(link.linkedAt) >= start &&
      (!end || Date.parse(end) >= start) &&
      pr &&
      pr.title === title &&
      pr.headBranch === head &&
      pr.baseBranch === base
    );
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}
