/**
 * A reply given while Claude Code's own background jobs (background shells, monitors) still run is kept in
 * answer-pending.md. If the helper then stays quiet this long, the reply is handed back after all, so a job that
 * never ends (a dev server, `tail -f`) cannot hold the answer back for ever (evaluation B1).
 */
export const PENDING_QUIET_MS = 5 * 60_000;
