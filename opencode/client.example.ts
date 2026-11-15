// Documentation-shaped V2 example, NOT compiled/executed here.
// Pin @opencode/client to an exact version compatible with your binary first.
// Network read-only call; do not use @opencode/sdk to connect to an existing server.
import { OpenCode } from "@opencode/client"

const client = OpenCode.make({ baseUrl: "http://127.0.0.1:4096" })
// Auth headers belong in an externally supplied client configuration; never source control them.
// Native event stream is live-only: MAEF must own persistence/reconnect/reconciliation.
for await (const event of client.event.subscribe()) {
  // Redact before persistence; this sample deliberately does not log native payloads.
  void event
  break
}
