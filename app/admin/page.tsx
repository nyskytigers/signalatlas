// app/admin/page.tsx
import {
  getAdminStats,
  getRecentIngestRuns,
  getSourceHealth,
} from "@/lib/queries/admin";
import { isAdminSessionAuthenticated } from "@/lib/auth/admin-next";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";
import { logoutAdminAction, runIngestAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const authenticated = await isAdminSessionAuthenticated();
  if (!authenticated) {
    const configured =
      Boolean(process.env.ADMIN_LOGIN_SECRET?.trim()) &&
      Boolean(process.env.ADMIN_SESSION_SECRET?.trim());

    return (
      <main className="utility-list">
        <header className="feed-header">
          <h1>Control Room</h1>
          <p>Administrator authentication required.</p>
        </header>

        <AdminLoginForm configured={configured} />
      </main>
    );
  }

  const [stats, runs, sources] = await Promise.all([
    getAdminStats(),
    getRecentIngestRuns(),
    getSourceHealth(),
  ]);

  return (
    <main className="utility-list">
        <header className="feed-header">
          <h1>Control Room</h1>

          <p>
            Manual ingest triggers, recent runs, and source health.
          </p>

          <form action={logoutAdminAction} className="mt-2">
            <button type="submit">Sign out</button>
          </form>
        </header>

        <section className="utility-section">
          <h2>System Stats</h2>

          <table className="utility-table">
            <tbody>
              <tr>
                <th>Labs</th>
                <td>{stats.labs}</td>
              </tr>

              <tr>
                <th>Sources</th>
                <td>{stats.sources}</td>
              </tr>

              <tr>
                <th>Items</th>
                <td>{stats.items}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="utility-section">
          <h2>Run Ingest</h2>

          <div className="feed-tags mt-4">
            {["rss", "arxiv", "github", "youtube", "web", "all"].map(
              (kind) => (
                <form
                  key={kind}
                  action={runIngestAction.bind(null, kind)}
                >
                  <button type="submit">
                    run {kind}
                  </button>
                </form>
              )
            )}
          </div>
        </section>

        <section className="utility-section">
          <h2>Recent Ingest Runs</h2>

          <div className="utility-list">
            {runs.map((run) => (
              <article key={run.id} className="feed-row">
                <div className="feed-rank">•</div>

                <div>
                  <div className="feed-title">
                    {run.type} · {run.status}
                  </div>

                  <div className="feed-meta">
                    {new Date(run.startedAt).toLocaleString()}
                  </div>

                  <div className="feed-meta">
                    sources {run.sourcesCount}
                    {" • "}
                    fetched {run.fetchedCount}
                    {" • "}
                    created {run.createdCount}
                    {" • "}
                    deduped {run.dedupedCount}
                    {" • "}
                    failed {run.failedCount}
                  </div>

                  {run.error ? (
                    <p className="mt-2 text-red-500">
                      {run.error}
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
        
      <section className="utility-section">
        <h2>Source Health</h2>
        <div className="utility-list">
          {sources.map((src) => (
            <article key={src.id} className="feed-row">
              <div className="feed-rank">•</div>

              <div>
                <div className="feed-title">
                  {src.name || src.url}
                </div>

                <div className="feed-meta">
                  {src.lab.name}
                  {" • "}
                  {src.type}
                </div>

                <div className="feed-meta">
                  {src.url}
                </div>

                <div className="feed-meta">
                  checked:{" "}
                  {src.lastCheckedAt
                    ? new Date(src.lastCheckedAt).toLocaleString()
                    : "never"}

                  {" • "}

                  ok:{" "}
                  {src.lastOkAt
                    ? new Date(src.lastOkAt).toLocaleString()
                    : "never"}
                </div>

                {src.lastError ? (
                  <p className="mt-2 text-red-500">
                    {src.lastError}
                  </p>
                ) : null}
              </div>
            </article>
          ))}
        </div>     
        </section>
    </main>
  );
}