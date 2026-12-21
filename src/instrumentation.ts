/**
 * Server hooks. Unhandled errors in route handlers and pages are written as one structured JSON line
 * (redacted by the logger), so a log collector can alert on them. Request bodies, headers and cookies are
 * never logged: only the path, method, route and the error's name, message and digest.
 */
export async function register() {
  // Nothing to start: monitoring reads the structured log lines.
}

export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string }
) {
  if (process.env.NEXT_RUNTIME === 'edge') return;
  const { logEvent } = await import('./server/logger');
  const err = error as { name?: string; message?: string; digest?: string };
  logEvent('error', 'request.unhandled_error', {
    // Query strings can carry identifiers; keep the path only.
    path: request.path.split('?')[0],
    method: request.method,
    route: context.routePath,
    routeType: context.routeType,
    errorName: err?.name ?? 'Error',
    // Database errors can quote values; email addresses are masked.
    errorMessage: (err?.message ?? '').replace(/[^\s@()"'=]+@[^\s@()"'=]+\.[A-Za-z]{2,}/g, '[EMAIL]').slice(0, 300),
    digest: err?.digest ?? null,
  });
}
