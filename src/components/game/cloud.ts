// Cloudflare backend API (Worker "sky-dash-leaderboard"):
// anti-cheat token, daily challenge, profiles/achievements,
// announcement/event config (KV), replay share (R2/D1).
// Source: cloudflare/leaderboard-worker.js

export const API_URL = "https://sky-dash-leaderboard.hsiaoyujui114.workers.dev";

// Anti-cheat: fetch a signed token when a run starts; the score POST
// carries it so the server can sanity-check elapsed time vs score.
let gameToken: string | null = null;

export const fetchGameToken = async (): Promise<void> => {
  try {
    const res = await fetch(`${API_URL}/api/token`);
    const json = await res.json();
    gameToken = json.token ?? null;
  } catch {
    gameToken = null; // server accepts tokenless during grace period
  }
};

export const getGameToken = (): string | null => gameToken;

export interface DailyChallenge {
  date: string;
  seed: number;
  rows: { playerName: string; score: number; ship: string }[];
}

export const fetchDailyChallenge = async (): Promise<DailyChallenge | null> => {
  try {
    const res = await fetch(`${API_URL}/api/daily`);
    if (!res.ok) return null;
    const json = await res.json();
    if (!json.date || typeof json.seed !== "number") return null;
    return json as DailyChallenge;
  } catch {
    return null;
  }
};

export const sendDailyScore = async (
  playerName: string,
  score: number,
  ship: string,
): Promise<void> => {
  try {
    await fetch(`${API_URL}/api/daily-score`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerName, score, ship, token: gameToken }),
    });
  } catch {
    /* offline: daily score just doesn't post */
  }
};

export interface Profile {
  name: string;
  best_score: number;
  games: number;
  coins_total: number;
  ship: string;
  achievements: string[];
}

export const ACHIEVEMENT_DEFS: { id: string; label: string; desc: string }[] = [
  { id: "first_flight", label: "首飛", desc: "完成第一局" },
  { id: "score_1000", label: "銀牌飛行員", desc: "單局 1000 分" },
  { id: "score_5000", label: "王牌飛行員", desc: "單局 5000 分" },
  { id: "score_15000", label: "大師飛行員", desc: "單局 15000 分" },
  { id: "coins_50", label: "金幣收藏家", desc: "累計吃 50 顆金幣" },
  { id: "coins_200", label: "金幣大亨", desc: "累計吃 200 顆金幣" },
  { id: "games_20", label: "老手", desc: "累計玩 20 局" },
  { id: "boss_kill", label: "Boss 殺手", desc: "擊敗一隻 Boss" },
  { id: "combo_15", label: "連擊大師", desc: "連擊達到 15 次" },
];

export const fetchProfile = async (name: string): Promise<Profile | null> => {
  try {
    const res = await fetch(
      `${API_URL}/api/profile?name=${encodeURIComponent(name)}`,
    );
    if (!res.ok) return null;
    return ((await res.json()).profile ?? null) as Profile | null;
  } catch {
    return null;
  }
};

export const updateProfile = async (update: {
  name: string;
  score: number;
  coins: number;
  ship: string;
  achievements: string[];
}): Promise<Profile | null> => {
  try {
    const res = await fetch(`${API_URL}/api/profile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    });
    if (!res.ok) return null;
    return ((await res.json()).profile ?? null) as Profile | null;
  } catch {
    return null;
  }
};

export interface GameConfig {
  announcement: string;
  event: { eventName: string; coinMultiplier: number; forceScene: string };
}

export const fetchGameConfig = async (): Promise<GameConfig | null> => {
  try {
    const res = await fetch(`${API_URL}/api/config`);
    if (!res.ok) return null;
    const json = await res.json();
    if (!json.event) return null;
    return json as GameConfig;
  } catch {
    return null;
  }
};

export interface ReplayData {
  seed: number;
  level: string;
  ship: string;
  playerName: string;
  score: number;
  // Run-length encoded thrust input: [frames, pressed] pairs.
  inputs: [number, number][];
}

export const uploadReplay = async (data: ReplayData): Promise<string | null> => {
  try {
    const res = await fetch(`${API_URL}/api/replay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data }),
    });
    if (!res.ok) return null;
    return (await res.json()).id ?? null;
  } catch {
    return null;
  }
};

export const fetchReplay = async (id: string): Promise<ReplayData | null> => {
  try {
    const res = await fetch(`${API_URL}/api/replay?id=${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    return (await res.json()).data as ReplayData;
  } catch {
    return null;
  }
};
