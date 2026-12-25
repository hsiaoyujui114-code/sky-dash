// Sky Dash leaderboard backend on Cloudflare Workers + D1.
// Deployed as Worker "sky-dash-leaderboard" with D1 binding DB
// (database "sky-dash-leaderboard"). API shape matches the old
// Google Apps Script backend so the game UI did not need changes:
//   GET  ?mode=daily|historical -> { rows: [...], totalPlayers }
//   POST { table: "leaderboard", data: { playerName, score, level, ship, rank } }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });

// Start of today in Asia/Taipei (UTC+8), as a UTC ISO string.
const taipeiDayStartIso = () => {
  const now = new Date();
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const startUtcMs =
    Date.UTC(taipei.getUTCFullYear(), taipei.getUTCMonth(), taipei.getUTCDate()) -
    8 * 60 * 60 * 1000;
  return new Date(startUtcMs).toISOString();
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    const url = new URL(request.url);

    if (request.method === "GET") {
      const mode = url.searchParams.get("mode") || "historical";
      const stmt =
        mode === "daily"
          ? env.DB.prepare(
              "SELECT player_name, score, level, ship, rank, date FROM scores WHERE date >= ? ORDER BY score DESC LIMIT 50",
            ).bind(taipeiDayStartIso())
          : env.DB.prepare(
              "SELECT player_name, score, level, ship, rank, date FROM scores ORDER BY score DESC LIMIT 50",
            );
      const { results } = await stmt.all();
      const meta = await env.DB.prepare(
        "SELECT value FROM meta WHERE key = 'total_players'",
      ).first();
      return json({
        rows: results.map((r) => ({
          playerName: r.player_name,
          score: r.score,
          level: r.level,
          ship: r.ship,
          rank: r.rank,
          date: r.date,
        })),
        totalPlayers: meta ? meta.value : 0,
      });
    }

    if (request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: "invalid json" }, 400);
      }
      const data = body && body.data ? body.data : body;
      const playerName = String(data?.playerName ?? "").trim().slice(0, 30);
      const score = Math.floor(Number(data?.score));
      if (!playerName || !Number.isFinite(score) || score < 0 || score > 10000000) {
        return json({ ok: false, error: "invalid playerName or score" }, 400);
      }
      const level = String(data?.level ?? "").slice(0, 30);
      const ship = String(data?.ship ?? "").slice(0, 30);
      const rank = String(data?.rank ?? "").trim().slice(0, 30);
      // Server time, so scores cannot be backdated into the daily board.
      const date = new Date().toISOString();

      await env.DB.prepare(
        "INSERT INTO scores (player_name, score, level, ship, rank, date) VALUES (?, ?, ?, ?, ?, ?)",
      )
        .bind(playerName, score, level, ship, rank, date)
        .run();
      const inserted = await env.DB.prepare(
        "INSERT OR IGNORE INTO players (name) VALUES (?)",
      )
        .bind(playerName)
        .run();
      if (inserted.meta && inserted.meta.changes > 0) {
        await env.DB.prepare(
          "UPDATE meta SET value = value + 1 WHERE key = 'total_players'",
        ).run();
      }
      return json({ ok: true });
    }

    return json({ ok: false, error: "method not allowed" }, 405);
  },
};
