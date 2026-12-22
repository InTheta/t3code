# Outside agents

Connect external agents (Claude Code or Codex in your terminal, ChatGPT, or any OAuth-capable MCP client) to your T3 Code environment over MCP to read projects/threads, launch and message threads, and monitor events.

## Quick setup

Open the command palette (`Cmd/Ctrl+K`) and run **Use T3 Code in another app (MCP)** (or open **Settings → Sharing & access**), pick your app, and follow the prompts.

- Cloud assistants (like ChatGPT or Claude) require **T3 Connect** enabled on the environment.
- To also reach other machines through the same connection, [link them](./remote-access.md#link-another-environment).
- On a headless host, run `t3 mcp url` to print the running server's MCP endpoint. Use `t3 mcp url --json` to also see whether the URL uses T3 Connect.
- To copy the raw MCP endpoint (`https://<environment-address>/mcp`) of the machine you are on, use **MCP URL** in **Settings → Sharing & access**: it is the T3 Connect address when the tunnel is on, otherwise a `localhost` or `https://` address. For a saved remote environment, open its menu in **Settings → Environments → Copy MCP URL**. OAuth requires `https://` or `localhost` (plain `http://` LAN/Tailscale addresses cannot complete OAuth).

### CLI clients and ChatGPT

- **Claude Code**:
  ```sh
  claude mcp add --transport http t3 https://<environment-address>/mcp
  claude mcp login t3   # add --no-browser on headless hosts
  ```
- **Codex**:
  ```sh
  codex mcp add t3 --url https://<environment-address>/mcp
  codex mcp login t3    # add --no-browser on headless hosts
  ```
- **ChatGPT / other OAuth MCP clients**: Add a custom remote MCP server pointing to `https://<environment-address>/mcp` with **OAuth** authentication (no client ID or secret needed).

## Approve access and permissions

The first time an outside agent connects, approve its sign-in page (via your T3 Connect account, an already-authorized browser, or a one-time pairing code from **Settings → Sharing & access** / `t3 auth pairing create`).

- **Read only**: Inspect projects, threads, providers, and models.
- **Supervised → Full access**: Also launch, message, and stop threads up to the granted permission mode. Managing [workflow runs](./workflows.md) or using approval-skipping agent modes requires **Full access** (or your policy's maximum mode).
- Sign-ins last **30 days**; revoke anytime in **Settings → Sharing & access**.

## Available tools and limits

Tools that act as a running T3 thread (`delegate_task`, `create_threads`, `request_secret`, `html_render`, `preview_*`, `device_*`, `t3_worktree_handoff`) only work for agents running **inside** T3 Code.

- Use `t3_thread_launch` + `t3_thread_wait` / `t3_thread_read` to run and follow work.
- If a launch reply is lost, call `t3_thread_list` from the same session with the original `clientRequestId`, project and environment. Use `allProjects: true` for Scratch. An empty list can mean the launch is still in flight. Retrying `t3_thread_launch` can start work if the first request never arrived.
- Pass `projectId` or `threadId` explicitly (or `allProjects: true` on `t3_thread_list`).
- **MCP Events (`io.modelcontextprotocol/events`)**: Bots can poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory) for turn, approval, guest, PR watch, and workflow events. For local webhook testing, set `T3CODE_MCP_WEBHOOK_ALLOWED_HOSTS=localhost,127.0.0.1` on the server.

## Host scripts (`t3 thread`)

On the server machine itself, drive threads directly without OAuth:

```sh
id=$(t3 thread start . "Find why the tests are slow")
t3 thread send "$id" "Now fix it" --wait
t3 thread send "$id" "Start over: review the diff" --fresh
t3 thread show "$id"
t3 thread configure "$id" --provider codex --model gpt-5.5
t3 thread list
```

`.` means the project that contains the current folder, or a git worktree of
its repository; a project id also works. A new thread uses the project's
default model and permission mode, and runs in the project folder unless you
pass `--worktree <base-branch>`. Its title is the message's first line, or
`--title`; add `--generate-title` to have it named from the message, as threads
started in the app are. `send` never interrupts: a busy thread gets the message
as its next turn. Pass `-` as the message to read it from stdin.

To choose the model, pass `--provider <instance-id> --model <slug>`. Add
`--option id=value` for each model option. For reasoning effort, Codex uses
`--option reasoningEffort=high`, while Claude uses `--option effort=high`.
Option ids and allowed values depend on the provider and model; use those
reported by `orchestrator_capabilities`. `true` and `false` set on/off options.

`--wait` prints the agent's reply. It exits 1 when the run fails or stops, and
2 when the agent waits for an answer you give in the app. Add `--json` for a
result that always includes the thread id.

## Fix a thread mode mismatch

A send or thread control can fail with `runtime_mode_escalation_denied`if the
target thread runs with more permissions than the calling client. The error
shows both modes. T3 does not queue the action or open an approval request.

For a new thread, T3 also rejects an explicitly requested mode above the
caller's limit. That request creates no thread. Retry with an allowed mode or
omit the mode to inherit the caller's. A successful retry starts a thread at
the resulting mode, where the provider may ask for approval during the run.

Open the target thread in T3 Code and send from its composer. On the machine
running that environment, you can also use `t3 thread send`with its thread
ID. If the thread can do its work with fewer permissions, change its mode in
the composer before retrying from the outside client.

To change a standalone client's access, run the client's MCP login again for
its existing server entry. Approve the level under **Settings → Sharing & access
→ Use in another app (MCP)**. Open a fresh session in the client so it uses the
new token. Verify the effective mode with the MCP tool
`orchestrator_capabilities`. Then revoke the superseded grant for that client
in **Authorized clients**. Reauthorization applies across the environment.

The scope count in **Authorized clients** describes capabilities. Supervised,
Auto-accept edits, and Auto have the same scope count. Full access adds settings
and source-control write scopes. Use Full access only for a trusted client that
needs to control Full access threads. Client-side tool confirmation, if any, is
an additional step.

Keep the same T3 profile and MCP URL when updating an installation. The
environment's session database and signing keys, and the client's OAuth token
store, are needed to reuse existing grants. An ordinary update using the same
profile does not require a new login. Revoked or expired grants need a new login.

## Remove an agent

Approved agents appear under **Settings → Sharing & access** like other clients.
Revoke one there to cut off its access immediately. A sign-in lasts 30 days;
after that the agent asks you to approve it again.

- Pass `--worktree <base-branch>`, `--title` / `--generate-title`, `--provider <id> --model <slug>`, `--option id=value` (e.g. `reasoningEffort=high` for Codex, `effort=high` for Claude), or `-` to read the prompt from stdin.
- `--wait` prints the reply and exits `1` on failure/stop or `2` when waiting for user input. Add `--json` for structured output including the thread ID.
- `t3 thread configure` prints a thread's provider and model. With `--provider` and `--model` (and `--option`), it saves them right away, as the `t3_thread_configure` tool does. A running turn keeps its model, and the next turn uses the new one. A running turn blocks a provider change.
- To start a fresh provider session in the same thread, pass `--fresh` to `t3 thread send`. The composer's `/clear` does not work here: `t3 thread send` passes it to the provider as ordinary message text.
- `t3 thread list` shows a thread that asked a question as `needs input`. `t3 thread send` answers that question instead of queuing a new turn. With `--fresh` it exits with an error until the question is answered.
