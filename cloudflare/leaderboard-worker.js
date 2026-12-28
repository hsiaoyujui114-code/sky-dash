// Sky Dash backend on Cloudflare Workers + D1 (+ KV config, R2 replays
// when enabled). Deployed as Worker "sky-dash-leaderboard" with
// bindings: DB (D1 "sky-dash-leaderboard"), CONFIG (KV
// "sky-dash-config"), REPLAYS (R2 "sky-dash-replays", optional until
// R2 is enabled on the account; replays fall back to D1 meanwhile).
//
// Leaderboard (original API, unchanged shape):
//   GET  ?mode=daily|historical -> { rows: [...], totalPlayers }
//   POST { table:"leaderboard", data:{ playerName, score, level, ship,
//          rank, token? } }
// Anti-cheat:
//   GET  /api/token -> { token, issuedAt }  (HMAC-signed timestamp;
//          secret from env.TOKEN_SECRET or auto-generated in D1 meta)
//   POST with token: elapsed time vs score sanity + rate limit.
//   POST without token (old frontend): accepted during the grace
//          period but stored verified=0 so it can be filtered later.
// Daily challenge:
//   GET  /api/daily -> { date, seed, rows } (Asia/Taipei date, seed
//          hashed from the date; same map for everyone that day)
//   POST /api/daily-score { playerName, score, ship, token? }
// Profiles & achievements (identity is just the player name):
//   GET  /api/profile?name=... -> profile
//   POST /api/profile { name, score, coins, ship, achievements[] }
// Announcement & events (KV):
//   GET  /api/config -> { announcement, event:{eventName,
//          coinMultiplier, forceScene} }
// Replays:
//   POST /api/replay { data } -> { id }
//   GET  /api/replay?id=... -> { data }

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

const taipeiDate = () => {
  const t = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return t.toISOString().slice(0, 10);
};

const taipeiDayStartIso = () => {
  const now = new Date();
  const taipei = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const startUtcMs =
    Date.UTC(taipei.getUTCFullYear(), taipei.getUTCMonth(), taipei.getUTCDate()) -
    8 * 60 * 60 * 1000;
  return new Date(startUtcMs).toISOString();
};

const dailySeed = (dateStr) => {
  let h = 2166136261;
  for (const c of `sky-dash-${dateStr}`) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 233280;
};

let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  const stmts = [
    "CREATE TABLE IF NOT EXISTS daily_scores (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, player_name TEXT, score INTEGER, ship TEXT, created_at TEXT)",
    "CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY, best_score INTEGER DEFAULT 0, games INTEGER DEFAULT 0, coins_total INTEGER DEFAULT 0, ship TEXT DEFAULT '', achievements TEXT DEFAULT '[]', updated_at TEXT)",
    "CREATE TABLE IF NOT EXISTS replays (id TEXT PRIMARY KEY, data TEXT, created_at TEXT)",
    "CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER, window_start INTEGER)",
  ];
  for (const sql of stmts) await env.DB.prepare(sql).run();
  // verified / ip_hash columns on scores (ignore "duplicate column")
  for (const col of ["verified INTEGER DEFAULT 0", "ip_hash TEXT DEFAULT ''"]) {
    try {
      await env.DB.prepare(`ALTER TABLE scores ADD COLUMN ${col}`).run();
    } catch {
      /* already exists */
    }
  }
  schemaReady = true;
}

