# Handoff and admission playground

Open [index.html](./index.html) from a local checkout. The demo runs entirely in the browser with synthetic data. It cannot dispatch a worker, send a message or approve a release.

| Try                          | Expected result                                                       |
| ---------------------------- | --------------------------------------------------------------------- |
| Handoff → Simulate release   | The pending send continues once on its original conversation.         |
| Handoff → Stop retry         | The message stays unsent.                                             |
| Symphony → Preview admission | Review the project, owner and commit. No worker starts.               |
| Health                       | Compare writer waits, watcher freshness and upstream sync separately. |

## Using the fork

For shared Codex conversations, finish the turn and use **Disconnect for handoff** in thread details when the session is idle. T3 cannot identify a different app merely from a writer conflict. Release the conversation there. If the automatic retries expire, choose Resume once. Never delete lock files.

To direct T3 from an external agent, use the authenticated T3 MCP tools instead of concurrently opening the same native Codex conversation. For example, call t3_thread_list and inspect the original thread before sending. An MCP permission limit is separate from writer ownership.

In Delivery, select Symphony, pick an admitted project and paste its tracker issue URL or GH-42. Preview the launch and verify the exact candidate. The server validates the admission ticket again on launch. Existing approvals and limits still apply.

## Observe the workflow

Use T3’s existing OTLP metrics exporter with a private collector. For example set OTEL_EXPORTER_OTLP_METRICS_ENDPOINT to http://127.0.0.1:4318/v1/metrics before server startup. The fork records t3_writer_retries_total, t3_writer_waits_total and t3_writer_wait_duration. Outcome values are released, exhausted, cancelled and failed. Wait timing is process-local and excludes time after restart. A released lock does not prove task completion.

A sidecar installation can monitor delivery independently using the optional Healthchecks integration. A missing ping indicates that the monitor itself may have stopped. Do not put ping URLs in public files.
