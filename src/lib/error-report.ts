// What an error alert may contain (docs/decisions/0016-error-alerts.md). The event Sentry's
// package builds is not sent: a new one is made from the few fields below, so anything the
// package adds later stays out too. Client-safe: no server code here.
import type { ErrorEvent, Exception, StackFrame } from "@sentry/nextjs";

const maxText = 500;

/**
 * An error message without what people typed: the values of a failed database query,
 * quoted text (other than names of columns and rules), emails, long numbers and secret
 * links.
 */
export function cleanMessage(text: string): string {
  return text
    .replace(/\bparams:[\s\S]*$/, "params: [removed]")
    .replace(/[^\s"'<>()]+@[^\s"'<>()]+/g, "[email]")
    .replace(/"([^"\n]*)"/g, (quoted, inner) => (/^[a-z0-9_]+$/.test(inner) ? quoted : '"[text]"'))
    .replace(/\/(o|invite)\/[\w-]+/g, "/$1/[token]")
    .replace(/[\w-]{32,}/g, "[id]")
    .replace(/\+?\d(?:[\s-]?\d){6,}/g, "[number]")
    .slice(0, maxText);
}

/** Where the code was: never the values it held. */
function cleanFrame(frame: StackFrame): StackFrame {
  return {
    filename: frame.filename?.split(/[?#]/)[0]?.replace(/\/(o|invite)\/[\w-]+/g, "/$1/[token]"),
    function: frame.function,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
    context_line: frame.context_line,
  };
}

function cleanException(exception: Exception): Exception {
  return {
    type: exception.type,
    value: exception.value && cleanMessage(exception.value),
    mechanism: exception.mechanism && {
      type: exception.mechanism.type,
      handled: exception.mechanism.handled,
    },
    stacktrace: exception.stacktrace && {
      frames: exception.stacktrace.frames?.map(cleanFrame),
    },
  };
}

/**
 * The whole alert. `reference` is the code an error page shows, so a report from a person
 * can be matched to its alert.
 */
export function cleanEvent(event: ErrorEvent, reference?: unknown): ErrorEvent {
  // The route as written in the code ("/o/[token]"), never the address that was opened.
  const next = event.contexts?.nextjs;
  const route = typeof next?.router_path === "string" ? next.router_path : undefined;
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    message: event.message && cleanMessage(event.message),
    exception: event.exception && { values: event.exception.values?.map(cleanException) },
    transaction: route,
    tags: {
      ...(route ? { route } : {}),
      ...(typeof reference === "string" && /^[\w@;-]{1,40}$/.test(reference) ? { reference } : {}),
    },
  };
}

/** The code Next gives a server error, or undefined. */
export function errorReference(error: unknown): unknown {
  return (error as { digest?: unknown } | null | undefined)?.digest;
}
