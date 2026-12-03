// Optional pi extension for the herdr-orchestrator-pi skill. Install by saving
// this file as ~/.pi/agent/extensions/herdr-orchestrator.ts and restarting pi.
import { connect, type Socket } from "node:net";
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";

// Port of the Codex plugin's UserPromptSubmit hook: a prompt that names Herdr
// gets the execution-first policy before the run starts.
const HERDR_PROMPT = /(?:^|\W)herdr(?:\W|$)|허더/i;
const POLICY = [
  "Herdr orchestration policy is active.",
  "Load and follow the herdr-orchestrator-pi skill before the first Herdr mutation.",
  "Treat run/investigate/debug/implement/fix/verify/deploy as execution requests; do not stop at drafting a prompt or plan unless the user explicitly asks for that artifact only.",
  "Before spawning, establish monitoring with herdr_monitor and a task ledger.",
  "Collect, integrate, and verify worker evidence before claiming completion.",
].join(" ");

// Lifecycle events Herdr can stream per pane; status changes need a pane_id.
const PANE_EVENTS = ["pane.agent_status_changed", "pane.exited", "pane.closed"] as const;

// Only the server Herdr injected into this pane; never discover a default socket.
function socketPath(): string {
  const path = process.env.HERDR_SOCKET_PATH;
  if (!path) throw new Error("HERDR_SOCKET_PATH is not set: this pi session is not inside a Herdr-managed pane");
  return path;
}

export default function (pi: ExtensionAPI) {
  const watches = new Map<string, Socket>();

  pi.on("before_agent_start", async (event) => {
    if (event.messageType !== "user" || !HERDR_PROMPT.test(event.prompt ?? "")) return;
    return { message: { customType: "herdr-policy", content: POLICY, display: false } };
  });

  pi.on("session_shutdown", async () => {
    for (const sock of watches.values()) sock.destroy();
    watches.clear();
  });

  // Codex sessions had a host monitor tool; pi has none, so Herdr's event
  // subscription is delivered into the session as steering messages.
  function watch(paneId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = connect(socketPath());
      let buf = "";
      let acked = false;
      sock.on("data", (chunk) => {
        buf += chunk.toString();
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          if (!acked) {
            acked = true;
            if (msg.error) {
              sock.destroy();
              reject(new Error(`herdr events.subscribe ${paneId}: ${msg.error.message}`));
              return;
            }
            watches.set(paneId, sock);
            resolve();
            continue;
          }
          pi.sendMessage(
            { customType: "herdr-event", content: `[herdr event] ${line}`, display: true },
            { deliverAs: "steer", triggerTurn: true },
          );
        }
      });
      sock.on("error", (err) => {
        if (!acked) reject(err);
        else
          pi.sendMessage(
            { customType: "herdr-event", content: `[herdr monitor lost] ${paneId}: ${err.message}. Monitoring is degraded; refresh the snapshot before relying on cached state.`, display: true },
            { deliverAs: "steer", triggerTurn: true },
          );
      });
      sock.on("close", () => watches.delete(paneId));
      sock.write(
        JSON.stringify({
          id: `watch-${paneId}`,
          method: "events.subscribe",
          params: { subscriptions: PANE_EVENTS.map((type) => ({ type, pane_id: paneId })) },
        }) + "\n",
      );
    });
  }

  pi.registerTool({
    name: "herdr_monitor",
    label: "Herdr monitor",
    description:
      "Stream Herdr lifecycle events (agent status changes, exits, closes) for assigned panes into this session. Events arrive as [herdr event] messages while you keep working.",
    promptSnippet: "Watch, unwatch, or list Herdr panes whose lifecycle events are delivered to this session",
    promptGuidelines: [
      "Use herdr_monitor watch on every assigned worker pane before dispatching work to it, and unwatch it after its assignment is closed.",
    ],
    parameters: Type.Object({
      action: StringEnum(["watch", "unwatch", "list"] as const),
      panes: Type.Optional(Type.Array(Type.String({ description: "Herdr pane ID such as w1:p2" }))),
    }),
    async execute(_id, params) {
      const panes = params.panes ?? [];
      if (params.action === "list") {
        return { content: [{ type: "text", text: `watching: ${[...watches.keys()].join(", ") || "none"}` }], details: undefined };
      }
      const lines: string[] = [];
      for (const pane of panes) {
        if (params.action === "unwatch") {
          watches.get(pane)?.destroy();
          watches.delete(pane);
          lines.push(`unwatched ${pane}`);
        } else if (pane === process.env.HERDR_PANE_ID) {
          lines.push(`skipped ${pane}: it is this session's own pane; watching it would wake you on your own status changes`);
        } else if (watches.has(pane)) {
          lines.push(`already watching ${pane}`);
        } else {
          await watch(pane);
          lines.push(`watching ${pane} (${PANE_EVENTS.join(", ")})`);
        }
      }
      return { content: [{ type: "text", text: lines.join("\n") || "no panes given" }], details: undefined };
    },
  });
}
