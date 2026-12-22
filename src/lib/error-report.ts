// What an error alert may contain (docs/decisions/0016-error-alerts.md). The event Sentry's
// package builds is not sent: a new one is made from the few fields below, so anything the
// package adds later stays out too. Client-safe: no server code here.
import type { ErrorEvent, Exception, StackFrame } from "@sentry/nextjs";

const maxText = 500;

const secretPath = /\/(o|invite)\/[\w-]+/g;
// Names of columns and rules, which help to find a fault, always follow one of these.
const quotedText =
  /(\b(?:constraint|column|relation|table|function|type|role|reading) )?("[^"\n]*"|(?<!\w)'[^'\n]*'|`[^`\n]*`)/g;

/**
 * An error message without what people typed: the values of a failed database query,
 * quoted text, web address details, emails, amounts, long numbers and secret links.
 */
export function cleanMessage(text: string): string {
  return (
    text
      .replace(/\bparams:[\s\S]*$/, "params: [removed]")
      // A parse error repeats the start of what it could not read.
      .replace(/^[\s\S]*(?= is not valid JSON)/, "[text]")
      .replace(/=\([^\n]*\)/g, "=([text])")
      .replace(/[^\s"'<>()]+@[^\s"'<>()]+/g, "[email]")
      .replace(quotedText, (_, before: string | undefined, quoted: string) =>
        before && /^.\w+.$/.test(quoted) ? before + quoted : `${before ?? ""}"[text]"`,
      )
      .replace(/(\/[^\s?#]*)[?#]\S*/g, "$1")
      .replace(secretPath, "/$1/[token]")
      .replace(/[\w-]{32,}/g, "[id]")
      .replace(/\b(Rs|LKR)\.?\s*[\d,.]*\d/g, "$1 [amount]")
      .replace(/\+?\d(?:[\s().-]*\d){6,}/g, "[number]")
      .slice(0, maxText)
  );
}

/** Where the code was: never the values it held. */
function cleanFrame(frame: StackFrame): StackFrame {
  return {
    filename: frame.filename?.split(/[?#]/)[0]?.replace(secretPath, "/$1/[token]"),
    function: frame.function,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
    context_line: frame.context_line,
  };
}

function cleanException(exception: Exception): Exception {
  return {
    type: /^[\w.$ ]{1,80}$/.test(exception.type ?? "") ? exception.type : "Error",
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
  const where = event.tags?.where;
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
      // Our own words for what failed, from logFailure.
      ...(typeof where === "string" ? { where: cleanMessage(where) } : {}),
      ...(typeof reference === "string" && /^[\w@;-]{1,40}$/.test(reference) ? { reference } : {}),
    },
  };
}

/** The code Next gives a server error, or undefined. */
export function errorReference(error: unknown): unknown {
  return (error as { digest?: unknown } | null | undefined)?.digest;
}
