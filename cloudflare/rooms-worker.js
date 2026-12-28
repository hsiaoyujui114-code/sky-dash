// Sky Dash multiplayer rooms on Cloudflare Workers + Durable Objects.
// Deployed as Worker "sky-dash-rooms" with Durable Object class
// Room (binding ROOMS, sqlite-backed migration v1).
//
//   WebSocket wss://sky-dash-rooms.hsiaoyujui114.workers.dev/room/<code>
//     ?name=<player>&color=<hex>&goal=<points>
//   First player in a room is the host. Message shapes match the old
//   PeerJS protocol so the game UI barely changed:
//     server -> client: welcome {id,isHost,state}, room_state {state},
//       player_updated {playerData}, game_started {startTime,seed},
//       game_over {winner,players}, player_left {playerId}
//     client -> server: update_state {progress,y,trophies},
//       start_race {}, set_goal {goal}
//   The server adjudicates the winner (first to reach the goal,
//   trophies break ties by adding 1000 each, same as the old host code).

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export class Room {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // ws -> playerId
    this.room = null; // { id, status, goal, hostId, players: {} }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.pathname.split("/").pop() || "room";
    const name = (url.searchParams.get("name") || "Player").slice(0, 30);
    const color = (url.searchParams.get("color") || "#38bdf8").slice(0, 16);
    const goal = Math.min(100000, Math.max(100, Number(url.searchParams.get("goal")) || 5000));

    if (!this.room) {
      this.room = { id: code, status: "waiting", goal, hostId: null, players: {} };
    }
    if (Object.keys(this.room.players).length >= 8) {
      return new Response("room full", { status: 409, headers: CORS });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const playerId = crypto.randomUUID().slice(0, 8);
    const isHost = !this.room.hostId;
    if (isHost) {
      this.room.hostId = playerId;
      this.room.goal = goal;
    }
    this.room.players[playerId] = {
      id: playerId,
      name,
      color,
      progress: 0,
      y: 300,
      trophies: 0,
      isFinished: false,
    };
    this.sessions.set(server, playerId);

    server.send(
      JSON.stringify({
        type: "welcome",
        id: playerId,
        isHost,
        state: this.publicState(),
      }),
    );
    this.broadcast({ type: "room_state", state: this.publicState() });

    server.addEventListener("message", (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      this.onMessage(playerId, data);
    });
    const leave = () => this.onLeave(server, playerId);
    server.addEventListener("close", leave);
    server.addEventListener("error", leave);

    return new Response(null, { status: 101, webSocket: client });
  }

  publicState() {
    return {
      id: this.room.id,
      status: this.room.status,
      goal: this.room.goal,
      hostId: this.room.hostId,
      players: this.room.players,
    };
  }

  broadcast(msg, exceptId) {
    const text = JSON.stringify(msg);
    for (const [ws, pid] of this.sessions) {
      if (pid === exceptId) continue;
      try {
        ws.send(text);
      } catch {
        /* socket already gone; close handler cleans up */
      }
    }
  }

  onMessage(playerId, data) {
    if (!this.room) return;
    if (data.type === "update_state") {
      const p = this.room.players[playerId];
      if (!p) return;
      p.progress = Number(data.progress) || 0;
      p.y = Number(data.y) || 300;
      p.trophies = Number(data.trophies) || 0;
      p.respawn = !!data.respawn;

      if (p.progress >= this.room.goal && !p.isFinished) {
        p.isFinished = true;
        if (this.room.status !== "finished") {
          this.room.status = "finished";
          let highest = -1;
          let winner = playerId;
          for (const player of Object.values(this.room.players)) {
            const finalScore = player.progress + player.trophies * 1000;
            if (finalScore > highest) {
              highest = finalScore;
              winner = player.id;
            }
          }
          this.broadcast({
            type: "game_over",
            winner,
            players: this.room.players,
          });
          return;
        }
      }
      this.broadcast(
        {
          type: "player_updated",
          playerData: {
            id: playerId,
            progress: p.progress,
            y: p.y,
            trophies: p.trophies,
          },
        },
        playerId,
      );
    } else if (data.type === "start_race" && playerId === this.room.hostId) {
      this.room.status = "playing";
      for (const p of Object.values(this.room.players)) {
        p.progress = 0;
        p.trophies = 0;
        p.isFinished = false;
      }
      this.broadcast({
        type: "game_started",
        startTime: Date.now() + 3000,
        seed: Math.floor(Math.random() * 233280),
      });
    } else if (data.type === "set_goal" && playerId === this.room.hostId) {
      this.room.goal = Math.min(100000, Math.max(100, Number(data.goal) || 5000));
      this.broadcast({ type: "room_state", state: this.publicState() });
    }
  }

  onLeave(ws, playerId) {
    if (!this.sessions.has(ws)) return;
    this.sessions.delete(ws);
    if (!this.room) return;
    delete this.room.players[playerId];
    if (this.room.hostId === playerId) {
      // Promote the next player so the room can still start.
      this.room.hostId = Object.keys(this.room.players)[0] || null;
    }
    if (Object.keys(this.room.players).length === 0) {
      this.room = null;
      return;
    }
    this.broadcast({ type: "player_left", playerId });
    this.broadcast({ type: "room_state", state: this.publicState() });
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([A-Za-z0-9-]{1,16})$/);
    if (!match) {
      return new Response(
        JSON.stringify({ ok: true, service: "sky-dash-rooms" }),
        { headers: { "Content-Type": "application/json", ...CORS } },
      );
    }
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426, headers: CORS });
    }
    const id = env.ROOMS.idFromName(match[1]);
    return env.ROOMS.get(id).fetch(request);
  },
};
