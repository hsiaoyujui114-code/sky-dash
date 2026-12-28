import { Difficulty, ScoreRecord, ShipType } from "./types";
import { getGameToken } from "./cloud";

// Leaderboard backend on Cloudflare Workers + D1
// (source: cloudflare/leaderboard-worker.js)
const LEADERBOARD_URL =
  "https://sky-dash-leaderboard.hsiaoyujui114.workers.dev";

export const sendGameStats = async (
  playerName: string,
  finalScore: number,
  level: Difficulty,
  currentShip: ShipType,
  getRank: (score: number) => { currentRank: { name: string } },
): Promise<void> => {
  if (!playerName.trim()) {
    console.warn("⚠️ Player name is empty, skipping API call");
    return;
  }

  const currentRankData = getRank(finalScore);

  const payload = {
    table: "leaderboard",
    data: {
      playerName: playerName.trim(),
      score: finalScore,
      level: level,
      ship: currentShip,
      date: new Date().toISOString(),
      rank: currentRankData.currentRank.name,
      token: getGameToken(),
    },
  };

  console.log("📤 Sending game stats:", payload);

  try {
    const response = await fetch(LEADERBOARD_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    console.log("✅ Game stats API response status:", response.status);
  } catch (error) {
    console.error("❌ Failed to send game stats:", error);
  }
};

const fetchFromLeaderboard = async (mode: string) => {
  const response = await fetch(`${LEADERBOARD_URL}?mode=${mode}`, {
    method: "GET",
  });
  if (!response.ok) throw new Error("fetch failed");
  return response.json();
};

export const fetchPlayerCount = async (): Promise<number> => {
  try {
    const json = await fetchFromLeaderboard("historical");
    console.log("playerCount raw response:", json);
    return json.totalPlayers ?? 0;
  } catch (error) {
    console.error("Failed to fetch player count:", error);
    return 0;
  }
};

export const fetchLeaderboard = async (
  mode: "daily" | "historical",
): Promise<ScoreRecord[]> => {
  try {
    const json = await fetchFromLeaderboard(mode);
    const rows: any[] = json.rows ?? json;
    // One row per player: their highest score only
    const bestByPlayer = new Map<string, any>();
    for (const entry of rows) {
      const prev = bestByPlayer.get(entry.playerName);
      if (!prev || entry.score > prev.score) bestByPlayer.set(entry.playerName, entry);
    }
    const uniquePlayers = Array.from(bestByPlayer.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    return uniquePlayers as ScoreRecord[];
  } catch (error) {
    console.error("Failed to fetch leaderboard:", error);
    return [];
  }
};
