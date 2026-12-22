// PreToolUse hook: Supabase tools that change something ask the founder first, unless the
// change is SQL on the development project. Decides by project id, whatever the project or
// the connector is called. Reading is not affected.
import { readFileSync } from "node:fs";
import { supabaseProjects } from "../../src/lib/supabase-projects.mjs";

/** SQL that certainly only reads. Anything unclear counts as a change. */
export function onlyReads(query) {
  const changes =
    /\b(insert|update|delete|merge|drop|alter|create|grant|revoke|truncate|call|do|copy|into|lock|refresh|reindex|vacuum|set|reset|setval|nextval|set_config)\b|\bapp\s*\.\s*\w+\s*\(|"app"|\bpg_(terminate|cancel|reload|read|ls|switch)|\blo_|\bdblink|\bhttp_/i;
  return (
    /^\s*(select|with|explain|show)\b/i.test(query) && !changes.test(query) && !/;\s*\S/.test(query)
  );
}

/** Why the founder must approve this call, or null when it needs no approval. */
export function needsApproval(toolName, input) {
  const tool = toolName.split("__").at(-1);
  if (/^(list|get|search)_|^query_logs$/.test(tool)) return null;
  const project = input.project_id ?? input.project_ref ?? input.id;
  const sql = tool === "execute_sql" || tool === "apply_migration";
  if (sql && project && project === supabaseProjects.development) return null;
  if (tool === "execute_sql" && onlyReads(input.query ?? "")) return null;
  const where =
    project === supabaseProjects.production ? "PRODUCTION" : `project ${project ?? "(none given)"}`;
  return `${tool} would change ${where}. It needs the founder's explicit approval.`;
}

if (process.argv[1] === import.meta.filename) {
  const call = JSON.parse(readFileSync(0, "utf8"));
  const reason = needsApproval(call.tool_name, call.tool_input ?? {});
  if (reason) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "ask",
          permissionDecisionReason: reason,
        },
      }),
    );
  }
}
