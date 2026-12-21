# ACP providers

T3 Code can run any coding agent from the official [ACP Registry](https://agentclientprotocol.com/get-started/registry) or any local ACP-compatible command. Enable built-in providers such as Codex, Claude, Grok Build, OpenCode, Pi, and Antigravity directly in **Settings → Providers**.

T3 Code negotiates ACP v2 preview when supported and falls back to ACP v1 automatically. For `claude-agent-acp`, set `CLAUDE_AGENT_ACP_EXPERIMENTAL_V2=0` in the instance's environment overrides if you need ACP v1.

## Add an agent

- **From the ACP Registry**: Open **Settings → Providers → Add provider → Show more**, search for an agent compatible with your server, click **Add**, and complete sign-in. Registry agents are third-party code—review an agent's source and license before adding it.
- **Local ACP command**: Under **Show more → Local ACP command**, enter the executable path/name, literal arguments (one per row—no shell expansion; e.g., `dsh` with `--profile` and `acp`), and a display name.

## Installation and updates

Registry agents run on your T3 Code server (including when accessed remotely) and install under `<t3-home>/tools/<agent-id>/<version>/` with SHA-256 verification when provided. T3 Code checks for Registry updates in the background and installs them on the next provider refresh. Set **Executable override** to use your own local binary instead.

## Sign in

Open the agent's account section in **Settings → Providers** and click **Sign in** (choose an auth method if multiple are offered).

- **Browser sign-in**: Opens the auth URL on your device while the agent runs on the server.
- **Terminal sign-in**: Runs in an in-app terminal on the server (or uses a response field on mobile).
- **API keys**: Add required variables in the instance's **Environment** settings.

### Prime Agent

Install [Prime Agent](https://github.com/PrimeIntellect-ai/prime-agent/releases) on the machine
hosting the T3 server. Add a local ACP command with the Prime Agent executable and two argument
rows, `--mode` and `acp`. Configure model access in Prime Agent before opening a thread.

For a local Ollama trial, configure Prime Agent's custom provider with the Ollama OpenAI-compatible
endpoint and the exact installed model tag. When both processes run on the same host, use
`http://127.0.0.1:11434/v1`. To pin the launch settings, add separate argument rows for
`--provider`, the configured provider name, `--model`, the tag, `--thinking`, and the desired
level. Use a dedicated profile via the `PRIME_AGENT_CODING_AGENT_DIR` environment override if you
want separate credentials and session state.

On Windows, Prime Agent needs its Python kernel to execute tools. Make `uv` available to the
agent for automatic setup, or set `PRIME_AGENT_KERNEL_PYTHON` to an interpreter with the runtime
bundled with your Prime Agent release and its
[default kernel packages](https://github.com/PrimeIntellect-ai/prime-agent/blob/v0.10.3/crates/pa-core/src/kernel/bootstrap/mod.rs).
For a separate daemon on Windows, use a full named pipe path for `PRIME_AGENT_DAEMON_SOCKET`,
such as `\\.\pipe\prime-agent-t3-lab`.

Prime Agent 0.10.3 advertised a model selector and no reasoning selector for the tested custom
Ollama model. With that configuration, select reasoning using the launch arguments. Test the
provider in a disposable project before giving it access to a working checkout.

#### Try a read-only file check

1. Create a disposable folder with a file named `sample.txt`. Put one line in it, such as
   `Fixture is ready.`
2. Add that folder as a T3 project. In a new chat, select your Prime Agent provider and the
   configured Ollama model in the model picker.
3. Send this prompt:

   > Use one Python tool call to read sample.txt in this folder. Return its exact line.
   > Leave the file as it is and use only local tools.

The chat should display a tool action and reply with `Fixture is ready.` Check that the file
still contains its original line. This exercises model selection and tool execution in one
turn. If the chat reaches the tool step and reports a kernel startup error, check the Python
runtime and default packages before retrying.

Credentials stay in the agent's own store; changing a shared login stops running threads for that agent on the server while keeping history.

## Models, commands, and native sessions

- **Models & options**: Reported automatically by the agent in the model picker. Add unlisted model IDs under **Custom models**.
- **Commands & skills**: Agent slash commands appear under **Provider** in `/`; `$`-prefixed commands appear in the `$` skill menu.
- **Native sessions**: When supported by the agent, expand its provider card, choose a project, and select **List sessions** to import existing sessions into T3 Code threads.
- **Text generation**: Select an ACP model in **Settings → Threads → Text generation model** to generate titles, commit messages, and PR descriptions.

## Permissions and terminals

Registry agents enforce their own sandbox and approval rules (switchable via their mode picker in model options). When an agent asks for approval, T3 Code answers according to the thread's [permission mode](./permission-modes.md):

- **Supervised**: Shows approval requests in chat.
- **Auto-accept edits**: Auto-approves edits inside the thread's folders; asks for everything else.
- **Auto** and **Full access**: Approves automatically.

File reads and searches never wait for approval. Devin runs commands in T3 Code terminals; other agents run their own terminals and report output/exit status.

## Token usage

T3 Code records per-turn token usage from any ACP agent that returns standard `PromptResponse.usage` counters (leaving turns as unavailable when an agent omits `usage`). Older agents that report cumulative session totals instead of per-turn counters can inflate recorded turn totals until fixed upstream.

## Checkpoints

Checkpoint rollback restores workspace files as usual. Because ACP agents cannot rewind their own conversation, the next turn starts a fresh session with the kept conversation history.
