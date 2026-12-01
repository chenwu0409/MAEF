import { describe, expect, it } from "vitest";
import { sessionsOfTeam } from "../src/work-loop-commands.js";
import { sessionStatsText } from "../../../plugins/maef-desktop-panel/src/panel-view.js";
import type { RoleBinding } from "@maef/orchestrator";

describe("per-role model display", () => {
  it("uses each readback proof instead of copying a run default", () => {
    const bindings: RoleBinding[] = (["orchestrator", "builder", "guardian"] as const).map((role, i) => ({
      role, sessionId: `ses_display_${i}`, synthetic: false,
      nativeProof: { verifiedAt: "2026-11-24T00:00:00.000Z", directory: "F:/fixture", agent: role,
        topLevel: true, evidence: [], model: { providerId: `provider-${i}`, modelId: `model-${i}` } },
    }));
    const sessions = sessionsOfTeam(bindings, "unused-default");
    expect(sessions.map(s => s.model)).toEqual(["provider-0/model-0", "provider-1/model-1", "provider-2/model-2"]);
    expect(sessions.every(s => s.modelVerifiedAt === "2026-11-24T00:00:00.000Z")).toBe(true);
    expect(sessionStatsText(sessions[2]!.model, null, null)).toContain("provider-2/model-2");
  });
  it("does not invent a verified model from a configured default", () => {
    const sessions = sessionsOfTeam([{ role: "builder", sessionId: "ses_missing", synthetic: false }], "configured-but-unproven");
    expect(sessions[0]!.model).toBe(""); expect(sessions[0]!.modelVerifiedAt).toBeUndefined();
  });
});
