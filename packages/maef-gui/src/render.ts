/**
 * The renderer of the MAEF team status.
 *
 * The CLI (`maef status --format text`) and the GUI panel use this renderer,
 * so identical inputs produce identical lines. The two surfaces read the
 * facts through different paths (the CLI through its control client, the
 * desktop panel through the main-process bridge), so this is a guarantee
 * about the rendering, not about the data.
 */

import type { RoleView, TeamStatusView } from "./view-model.js";

function roleLine(role: RoleView): string {
  const session = role.boundSessionId ?? (role.intentSessionId ? `${role.intentSessionId} (intent, not confirmed)` : "-");
  const agent = role.agent ? ` (agent ${role.agent})` : "";
  const note = role.note ? ` - ${role.note}` : "";
  return `  ${role.role.padEnd(12)} ${role.state.padEnd(12)} ${role.bindingStatus.padEnd(10)} ${session}${agent}${note}`;
}

function section(title: string, lines: string[]): string[] {
  if (lines.length === 0) return [];
  return [title, ...lines.map((line) => `  - ${line}`)];
}

/**
 * Render the team status as plain text.
 *
 * Every unknown value is rendered as `unknown`; nothing is silently omitted.
 */
export function renderStatusView(view: TeamStatusView): string {
  const lines: string[] = [];
  lines.push(`project: ${view.project ? `${view.project.name} (${view.project.projectId})` : "unknown"}`);
  lines.push(`root: ${view.project?.root ?? "unknown"}`);
  lines.push(`mode: ${view.mode}`);
  lines.push(`state: ${view.state}`);
  lines.push(`operation: ${view.operationId ?? "unknown"} (${view.operationStatus ?? "unknown"})`);
  if (view.bindingStatus !== null) {
    lines.push(`binding: ${view.bindingStatus}`);
  }
  lines.push(`recovered: ${view.recovered ? "yes" : "no"}`);
  lines.push(`core: ${view.core ? `${view.core.storeId} epoch ${view.core.executionEpoch}` : "unknown"}`);
  if (view.roles.length > 0) {
    lines.push("roles:");
    for (const role of view.roles) lines.push(roleLine(role));
  } else {
    lines.push("roles: none recorded");
  }
  lines.push(...section("problems:", view.problems));
  lines.push(...section("errors:", view.errors));
  lines.push(...section("unknown:", view.unknown));
  return `${lines.join("\n")}\n`;
}