async function tokenSecret(env) {
  if (env.TOKEN_SECRET) return env.TOKEN_SECRET;
  const row = await env.DB.prepare(
    "SELECT value FROM meta WHERE key = 'token_secret'",
  ).first();
  if (row && row.value) return String(row.value);
  const secret = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  await env.DB.prepare(
    "INSERT OR IGNORE INTO meta (key, value) VALUES ('token_secret', ?)",
  )
    .bind(secret)
    .run();
  const again = await env.DB.prepare(
    "SELECT value FROM meta WHERE key = 'token_secret'",
  ).first();
  return String(again.value);
}

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function sign(env, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(await tokenSecret(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return b64url(sig);
}

async function makeToken(env) {
  const issuedAt = Date.now();
  const payload = String(issuedAt);
  return { token: `${payload}.${await sign(env, payload)}`, issuedAt };
}

// Returns { ok, verified, reason }. No token = grace period accept.
async function checkToken(env, token, score) {
  if (!token || typeof token !== "string") {
    return { ok: true, verified: 0, reason: "no-token-grace" };
  }
  const [payload, sig] = token.split(".");
  const issuedAt = Number(payload);
  if (!issuedAt || !sig || sig !== (await sign(env, payload))) {
    return { ok: false, verified: 0, reason: "bad-token" };
  }
  const elapsedSec = (Date.now() - issuedAt) / 1000;
  if (elapsedSec < 0 || elapsedSec > 6 * 3600) {
    return { ok: false, verified: 0, reason: "token-expired" };
  }
  // Generous ceiling: distance points + coins/trophies/boss bursts.
  const maxScore = 5000 + elapsedSec * 600;
  if (score > maxScore) {
    return { ok: false, verified: 0, reason: "score-too-fast" };
  }
  return { ok: true, verified: 1, reason: "ok" };
}

async function rateLimited(env, request, playerName) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = `${playerName}|${ip}`;
  const now = Date.now();
  const row = await env.DB.prepare(
    "SELECT count, window_start FROM rate_limits WHERE key = ?",
  )
    .bind(key)
    .first();
  if (!row || now - row.window_start > 60 * 1000) {
    await env.DB.prepare(
      "INSERT OR REPLACE INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)",
    )
      .bind(key, now)
      .run();
    return false;
  }
  if (row.count >= 10) return true;
  await env.DB.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?")
    .bind(key)
    .run();
  return false;
}

const ACHIEVEMENTS = [
  { id: "first_flight", test: (p) => p.games >= 1 },
  { id: "score_1000", test: (p) => p.best_score >= 1000 },
  { id: "score_5000", test: (p) => p.best_score >= 5000 },
  { id: "score_15000", test: (p) => p.best_score >= 15000 },
  { id: "coins_50", test: (p) => p.coins_total >= 50 },
  { id: "coins_200", test: (p) => p.coins_total >= 200 },
  { id: "games_20", test: (p) => p.games >= 20 },
  // boss_kill / combo_15 are reported by the client (server cannot
  // observe them) and merged in via the achievements list.
];

// A player's best score is their historical highest in the scores
// table (seeded leaderboard rows predate profiles), not just what
// profile updates have seen since.
async function historicalBest(env, name) {
  const row = await env.DB.prepare(
    "SELECT MAX(score) AS best FROM scores WHERE player_name = ?",
  )
    .bind(name)
    .first();
  return row?.best || 0;
}

function applyAchievements(profile, extra = []) {
  const unlocked = new Set([...(profile.achievements || []), ...extra]);
  for (const a of ACHIEVEMENTS) {
    if (a.test(profile)) unlocked.add(a.id);
  }
  profile.achievements = [...unlocked];
  return profile;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    await ensureSchema(env);

    if (path === "/api/token" && request.method === "GET") {
      return json(await makeToken(env));
    }

    if (path === "/api/config" && request.method === "GET") {
      let announcement = "";
      let event = { eventName: "", coinMultiplier: 1, forceScene: "" };
      if (env.CONFIG) {
        announcement = (await env.CONFIG.get("announcement")) || "";
        const raw = await env.CONFIG.get("event");
        if (raw) {
          try {
            event = { ...event, ...JSON.parse(raw) };
          } catch {
            /* keep defaults */
          }
        }
      }
      return json({ announcement, event });
    }

    if (path === "/api/daily" && request.method === "GET") {
      const date = taipeiDate();
      // One row per player: their highest score today
      const { results } = await env.DB.prepare(
        "SELECT player_name, score, ship FROM daily_scores WHERE date = ? AND score = (SELECT MAX(score) FROM daily_scores d2 WHERE d2.date = daily_scores.date AND d2.player_name = daily_scores.player_name) GROUP BY player_name ORDER BY score DESC LIMIT 10",
      )
        .bind(date)
        .all();
      return json({
        date,
        seed: dailySeed(date),
        rows: results.map((r) => ({
          playerName: r.player_name,
          score: r.score,
          ship: r.ship,
        })),
      });
    }

    if (path === "/api/daily-score" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const playerName = String(body?.playerName ?? "").trim().slice(0, 30);
      const score = Math.floor(Number(body?.score));
      if (!playerName || !Number.isFinite(score) || score < 0 || score > 10000000) {
        return json({ ok: false, error: "invalid" }, 400);
      }
      const check = await checkToken(env, body?.token, score);
      if (!check.ok) return json({ ok: false, error: check.reason }, 403);
      if (await rateLimited(env, request, playerName)) {
        return json({ ok: false, error: "rate-limited" }, 429);
      }
      await env.DB.prepare(
        "INSERT INTO daily_scores (date, player_name, score, ship, created_at) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(
          taipeiDate(),
          playerName,
          score,
          String(body?.ship ?? "").slice(0, 30),
          new Date().toISOString(),
        )
        .run();
      return json({ ok: true, verified: check.verified });
    }

    if (path === "/api/profile" && request.method === "GET") {
      const name = (url.searchParams.get("name") || "").trim().slice(0, 30);
      if (!name) return json({ ok: false, error: "no name" }, 400);
      const row = await env.DB.prepare("SELECT * FROM profiles WHERE name = ?")
        .bind(name)
        .first();
      const profile = row
        ? { ...row, achievements: JSON.parse(row.achievements || "[]") }
        : { name, best_score: 0, games: 0, coins_total: 0, ship: "", achievements: [] };
      // Correct best_score against the historical scores table
      const histBest = await historicalBest(env, name);
      if (histBest > profile.best_score) {
        profile.best_score = histBest;
        applyAchievements(profile);
        if (row) {
          await env.DB.prepare(
            "UPDATE profiles SET best_score = ?, achievements = ?, updated_at = ? WHERE name = ?",
          )
            .bind(profile.best_score, JSON.stringify(profile.achievements), new Date().toISOString(), name)
            .run();
        }
      } else {
        applyAchievements(profile);
      }
      return json({ profile });
    }

    if (path === "/api/profile" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const name = String(body?.name ?? "").trim().slice(0, 30);
      if (!name) return json({ ok: false, error: "no name" }, 400);
      const score = Math.max(0, Math.floor(Number(body?.score)) || 0);
      const coins = Math.min(10000, Math.max(0, Math.floor(Number(body?.coins)) || 0));
      const ship = String(body?.ship ?? "").slice(0, 30);
      const clientAch = Array.isArray(body?.achievements)
        ? body.achievements.filter((a) => ["boss_kill", "combo_15"].includes(a))
        : [];
      const existing = await env.DB.prepare(
        "SELECT * FROM profiles WHERE name = ?",
      )
        .bind(name)
        .first();
      const histBest = await historicalBest(env, name);
      const profile = {
        name,
        best_score: Math.max(existing?.best_score || 0, score, histBest),
        games: (existing?.games || 0) + 1,
        coins_total: (existing?.coins_total || 0) + coins,
        ship: ship || existing?.ship || "",
        achievements: JSON.parse(existing?.achievements || "[]"),
      };
      applyAchievements(profile, clientAch);
      await env.DB.prepare(
        `INSERT INTO profiles (name, best_score, games, coins_total, ship, achievements, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET best_score=excluded.best_score,
           games=excluded.games, coins_total=excluded.coins_total,
           ship=excluded.ship, achievements=excluded.achievements,
           updated_at=excluded.updated_at`,
      )
        .bind(
          profile.name,
          profile.best_score,
          profile.games,
          profile.coins_total,
          profile.ship,
          JSON.stringify(profile.achievements),
          new Date().toISOString(),
        )
        .run();
      return json({ ok: true, profile });
    }

    if (path === "/api/replay" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const data = body?.data;
      if (!data || typeof data !== "object") {
        return json({ ok: false, error: "no data" }, 400);
      }
      const text = JSON.stringify(data);
      if (text.length > 512 * 1024) {
        return json({ ok: false, error: "too large" }, 413);
      }
      const id = crypto.randomUUID().slice(0, 12);
      if (env.REPLAYS) {
        await env.REPLAYS.put(`replays/${id}.json`, text, {
          httpMetadata: { contentType: "application/json" },
        });
      } else {
        // R2 not enabled on the account yet: D1 fallback.
        await env.DB.prepare(
          "INSERT INTO replays (id, data, created_at) VALUES (?, ?, ?)",
        )
          .bind(id, text, new Date().toISOString())
          .run();
      }
      return json({ ok: true, id, storage: env.REPLAYS ? "r2" : "d1" });
    }

    if (path === "/api/replay" && request.method === "GET") {
      const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9-]/g, "");
      if (!id) return json({ ok: false, error: "no id" }, 400);
      if (env.REPLAYS) {
        const obj = await env.REPLAYS.get(`replays/${id}.json`);
        if (obj) return json({ ok: true, data: JSON.parse(await obj.text()) });
      }
      const row = await env.DB.prepare("SELECT data FROM replays WHERE id = ?")
        .bind(id)
        .first();
      if (!row) return json({ ok: false, error: "not found" }, 404);
      return json({ ok: true, data: JSON.parse(row.data) });
    }

    // ---- Original leaderboard API ----
    if (request.method === "GET") {
      const mode = url.searchParams.get("mode") || "historical";
      // One row per player: their highest score (with that run's details)
      const stmt =
        mode === "daily"
          ? env.DB.prepare(
              "SELECT player_name, score, level, ship, rank, date FROM scores WHERE date >= ? AND score = (SELECT MAX(score) FROM scores s2 WHERE s2.player_name = scores.player_name AND s2.date >= ?) GROUP BY player_name ORDER BY score DESC LIMIT 50",
            ).bind(taipeiDayStartIso(), taipeiDayStartIso())
          : env.DB.prepare(
              "SELECT player_name, score, level, ship, rank, date FROM scores WHERE score = (SELECT MAX(score) FROM scores s2 WHERE s2.player_name = scores.player_name) GROUP BY player_name ORDER BY score DESC LIMIT 50",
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
      const check = await checkToken(env, data?.token, score);
      if (!check.ok) return json({ ok: false, error: check.reason }, 403);
      if (await rateLimited(env, request, playerName)) {
        return json({ ok: false, error: "rate-limited" }, 429);
      }
      const level = String(data?.level ?? "").slice(0, 30);
      const ship = String(data?.ship ?? "").slice(0, 30);
      const rank = String(data?.rank ?? "").trim().slice(0, 30);
      const date = new Date().toISOString();

      await env.DB.prepare(
        "INSERT INTO scores (player_name, score, level, ship, rank, date, verified) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(playerName, score, level, ship, rank, date, check.verified)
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
      return json({ ok: true, verified: check.verified });
    }

    return json({ ok: false, error: "method not allowed" }, 405);
  },
};
