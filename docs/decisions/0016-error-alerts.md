# 0016 Error alerts with Sentry

Date: 2026-12-22. Status: accepted (the founder approved the package).

## Decision

Server and browser errors are sent to Sentry with its official package, `@sentry/nextjs`. Without `SENTRY_DSN` (server) or `NEXT_PUBLIC_SENTRY_DSN` (browser) that part is off and nothing of the package is loaded.

- **Server:** `instrumentation.ts` reports every error Next gives to `onRequestError` (pages, routes, server actions) and promises nobody handled.
- **Caught errors:** an action that catches an unexpected error and answers with a message calls `logFailure`, which logs it and sends an alert with the name of the action. Expected answers, such as "not found", are not errors and are not reported.
- **Browser:** error pages call `useCrashReport`. The package is downloaded only after a page has crashed, because the store home page is close to its speed limit. An error that happened on the server is not reported twice. Errors in a click that do not break the page are not reported.
- **Errors only:** no tracing, session replay, page addresses, clicks or request data.

## Personal data

An alert is built from a list of allowed fields (`cleanEvent` in `src/lib/error-report.ts`): the kind of error, a cleaned message, where in the code it happened, the route as written in the code (`/o/[token]`), the version, and the reference the error page shows. The person, address, request, cookies and values of variables are never included. Messages lose query values, quoted text, emails, phone numbers and secret links.

A new kind of personal data in messages needs a rule and a test there. Prefer errors that do not repeat what a person typed.

## Setting it up

1. Create a Sentry project of type Next.js. In its settings, under Security & Privacy, turn on "Prevent Storing of IP Addresses", and keep Sentry's own data scrubbing on as a second filter behind ours. Add an advanced scrubbing rule that removes everything under `$user`: Sentry otherwise adds an approximate city worked out from the sender's address. Choose EU data storage when creating the organization; it cannot be changed later.
2. In Vercel, add the project's DSN as `SENTRY_DSN` for Production only and make a new deployment. Server alerts work from then on.
3. For browser crashes, create a second client key in the project with a low rate limit (20 reports an hour), set the allowed domains `dealer.lk` and `www.dealer.lk`, and add its DSN as `NEXT_PUBLIC_SENTRY_DSN`.
4. Set the project's alert to email about every new, returning or reopened error. Sentry's default covers only errors it rates high priority. Send it to a named member: the default, recently active members, can miss an owner who has not opened Sentry for a while. Set the project's email digest delays to the minimum, 60 seconds: Sentry groups alert emails before sending and leaves out issues resolved in the meantime, so with the default (5 to 30 minutes) a short outage may send nothing.
5. Add an uptime monitor for `https://www.dealer.lk/` (every minute, down after 3 failures, up after 2 successes) and connect it to the same alert. The free plan includes one. The home page is cached, so this notices a domain, certificate or hosting outage; a database fault shows up as error alerts instead.

The production project was set up and tested this way on 2026-12-23, on the free plan. Sentry may ignore key rate limits on that plan, so check the browser key's limit again after the trial that came with the account ends on 2027-01-06.

A DSN only allows sending reports, but anyone can read the browser one and send made-up reports with it. A separate limited key keeps such a flood from using up the allowance that server alerts need. Treat what a browser alert says as unproven, and do not follow links in one.

## Consequences

- Code in alerts is minified, so the function names are short. The route, message and reference lead to the full error in Vercel's logs. Readable code needs source maps and a secret Sentry token in the build; add them if this proves too little.
- The package is a large dependency for the server. It stays out of every page's JavaScript.
