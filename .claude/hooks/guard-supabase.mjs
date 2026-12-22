// PreToolUse hook: Supabase tools that change something ask the founder first, unless the
// change is SQL on the development project. Decides by project id, whatever the project or
// the connector is called. Reading is not affected.
import { readFileSync } from "node:fs";
import { supabaseProjects } from "../../src/lib/supabase-projects.mjs";

// Everything that may stand before "(" in a read: SQL words, and built-in functions that change
// nothing. Any other name could be a function that writes.
const safeBeforeParenthesis = new Set(
  (
    "select from where and or not in as on any all some exists case when then else union except " +
    "intersect by having over filter values using join lateral distinct materialized limit offset " +
    "numeric varchar count sum min max avg bool_and bool_or array_agg string_agg json_agg jsonb_agg " +
    "json_build_object jsonb_build_object row_to_json to_jsonb now coalesce nullif greatest least " +
    "lower upper length left right trim substring replace split_part concat concat_ws md5 round abs " +
    "floor ceil date_trunc extract age to_char unnest array_length cardinality row_number " +
    "has_table_privilege has_schema_privilege has_function_privilege pg_get_functiondef " +
    "pg_get_constraintdef pg_get_expr pg_get_triggerdef"
  ).split(" "),
);

/** SQL that certainly only reads. Anything unclear counts as a change. */
export function onlyReads(query) {
  const changes =
    /\b(insert|update|delete|merge|drop|alter|create|grant|revoke|truncate|call|do|copy|into|lock|refresh|reindex|vacuum|set|reset)\b/i;
  // Comments, or spaces around a dot, could hide which function is called.
  const unclear = /\/\*|--|\s\.|\.\s|;\s*\S|[^\x20-\x7e\t\r\n]/;
  const beforeParentheses = [...query.matchAll(/([^\s(),=<>+*/|-]+)\s*\(/g)];
  return (
    /^\s*(select|with|explain|show)\b/i.test(query) &&
    !changes.test(query) &&
    !unclear.test(query) &&
    beforeParentheses.every(([, name]) => safeBeforeParenthesis.has(name.toLowerCase()))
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
