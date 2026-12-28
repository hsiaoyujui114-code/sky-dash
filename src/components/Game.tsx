import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Trophy,
  Shield,
  Zap,
  Star,
  Crosshair,
  Play,
  Pause,
  RotateCcw,
  History,
  X,
  Flag,
  ChevronRight,
  Plane,
  Rocket,
  Orbit,
  Users,
  HelpCircle,
  Sparkles,
  Clock,
  Flame,
  Maximize,
  Smartphone,
  Coins,
} from "lucide-react";

import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  GRAVITY,
  THRUST,
  MAX_FALL_SPEED,
  MAX_RISE_SPEED,
  LEVELS,
  SHIPS,
  BACKGROUND_THEMES,
} from "./game/constants";
import {
  GameState,
  ItemType,
  Difficulty,
  ShipType,
  LevelConfig,
  ShipConfig,
  Player,
  Obstacle,
  ObstacleType,
  Item,
  Particle,
  Bullet,
  EnemyBullet,
  Boss,
  ScoreRecord,
} from "./game/types";
import { SeededRandom, generateWorldCode, codeToSeed } from "./game/utils";
import { playSound } from "./game/audio";
import { ShipPreviewCanvas } from "./game/ShipPreviewCanvas";
import {
  sendGameStats,
  fetchLeaderboard,
  fetchPlayerCount,
} from "./game/google";
import {
  fetchGameToken,
  fetchDailyChallenge,
  sendDailyScore,
  fetchProfile,
  updateProfile,
  fetchGameConfig,
  uploadReplay,
  fetchReplay,
  ACHIEVEMENT_DEFS,
  type Profile,
  type GameConfig,
  type DailyChallenge,
} from "./game/cloud";

export default function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scoreboardRef = useRef<HTMLDivElement>(null);
  const [gameState, setGameState] = useState<GameState>("name_input");
  const [rotateHintDismissed, setRotateHintDismissed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  // Refs so the game loop's stale closures always send the current
  // name/ship (update only re-creates when the level changes)
  const playerNameRef = useRef("");
  const currentShipRef = useRef<ShipType>("classic");
  // Random background theme, re-rolled at the start of every game
  const bgThemeRef = useRef(
    BACKGROUND_THEMES[Math.floor(Math.random() * BACKGROUND_THEMES.length)],
  );
  const [showInstructions, setShowInstructions] = useState(false);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [history, setHistory] = useState<ScoreRecord[]>([]);
  const [currentLevel, setCurrentLevel] = useState<Difficulty>("easy");
  const [currentShip, setCurrentShip] = useState<ShipType>("classic");
  const [progress, setProgress] = useState(0); // 0 to 100
  const [isPaused, setIsPaused] = useState(false);
  const [comboState, setComboState] = useState({ count: 0, timer: 0, multiplier: 1 });
  const [bossUi, setBossUi] = useState({ active: false, hp: 0, maxHp: 0, level: 1 });

  // Multiplayer state (Cloudflare Durable Object rooms over WebSocket;
  // replaced the old PeerJS peer-to-peer transport)
  const roomSocketRef = useRef<WebSocket | null>(null);
  const isHostRef = useRef(false);
  const myPlayerIdRef = useRef<string>("");

  const [roomId, setRoomId] = useState("");
  const [joinRoomIdInput, setJoinRoomIdInput] = useState("");
  const roomIdRef = useRef("");
  const isMultiplayerRef = useRef(false);
  const [playerName, setPlayerName] = useState("");
  const [roomState, setRoomState] = useState<any>(null);
  const roomStateRef = useRef<any>(null);
  const [multiplayerGoal, setMultiplayerGoal] = useState(5000);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [multiplayerWinner, setMultiplayerWinner] = useState<string | null>(
    null,
  );
  const [lastUpdate, setLastUpdate] = useState(0);
  const [isLobbyLoading, setIsLobbyLoading] = useState(false);
  const [copiedWorldCode, setCopiedWorldCode] = useState(false);
  const [worldCodeInput, setWorldCodeInput] = useState("");
  const otherPlayersRef = useRef<Record<string, any>>({});

  // Leaderboard states
  const [leaderboardData, setLeaderboardData] = useState<any[]>([]);
  const [leaderboardMode, setLeaderboardMode] = useState<
    "daily" | "historical"
  >("daily");
  const [totalPlayers, setTotalPlayers] = useState<number>(0);

  // Cloudflare extras: daily challenge, profile, config, replay
  const [dailyChallenge, setDailyChallenge] = useState<DailyChallenge | null>(null);
  const dailyModeRef = useRef(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [gameConfig, setGameConfig] = useState<GameConfig | null>(null);
  const gameConfigRef = useRef<GameConfig | null>(null);
  const coinsThisRunRef = useRef(0);
  const bossKilledRef = useRef(false);
  const maxComboRef = useRef(0);
  const replayInputsRef = useRef<[number, number][]>([]);
  const replayModeRef = useRef(false);
  const replayQueueRef = useRef<[number, number][]>([]);
  const [replayLink, setReplayLink] = useState<string>("");

  // Powerup timers (in frames, 60fps)
  const [powerups, setPowerups] = useState({
    shield: 0,
    boost: 0,
    doubleScore: 0,
    weapon: 0,
    star: 0,
    slow: 0,
  });

  const requestRef = useRef<number>();
  const isThrusting = useRef(false);

  const playerRef = useRef<Player>({
    x: 100,
    y: CANVAS_HEIGHT / 2,
    width: SHIPS["classic"].width,
    height: SHIPS["classic"].height,
    vy: 0,
  });

  const obstaclesRef = useRef<Obstacle[]>([]);
  const itemsRef = useRef<Item[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const floatTextsRef = useRef<
    { x: number; y: number; life: number; maxLife: number; text: string; color: string; size: number }[]
  >([]);
  const bulletsRef = useRef<Bullet[]>([]);
  const enemyBulletsRef = useRef<EnemyBullet[]>([]);
  const countdownIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const frameCountRef = useRef(0);
  const scoreRef = useRef(0);
  const trophiesRef = useRef(0);
  const speedRef = useRef(LEVELS["easy"].baseSpeed);
  const obstacleIdCounter = useRef(0);
  const itemIdCounter = useRef(0);
  const bulletIdCounter = useRef(0);
  const enemyBulletIdCounter = useRef(0);
  const portalTimerRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);
  // Adaptive quality: slow devices (phones) drop expensive canvas effects
  const lowQualityRef = useRef(false);
  const frameTimeEmaRef = useRef(16);
  const comboRef = useRef({ count: 0, timer: 0, maxTimer: 240 });
  const bossRef = useRef<Boss>({
    active: false,
    entering: false,
    x: CANVAS_WIDTH + 120,
    y: CANVAS_HEIGHT / 2 - 48,
    width: 96,
    height: 96,
    vy: 2.2,
    hp: 12,
    maxHp: 12,
    level: 1,
    attackTimer: 0,
    hitFlash: 0,
  });
  const nextBossScoreRef = useRef(2000);
  const nextLaserScoreRef = useRef(3000);
  const bossBannerTimerRef = useRef(0);
  const bossWeaponDropTimerRef = useRef(0);

  const powerupsRef = useRef({
    shield: 0,
    boost: 0,
    doubleScore: 0,
    weapon: 0,
    star: 0,
    slow: 0,
  });

  const currentSeedRef = useRef<number>(Math.floor(Math.random() * 233280));
  const rngRef = useRef<SeededRandom>(new SeededRandom(currentSeedRef.current));
  const isPlayingRef = useRef(false);
  const lastTimeRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);

  const yHistoryRef = useRef<number[]>([]);
  const teleportAnimRef = useRef({
    active: false,
    timer: 0,
    x: 0,
    y: 0,
    targetY: 0,
  });

  const startGameRef = useRef<any>(null);

  // Load history and ship on mount
  useEffect(() => {
    fetchDailyChallenge().then(setDailyChallenge);
    fetchGameConfig().then((cfg) => {
      setGameConfig(cfg);
      gameConfigRef.current = cfg;
    });
    // Replay link (?replay=<id>): load and play it back
    const replayId = new URLSearchParams(window.location.search).get("replay");
    if (replayId) {
      fetchReplay(replayId).then((replay) => {
        if (!replay) return;
        replayModeRef.current = true;
        replayQueueRef.current = [...replay.inputs];
        currentSeedRef.current = replay.seed;
        setCurrentShip(replay.ship as ShipType);
        startGameRef.current?.(replay.level as Difficulty, true, false);
      });
    }
  }, []);

  useEffect(() => {
    if (playerName.trim()) {
      fetchProfile(playerName.trim()).then(setProfile);
    }
  }, [playerName]);

  useEffect(() => {
    playerNameRef.current = playerName;
  }, [playerName]);

  useEffect(() => {
    currentShipRef.current = currentShip;
  }, [currentShip]);

  useEffect(() => {
    const savedHistory = localStorage.getItem("skyDashHistoryV2");
    if (savedHistory) {
      try {
        const parsed = JSON.parse(savedHistory);
        setHistory(parsed);
        if (parsed.length > 0) {
          setHighScore(Math.max(...parsed.map((r: ScoreRecord) => r.score)));
        }
      } catch (e) {
        console.error("Failed to parse history", e);
      }
    }

    const savedShip = localStorage.getItem("skyDashShip");
    if (savedShip && SHIPS[savedShip as ShipType]) {
      setCurrentShip(savedShip as ShipType);
      playerRef.current.width = SHIPS[savedShip as ShipType].width;
      playerRef.current.height = SHIPS[savedShip as ShipType].height;
    }
  }, []);

  const selectShip = (shipId: ShipType) => {
    playSound("select");
    setCurrentShip(shipId);
    localStorage.setItem("skyDashShip", shipId);
    playerRef.current.width = SHIPS[shipId].width;
    playerRef.current.height = SHIPS[shipId].height;
  };

  const getRank = (currentScore: number) => {
    const ranks = [
      {
        name: "Bronze",
        threshold: 0,
        color: "text-orange-700",
        from: "from-orange-800",
        to: "to-orange-600",
      },
      {
        name: "Silver",
        threshold: 1000,
        color: "text-slate-400",
        from: "from-slate-500",
        to: "to-slate-300",
      },
      {
        name: "Gold",
        threshold: 3000,
        color: "text-yellow-400",
        from: "from-yellow-600",
        to: "to-yellow-400",
      },
      {
        name: "Platinum",
        threshold: 6000,
        color: "text-cyan-400",
        from: "from-cyan-600",
        to: "to-cyan-400",
      },
      {
        name: "Diamond",
        threshold: 10000,
        color: "text-blue-400",
        from: "from-blue-600",
        to: "to-blue-400",
      },
      {
        name: "Master",
        threshold: 15000,
        color: "text-purple-500",
        from: "from-purple-700",
        to: "to-purple-500",
      },
      {
        name: "Grandmaster",
        threshold: 25000,
        color: "text-red-500",
        from: "from-red-700",
        to: "to-red-500",
      },
    ];
    let currentRank = ranks[0];
    let nextRank = ranks[1];
    for (let i = 0; i < ranks.length; i++) {
      if (currentScore >= ranks[i].threshold) {
        currentRank = ranks[i];
        nextRank = ranks[i + 1] || ranks[i];
      }
    }
    let progress = 100;
    if (nextRank !== currentRank) {
      progress =
        ((currentScore - currentRank.threshold) /
          (nextRank.threshold - currentRank.threshold)) *
        100;
    }
    return { currentRank, nextRank, progress };
  };

  const sendGameStatsToGoogleAppsScript = useCallback(
    async (finalScore: number, level: Difficulty) => {
      await sendGameStats(
        playerNameRef.current,
        finalScore,
        level,
        currentShipRef.current,
        getRank,
      );
    },
    [getRank],
  );

  const fetchLeaderboardData = useCallback(async () => {
    const data = await fetchLeaderboard(leaderboardMode);
    setLeaderboardData(data);
  }, [leaderboardMode]);

  const ROOMS_URL = "wss://sky-dash-rooms.hsiaoyujui114.workers.dev";

  const clientHandleData = (data: any) => {
    if (data.type === "welcome") {
      myPlayerIdRef.current = data.id;
      isHostRef.current = data.isHost;
      setRoomState(data.state);
      roomStateRef.current = data.state;
      otherPlayersRef.current = data.state.players;
      if (data.state.goal) setMultiplayerGoal(data.state.goal);
      setIsLobbyLoading(false);
    } else if (data.type === "room_state") {
      setRoomState(data.state);
      roomStateRef.current = data.state;
      if (data.state.goal) {
        setMultiplayerGoal(data.state.goal);
      }
      // Host may have been promoted to us after the old host left.
      if (data.state.hostId) {
        isHostRef.current = data.state.hostId === myPlayerIdRef.current;
      }
      otherPlayersRef.current = data.state.players;
    } else if (data.type === "player_updated") {
      otherPlayersRef.current[data.playerData.id] = {
        ...otherPlayersRef.current[data.playerData.id],
        ...data.playerData,
      };
      setLastUpdate(Date.now());
    } else if (data.type === "game_started") {
      setGameState("multiplayer_playing");
      const startTime = data.startTime;
      const seed = data.seed;
      const now = Date.now();
      if (startTime > now) {
        setCountdown(Math.ceil((startTime - now) / 1000));
        const interval = setInterval(() => {
          const currentNow = Date.now();
          if (startTime > currentNow) {
            setCountdown(Math.ceil((startTime - currentNow) / 1000));
          } else {
            setCountdown(null);
            clearInterval(interval);
            if (startGameRef.current) {
              currentSeedRef.current = seed;
              startGameRef.current("medium", true, true);
            }
          }
        }, 100);
        countdownIntervalRef.current = interval;
      } else {
        setCountdown(null);
        if (startGameRef.current) {
          currentSeedRef.current = seed;
          startGameRef.current("medium", true, true);
        }
      }
    } else if (data.type === "game_over") {
      isPlayingRef.current = false;
      setMultiplayerWinner(data.winner);
      setGameState("multiplayer_gameover");
      otherPlayersRef.current = data.players;
    } else if (data.type === "player_left") {
      const newState = { ...roomStateRef.current };
      if (newState.players) delete newState.players[data.playerId];
      setRoomState(newState);
      roomStateRef.current = newState;
      otherPlayersRef.current = newState.players;
    }
  };

  const connectRoom = (code: string) => {
    setIsLobbyLoading(true);
    const params = new URLSearchParams({
      name: playerName || "Player",
      color: SHIPS[currentShip].baseColor,
      goal: String(multiplayerGoal),
    });
    const ws = new WebSocket(`${ROOMS_URL}/room/${code}?${params}`);
    roomSocketRef.current = ws;
    setRoomId(code);
    roomIdRef.current = code;
    ws.onmessage = (event) => {
      try {
        clientHandleData(JSON.parse(event.data));
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onerror = () => {
      setIsLobbyLoading(false);
      alert("Failed to connect to the room server.");
    };
    ws.onclose = () => {
      if (roomSocketRef.current === ws) roomSocketRef.current = null;
    };
  };

  const createRoom = () => {
    const shortCode = String(Math.floor(Math.random() * 10000)).padStart(
      4,
      "0",
    );
    connectRoom(shortCode);
  };

  const joinRoom = () => {
    connectRoom(joinRoomIdInput.trim());
  };

  const startRaceMultiplayer = () => {
    if (!isHostRef.current || !roomSocketRef.current) return;
    roomSocketRef.current.send(JSON.stringify({ type: "start_race" }));
  };

  const startDailyChallenge = async () => {
    const daily = dailyChallenge ?? (await fetchDailyChallenge());
    if (!daily) {
      alert("每日挑戰載入失敗，請檢查網路後再試。");
      return;
    }
    setDailyChallenge(daily);
    dailyModeRef.current = true;
    currentSeedRef.current = daily.seed;
    startGame("medium", true, false);
  };

  const saveScore = (newScore: number) => {
    if (newScore === 0) return;

    const { currentRank } = getRank(newScore);
    const newRecord: ScoreRecord = {
      score: newScore,
      level: LEVELS[currentLevel].name,
      rank: currentRank.name,
      date: new Date().toLocaleString(),
    };

    setHistory((prev) => {
      const updated = [newRecord, ...prev].slice(0, 100);
      localStorage.setItem("skyDashHistoryV2", JSON.stringify(updated));
      return updated;
    });
  };

  const copyWorldCode = () => {
    const code = generateWorldCode(currentSeedRef.current);
    navigator.clipboard.writeText(code).then(() => {
      setCopiedWorldCode(true);
      setTimeout(() => setCopiedWorldCode(false), 2000);
    });
  };

  const getComboMultiplier = (count: number) => {
    if (count >= 15) return 3;
    if (count >= 10) return 2.5;
    if (count >= 6) return 2;
    if (count >= 3) return 1.5;
    return 1;
  };

  const triggerCombo = () => {
    comboRef.current.count += 1;
    maxComboRef.current = Math.max(maxComboRef.current, comboRef.current.count);
    comboRef.current.timer = comboRef.current.maxTimer;
    const multiplier = getComboMultiplier(comboRef.current.count);
    setComboState({
      count: comboRef.current.count,
      timer: comboRef.current.timer,
      multiplier,
    });
    return multiplier;
  };

  const togglePause = useCallback(() => {
    if (!isPlayingRef.current || isMultiplayerRef.current) return;
    const nextPaused = !isPausedRef.current;
    isPausedRef.current = nextPaused;
    setIsPaused(nextPaused);
    isThrusting.current = false;
    if (!nextPaused) {
      lastTimeRef.current = performance.now();
      accumulatorRef.current = 0;
    }
  }, []);

  const exitSinglePlayerGame = () => {
    isPlayingRef.current = false;
    isPausedRef.current = false;
    setIsPaused(false);
    bossRef.current.active = false;
    setBossUi({ active: false, hp: 0, maxHp: 0, level: 1 });
    sendGameStatsToGoogleAppsScript(scoreRef.current, currentLevel);
    setGameState("level_select");
  };

  const startGame = (
    level: Difficulty,
    keepSeed: boolean = false,
    isMultiplayer: boolean = false,
  ) => {
    isMultiplayerRef.current = isMultiplayer;
    // Anti-cheat: get a signed start token for the score POST
    fetchGameToken();
    if (!keepSeed) {
      currentSeedRef.current = Math.floor(Math.random() * 233280);
    }
    rngRef.current = new SeededRandom(currentSeedRef.current);
    coinsThisRunRef.current = 0;
    bossKilledRef.current = false;
    maxComboRef.current = 0;
    replayInputsRef.current = [];
    setReplayLink("");
    // Every game gets a random background theme (an active event can
    // force a scene; daily challenge seed also fixes the scene)
    const forcedScene = gameConfigRef.current?.event.forceScene;
    const forced = forcedScene
      ? BACKGROUND_THEMES.find((t) => t.scene === forcedScene)
      : undefined;
    bgThemeRef.current =
      forced ??
      (dailyModeRef.current
        ? BACKGROUND_THEMES[currentSeedRef.current % BACKGROUND_THEMES.length]
        : BACKGROUND_THEMES[Math.floor(Math.random() * BACKGROUND_THEMES.length)]);

    yHistoryRef.current = [];
    teleportAnimRef.current = {
      active: false,
      timer: 0,
      x: 0,
      y: 0,
      targetY: 0,
    };

    setCurrentLevel(level);
    playerRef.current = {
      x: 100,
      y: CANVAS_HEIGHT / 2,
      width: SHIPS[currentShip].width,
      height: SHIPS[currentShip].height,
      vy: 0,
    };
    obstaclesRef.current = [];
    itemsRef.current = [];
    particlesRef.current = [];
    floatTextsRef.current = [];
    bulletsRef.current = [];
    enemyBulletsRef.current = [];
    frameCountRef.current = 0;
    scoreRef.current = 0;
    trophiesRef.current = 0;
    speedRef.current = LEVELS[level].baseSpeed;
    portalTimerRef.current = null;
    isPausedRef.current = false;
    setIsPaused(false);
    comboRef.current = { count: 0, timer: 0, maxTimer: 240 };
    setComboState({ count: 0, timer: 0, multiplier: 1 });
    bossRef.current = {
      active: false,
      entering: false,
      x: CANVAS_WIDTH + 120,
      y: CANVAS_HEIGHT / 2 - 48,
      width: 96,
      height: 96,
      vy: 2.2,
      hp: 12,
      maxHp: 12,
      level: 1,
      attackTimer: 0,
      hitFlash: 0,
    };
    setBossUi({ active: false, hp: 0, maxHp: 0, level: 1 });
    nextBossScoreRef.current = 2000;
    nextLaserScoreRef.current = 3000;
    bossBannerTimerRef.current = 0;
    bossWeaponDropTimerRef.current = 0;
    powerupsRef.current = {
      shield: 0,
      boost: 0,
      doubleScore: 0,
      weapon: 0,
      star: 0,
      slow: 0,
    };
    setScore(0);
    setProgress(0);
    setPowerups({
      shield: 0,
      boost: 0,
      doubleScore: 0,
      weapon: 0,
      star: 0,
      slow: 0,
    });
    isPlayingRef.current = true;
    setGameState(isMultiplayer ? "multiplayer_playing" : "playing");
    lastTimeRef.current = performance.now();
    accumulatorRef.current = 0;
  };

  useEffect(() => {
    startGameRef.current = startGame;
  }, [startGame]);

  const spawnParticles = (
    x: number,
    y: number,
    color: string,
    count: number,
  ) => {
    for (let i = 0; i < count; i++) {
      particlesRef.current.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 10,
        vy: (Math.random() - 0.5) * 10,
        life: 1,
        maxLife: 20 + Math.random() * 20,
        color,
        size: Math.random() * 4 + 2,
      });
    }
  };

  // Floating score text (e.g. "+100", "+1500"): rises and fades
  const spawnFloatText = (
    x: number,
    y: number,
    text: string,
    color: string,
    size: number = 18,
  ) => {
    floatTextsRef.current.push({ x, y, life: 0, maxLife: 55, text, color, size });
    if (floatTextsRef.current.length > 12) {
      floatTextsRef.current.splice(0, floatTextsRef.current.length - 12);
    }
  };

  const defeatBoss = () => {
    const boss = bossRef.current;
    if (!boss.active) return;
    const bossCenterX = boss.x + boss.width / 2;
    const bossCenterY = boss.y + boss.height / 2;
    spawnParticles(bossCenterX, bossCenterY, "#f97316", 60);
    spawnParticles(bossCenterX, bossCenterY, "#fbbf24", 40);
    playSound("victory");
    const comboMult = triggerCombo();
    const baseReward = 1500 * boss.level;
    const reward = Math.round(
      baseReward * (powerupsRef.current.doubleScore > 0 ? 2 : 1) * comboMult,
    );
    scoreRef.current += reward;
    trophiesRef.current += 1;
    setScore(scoreRef.current);
    spawnFloatText(bossCenterX, bossCenterY - 60, `+${reward}`, "#fbbf24", 26);
    // Drop a bonus trophy item where the boss was defeated
    itemsRef.current.push({
      id: itemIdCounter.current++,
      x: Math.min(CANVAS_WIDTH - 40, bossCenterX),
      y: bossCenterY,
      radius: 15,
      type: "trophy",
    });
    boss.active = false;
    enemyBulletsRef.current = [];
    nextBossScoreRef.current = Math.floor(scoreRef.current / 2000) * 2000 + 2000;
    setBossUi({ active: false, hp: 0, maxHp: 0, level: boss.level });
  };

  const update = useCallback(() => {
    if (!isPlayingRef.current) return;
    if (!isPlayingRef.current || isPausedRef.current) return;

    const player = playerRef.current;
    const pUps = powerupsRef.current;
    const config = LEVELS[currentLevel];

    frameCountRef.current++;

    // Replay: play back recorded thrust, or record this run's thrust
    // (run-length encoded [frames, pressed] pairs)
    if (replayModeRef.current) {
      const head = replayQueueRef.current[0];
      if (head) {
        isThrusting.current = head[1] === 1;
        head[0] -= 1;
        if (head[0] <= 0) replayQueueRef.current.shift();
      } else {
        isThrusting.current = false;
      }
    } else if (!isMultiplayerRef.current) {
      const pressed = isThrusting.current ? 1 : 0;
      const inputs = replayInputsRef.current;
      const last = inputs[inputs.length - 1];
      if (last && last[1] === pressed) last[0] += 1;
      else inputs.push([1, pressed]);
    }

    if (bossBannerTimerRef.current > 0) {
      bossBannerTimerRef.current--;
    }
    // Update Combo timer
    if (comboRef.current.timer > 0) {
      comboRef.current.timer--;
      if (comboRef.current.timer === 0) {
        comboRef.current.count = 0;
        setComboState({ count: 0, timer: 0, multiplier: 1 });
      } else if (frameCountRef.current % 6 === 0) {
        setComboState({
          count: comboRef.current.count,
          timer: comboRef.current.timer,
          multiplier: getComboMultiplier(comboRef.current.count),
        });
      }
    }

    // Check portal survival reward
    if (portalTimerRef.current !== null && frameCountRef.current >= portalTimerRef.current) {
      scoreRef.current += 1000;
      setScore(scoreRef.current);
      portalTimerRef.current = null;
    }

    // Update Progress (Rank)
    if (frameCountRef.current % 10 === 0) {
      const { progress: rankProgress } = getRank(scoreRef.current);
      setProgress(rankProgress);
    }

    // Decrease powerup timers
    let prevShield = pUps.shield;
    let prevBoost = pUps.boost;
    let prevDoubleScore = pUps.doubleScore;
    let prevStar = pUps.star;
    let prevSlow = pUps.slow;
    let prevWeapon = pUps.weapon;

    if (pUps.shield > 0) pUps.shield--;
    if (pUps.boost > 0) pUps.boost--;
    if (pUps.doubleScore > 0) pUps.doubleScore--;
    if (pUps.star > 0) pUps.star--;
    if (pUps.slow > 0) pUps.slow--;
    if (pUps.weapon > 0) {
      pUps.weapon--;
      // Auto shoot every 15 frames
      if (pUps.weapon % 15 === 0) {
        bulletsRef.current.push({
          id: bulletIdCounter.current++,
          x: player.x + player.width,
          y: player.y + player.height / 2 - 2,
          vx: 15,
          width: 20,
          height: 4,
        });
        playSound("shoot");
      }
    }

    if (
      (pUps.shield === 0 && prevShield > 0) ||
      (pUps.boost === 0 && prevBoost > 0) ||
      (pUps.doubleScore === 0 && prevDoubleScore > 0) ||
      (pUps.star === 0 && prevStar > 0) ||
      (pUps.slow === 0 && prevSlow > 0) ||
      (pUps.weapon === 0 && prevWeapon > 0)
    ) {
      setPowerups({ ...pUps });
    } else if (
      frameCountRef.current % 10 === 0 &&
      (pUps.shield > 0 ||
        pUps.boost > 0 ||
        pUps.doubleScore > 0 ||
        pUps.star > 0 ||
        pUps.slow > 0 ||
        pUps.weapon > 0)
    ) {
      setPowerups({ ...pUps });
    }

    // Base speed increases slightly over time, Boost adds temporary massive speed, Slow reduces speed
    const currentSpeed =
      (speedRef.current + (pUps.boost > 0 ? 10 : 0)) *
      (pUps.slow > 0 ? 0.5 : 1);

    if (frameCountRef.current % 300 === 0) {
      speedRef.current += 0.2; // Speed increases endlessly
    }

    if (frameCountRef.current % 10 === 0) {
      scoreRef.current += pUps.doubleScore > 0 ? 2 : 1;
      setScore(scoreRef.current);
      yHistoryRef.current.push(player.y);
      if (yHistoryRef.current.length > 100) {
        yHistoryRef.current.shift();
      }
    }

    // Player movement
    // First 2 seconds (120 frames at 60fps) = no gravity
    const isGracePeriod = frameCountRef.current < 120;

    if (isThrusting.current) {
      player.vy += THRUST;
      if (frameCountRef.current % 3 === 0) {
        particlesRef.current.push({
          x: player.x,
          y: player.y + player.height,
          vx: -currentSpeed + (Math.random() - 0.5) * 2,
          vy: Math.random() * 2 + 1,
          life: 1,
          maxLife: 15,
          color: pUps.boost > 0 ? "#38bdf8" : "#f97316",
          size: Math.random() * 3 + 2,
        });
      }
    } else if (!isGracePeriod) {
      player.vy += GRAVITY;
    } else {
      // During grace period, if not thrusting, slowly return to center or stay put
      player.vy *= 0.9; // dampen velocity
    }

    player.vy = Math.max(MAX_RISE_SPEED, Math.min(MAX_FALL_SPEED, player.vy));
    player.y += player.vy;

    // Boundaries
    if (player.y < 0) {
      player.y = 0;
      player.vy = 0;
    } else if (player.y + player.height > CANVAS_HEIGHT) {
      player.y = CANVAS_HEIGHT - player.height;
      player.vy = 0;
      if (
        pUps.shield <= 0 &&
        pUps.boost <= 0 &&
        pUps.star <= 0 &&
        !isGracePeriod
      ) {
        gameOver();
        return;
      } else if (!isGracePeriod) {
        player.vy = -10;
      }
    }

    // Boss Spawn Check (Singleplayer, every 2000 points, Hard+ only)
    // 只有困難(Hard)、專家(Expert)、瘋狂(Insane)才有 Boss；簡單、普通、地城沒有
    const isBossLevel =
      currentLevel === "hard" ||
      currentLevel === "expert" ||
      currentLevel === "insane";
    if (
      !isMultiplayerRef.current &&
      isBossLevel &&
      !bossRef.current.active &&
      scoreRef.current >= nextBossScoreRef.current
    ) {
      const bossLevel = Math.max(1, Math.floor(nextBossScoreRef.current / 2000));
      const maxHp = 10 + bossLevel * 4;
      bossRef.current = {
        active: true,
        entering: true,
        x: CANVAS_WIDTH + 100,
        y: CANVAS_HEIGHT / 2 - 48,
        width: 96,
        height: 96,
        vy: 2 + Math.min(2, bossLevel * 0.3),
        hp: maxHp,
        maxHp,
        level: bossLevel,
        attackTimer: 45,
        hitFlash: 0,
      };
      bossBannerTimerRef.current = 120;
      bossWeaponDropTimerRef.current = 60;
      setBossUi({ active: true, hp: maxHp, maxHp, level: bossLevel });
    }

    // Laser gate: one every 3000 points (3000, 6000, 9000, ...)
    // 不再隨機出現，改成每 3000 分固定來一道
    if (
      !isGracePeriod &&
      scoreRef.current >= nextLaserScoreRef.current
    ) {
      obstaclesRef.current.push({
        id: obstacleIdCounter.current++,
        x: CANVAS_WIDTH,
        y: 0,
        width: 22,
        height: CANVAS_HEIGHT,
        type: "laser",
        laserPeriod: 120,
        laserTimer: Math.floor(rngRef.current.next() * 45),
        laserActive: false,
      });
      nextLaserScoreRef.current =
        Math.floor(scoreRef.current / 3000) * 3000 + 3000;
    }

    // Spawn Obstacles (start spawning after grace period; reduced rate during Boss fight)
    const obstacleFreq = Math.max(
      15,
      config.obstacleFrequency - Math.floor(speedRef.current),
    );
    const shouldSpawnObstacle =
      !isGracePeriod &&
      frameCountRef.current % (bossRef.current.active ? obstacleFreq * 2 : obstacleFreq) === 0;
    if (shouldSpawnObstacle) {
      const typeRand = rngRef.current.next();
      let width = 40 + rngRef.current.next() * 40;
      let height = 100 + rngRef.current.next() * 150;
      let y = 0;
      const newObs: Obstacle = {
        id: obstacleIdCounter.current++,
        x: CANVAS_WIDTH,
        y,
        width,
        height,
        type: "floating",
      };
      if (typeRand < 0.24) {
        newObs.type = "top";
        newObs.y = 0;
      } else if (typeRand < 0.48) {
        newObs.type = "bottom";
        newObs.y = CANVAS_HEIGHT - height;
      } else if (typeRand < 0.68) {
        newObs.type = "floating";
        newObs.height = 40 + rngRef.current.next() * 60;
        newObs.y = rngRef.current.next() * (CANVAS_HEIGHT - newObs.height);
      } else if (typeRand < 0.84) {
        // Vertically moving pillar: only from 1500 points
        // 1500 分之前先用一般浮動障礙代替，不會一開場就出現
        // 簡單版：移得慢一半、個子小一點、上下活動範圍也縮小，比較好閃
        if (scoreRef.current >= 1500) {
          newObs.type = "moving";
          newObs.width = 32 + rngRef.current.next() * 16;
          newObs.height = 45 + rngRef.current.next() * 30;
          newObs.minY = 60;
          newObs.maxY = CANVAS_HEIGHT - newObs.height - 60;
          newObs.y =
            newObs.minY +
            rngRef.current.next() * Math.max(10, newObs.maxY - newObs.minY);
          newObs.vy =
            (rngRef.current.next() < 0.5 ? 1 : -1) *
            (1.0 + rngRef.current.next() * 0.8);
        } else {
          newObs.type = "floating";
          newObs.height = 40 + rngRef.current.next() * 60;
          newObs.y = rngRef.current.next() * (CANVAS_HEIGHT - newObs.height);
        }
      } else {
        // Homing warning missile from right edge
        newObs.type = "homing_missile";
        newObs.x = CANVAS_WIDTH - 42;
        newObs.width = 44;
        newObs.height = 18;
        newObs.y = Math.max(
          30,
          Math.min(CANVAS_HEIGHT - 48, player.y + player.height / 2 - 9),
        );
        newObs.warningTimer = 75;
      }
      obstaclesRef.current.push(newObs);
    }

    // Guarantee periodic weapon drops during Boss fight
    if (bossRef.current.active) {
      if (pUps.weapon <= 60) {
        bossWeaponDropTimerRef.current--;
        if (bossWeaponDropTimerRef.current <= 0) {
          itemsRef.current.push({
            id: itemIdCounter.current++,
            x: CANVAS_WIDTH,
            y: 80 + rngRef.current.next() * (CANVAS_HEIGHT - 160),
            radius: 15,
            type: "weapon",
          });
          bossWeaponDropTimerRef.current = 210;
        }
      } else {
        bossWeaponDropTimerRef.current = 120;
      }
    }

    // Spawn Items (start spawning after grace period)
    if (!isGracePeriod && frameCountRef.current % 120 === 0) {
      const rand = rngRef.current.next();
      let type: ItemType = "coin";

      if (rand < 0.08) type = "shield";
      else if (rand < 0.16) type = "boost";
      else if (rand < 0.24) type = "weapon";
      else if (rand < 0.32) type = "star";
      else if (rand < 0.4) type = "slow";
      else if (rand < 0.48) type = "missile";
      else if (rand < 0.56) type = "portal";
      else if (rand < 0.66) type = "double_score";
      else if (rand < 0.76) type = "trophy";

      itemsRef.current.push({
        id: itemIdCounter.current++,
        x: CANVAS_WIDTH,
        y: 50 + rngRef.current.next() * (CANVAS_HEIGHT - 100),
        radius: 15,
        type,
      });
    }

    // Update Boss
    if (bossRef.current.active) {
      const boss = bossRef.current;
      if (boss.hitFlash > 0) boss.hitFlash--;
      // Hurt smoke: below half HP the Boss leaks grey smoke
      if (
        !boss.entering &&
        boss.hp < boss.maxHp / 2 &&
        frameCountRef.current % 12 === 0
      ) {
        spawnParticles(
          boss.x + Math.random() * boss.width,
          boss.y + Math.random() * boss.height * 0.6,
          "#9ca3af",
          2,
        );
      }
      if (boss.entering) {
        boss.x -= 3.5;
        if (boss.x <= CANVAS_WIDTH - 140) {
          boss.x = CANVAS_WIDTH - 140;
          boss.entering = false;
        }
      } else {
        boss.y += boss.vy;
        if (boss.y <= 30) {
          boss.y = 30;
          boss.vy = Math.abs(boss.vy);
        } else if (boss.y + boss.height >= CANVAS_HEIGHT - 30) {
          boss.y = CANVAS_HEIGHT - 30 - boss.height;
          boss.vy = -Math.abs(boss.vy);
        }
        boss.attackTimer--;
        if (boss.attackTimer <= 0) {
          const bossCenterY = boss.y + boss.height / 2;
          const playerCenterY = player.y + player.height / 2;
          const dx = player.x + player.width / 2 - boss.x;
          const dy = playerCenterY - bossCenterY;
          const orbSpeed = 6.5 + Math.min(3, boss.level * 0.5);
          // Aimed central orb + spread orbs on higher levels
          const angles = boss.level >= 2 ? [-0.22, 0, 0.22] : [-0.15, 0.15];
          const baseAngle = Math.atan2(dy, dx);
          angles.forEach((offset) => {
            const ang = baseAngle + offset;
            enemyBulletsRef.current.push({
              id: enemyBulletIdCounter.current++,
              x: boss.x,
              y: bossCenterY,
              vx: Math.cos(ang) * orbSpeed,
              vy: Math.sin(ang) * orbSpeed,
              radius: 8,
            });
          });
          boss.attackTimer = Math.max(45, 85 - boss.level * 8);
        }
      }
      // Player collision with Boss body
      if (
        player.x < boss.x + boss.width &&
        player.x + player.width > boss.x &&
        player.y < boss.y + boss.height &&
        player.y + player.height > boss.y
      ) {
        if (pUps.boost > 0 || pUps.star > 0) {
          if (boss.hitFlash === 0) {
            boss.hp -= 2;
            boss.hitFlash = 15;
            spawnParticles(boss.x + boss.width / 2, boss.y + boss.height / 2, "#fbbf24", 20);
            playSound("explosion");
            if (boss.hp <= 0) {
              bossKilledRef.current = true;
              defeatBoss();
            } else {
              setBossUi({ active: true, hp: boss.hp, maxHp: boss.maxHp, level: boss.level });
            }
          }
        } else if (pUps.shield > 0) {
          pUps.shield = 0;
          pUps.star = Math.max(pUps.star, 30);
          setPowerups({ ...pUps });
          spawnParticles(player.x + player.width / 2, player.y + player.height / 2, "#3b82f6", 30);
          playSound("explosion");
        } else {
          gameOver();
          return;
        }
      }
    }

    // Update Enemy Bullets (Boss projectiles)
    for (let i = enemyBulletsRef.current.length - 1; i >= 0; i--) {
      const eb = enemyBulletsRef.current[i];
      eb.x += eb.vx;
      eb.y += eb.vy;
      const distX = Math.abs(player.x + player.width / 2 - eb.x);
      const distY = Math.abs(player.y + player.height / 2 - eb.y);
      if (
        distX < player.width / 2 + eb.radius &&
        distY < player.height / 2 + eb.radius
      ) {
        if (pUps.shield > 0 || pUps.boost > 0 || pUps.star > 0) {
          spawnParticles(eb.x, eb.y, "#f43f5e", 15);
          playSound("explosion");
          enemyBulletsRef.current.splice(i, 1);
          if (pUps.shield > 0 && pUps.boost <= 0 && pUps.star <= 0) {
            pUps.shield = 0;
            setPowerups({ ...pUps });
          }
          continue;
        } else {
          gameOver();
          return;
        }
      }
      if (
        eb.x < -eb.radius ||
        eb.x > CANVAS_WIDTH + eb.radius ||
        eb.y < -eb.radius ||
        eb.y > CANVAS_HEIGHT + eb.radius
      ) {
        enemyBulletsRef.current.splice(i, 1);
      }
    }

    // Update Bullets
    for (let i = bulletsRef.current.length - 1; i >= 0; i--) {
      const bullet = bulletsRef.current[i];
      bullet.x += bullet.vx;

      // Check bullet collision with Boss
      let hit = false;
      if (bossRef.current.active) {
        const boss = bossRef.current;
        if (
          bullet.x < boss.x + boss.width &&
          bullet.x + bullet.width > boss.x &&
          bullet.y < boss.y + boss.height &&
          bullet.y + bullet.height > boss.y
        ) {
          const dmg = bullet.type === "missile" ? 4 : 1;
          boss.hp -= dmg;
          boss.hitFlash = 6;
          spawnParticles(bullet.x + bullet.width, bullet.y, "#f97316", 12);
          playSound("explosion");
          if (boss.hp <= 0) {
              bossKilledRef.current = true;
            defeatBoss();
          } else {
            setBossUi({ active: true, hp: boss.hp, maxHp: boss.maxHp, level: boss.level });
          }
          hit = true;
        }
      }
      // Check bullet collision with obstacles
      if (!hit) {
        for (let j = obstaclesRef.current.length - 1; j >= 0; j--) {
          const obs = obstaclesRef.current[j];
          // Inactive laser beam lets bullets pass unless hitting top/bottom emitter pods
          if (
            obs.type === "laser" &&
            !obs.laserActive &&
            bullet.y >= 24 &&
            bullet.y + bullet.height <= CANVAS_HEIGHT - 24
          ) {
            continue;
          }
          if (
            bullet.x < obs.x + obs.width &&
            bullet.x + bullet.width > obs.x &&
            bullet.y < obs.y + obs.height &&
            bullet.y + bullet.height > obs.y
          ) {
            spawnParticles(obs.x, bullet.y, "#ef4444", 15);
            playSound("explosion");
            obstaclesRef.current.splice(j, 1);
            const comboMult = triggerCombo();
            const basePts = bullet.type === "missile" ? 200 : 50;
            scoreRef.current += Math.round(
              basePts * (pUps.doubleScore > 0 ? 2 : 1) * comboMult,
            );
            setScore(scoreRef.current);
            hit = true;
            break;
          }
        }
      }

      if (hit || bullet.x > CANVAS_WIDTH) {
        bulletsRef.current.splice(i, 1);
      }
    }

    // Update Obstacles
    for (let i = obstaclesRef.current.length - 1; i >= 0; i--) {
      const obs = obstaclesRef.current[i];
      obs.x -= currentSpeed;

      if (obs.type === "moving" && obs.vy !== undefined) {
        obs.y += obs.vy;
        if (obs.minY !== undefined && obs.maxY !== undefined) {
          if (obs.y <= obs.minY) {
            obs.y = obs.minY;
            obs.vy = Math.abs(obs.vy);
          } else if (obs.y + obs.height >= obs.maxY + obs.height) {
            obs.y = obs.maxY;
            obs.vy = -Math.abs(obs.vy);
          }
        }
      } else if (obs.type === "laser") {
        obs.laserTimer = (obs.laserTimer || 0) + 1;
        const period = obs.laserPeriod || 120;
        obs.laserTimer = obs.laserTimer % period;
        obs.laserActive = (obs.laserTimer || 0) >= 85;
      } else if (obs.type === "homing_missile") {
        if ((obs.warningTimer || 0) > 0) {
          obs.warningTimer = (obs.warningTimer || 0) - 1;
          obs.y +=
            (player.y + player.height / 2 - (obs.y + obs.height / 2)) * 0.08;
          obs.y = Math.max(20, Math.min(CANVAS_HEIGHT - 38, obs.y));
          if (obs.warningTimer === 0) {
            spawnParticles(obs.x, obs.y, "#f43f5e", 15);
            playSound("explosion");
          }
        } else {
          obs.x -= Math.max(11, currentSpeed * 1.9);
          const dx = player.x + player.width / 2 - (obs.x + obs.width / 2);
          const dy = player.y + player.height / 2 - (obs.y + obs.height / 2);
          const dist = Math.hypot(dx, dy);
          if (dist > 0) {
            const lerp = Math.min(1, (Math.max(11, currentSpeed * 1.9) / dist) * 0.22);
            obs.y += dy * lerp;
          }
          spawnParticles(obs.x + obs.width, obs.y + obs.height / 2, "#f97316", 2);
        }
      }

      const inLaserPod =
        obs.type === "laser" && (player.y < 20 || player.y + player.height > CANVAS_HEIGHT - 20);
      const isObstacleHazardous =
        obs.type !== "laser" || obs.laserActive || inLaserPod;
      // Player collision with obstacle
      if (
        isObstacleHazardous &&
        player.x < obs.x + obs.width &&
        player.x + player.width > obs.x &&
        player.y < obs.y + obs.height &&
        player.y + player.height > obs.y
      ) {
        if (pUps.shield > 0 || pUps.boost > 0 || pUps.star > 0) {
          // Destroy obstacle if shielded or boosting or star
          spawnParticles(
            obs.x + obs.width / 2,
            obs.y + obs.height / 2,
            "#ef4444",
            30,
          );
          playSound("explosion");
          obstaclesRef.current.splice(i, 1);
          scoreRef.current += pUps.doubleScore > 0 ? 100 : 50;
          setScore(scoreRef.current);

          // If only shielded (not boosting or star), remove shield after 1 hit
          if (pUps.shield > 0 && pUps.boost <= 0 && pUps.star <= 0) {
            pUps.shield = 0;
            spawnParticles(
              player.x + player.width / 2,
              player.y + player.height / 2,
              "#3b82f6",
              30,
            );
          }
          continue;
        } else {
          gameOver();
          return;
        }
      }

      if (obs.x + obs.width < 0) {
        obstaclesRef.current.splice(i, 1);
      }
    }

    // Update Items
    for (let i = itemsRef.current.length - 1; i >= 0; i--) {
      const item = itemsRef.current[i];
      item.x -= currentSpeed;

      const distX = Math.abs(player.x + player.width / 2 - item.x);
      const distY = Math.abs(player.y + player.height / 2 - item.y);

      if (
        distX < player.width / 2 + item.radius &&
        distY < player.height / 2 + item.radius
      ) {
        if (item.type === "coin") {
          coinsThisRunRef.current += 1;
          const comboMult = triggerCombo();
          const eventMult = gameConfigRef.current?.event.coinMultiplier || 1;
          const gained = Math.round(
            100 * (pUps.doubleScore > 0 ? 2 : 1) * comboMult * eventMult,
          );
          scoreRef.current += gained;
          spawnFloatText(item.x, item.y - 18, `+${gained}`, "#fde047", 16);
          spawnParticles(item.x, item.y, "#eab308", 15);
          playSound("coin");
        } else if (item.type === "trophy") {
          trophiesRef.current += 1;
          const trophyGain = pUps.doubleScore > 0 ? 2000 : 1000;
          scoreRef.current += trophyGain;
          spawnFloatText(item.x, item.y - 18, `+${trophyGain}`, "#fbbf24", 20);
          spawnParticles(item.x, item.y, "#fbbf24", 30);
          playSound("powerup");
        } else if (item.type === "missile") {
          playSound("shoot");
          bulletsRef.current.push({
            id: bulletIdCounter.current++,
            x: player.x + player.width,
            y: player.y + player.height / 2 - 4,
            vx: 20,
            width: 30,
            height: 8,
            type: "missile",
          });
          spawnParticles(item.x, item.y, "#ef4444", 30);
        } else if (item.type === "portal") {
          playSound("powerup");
          let newY = player.y;
          if (Math.random() < 0.6 && yHistoryRef.current.length > 0) {
            const randomIndex = Math.floor(
              Math.random() * yHistoryRef.current.length,
            );
            newY = yHistoryRef.current[randomIndex];
          } else {
            newY = Math.random() * (CANVAS_HEIGHT - player.height);
          }
          teleportAnimRef.current = {
            active: true,
            timer: 0,
            x: player.x + player.width / 2,
            y: player.y + player.height / 2,
            targetY: newY + player.height / 2,
          };
          player.y = newY;
          player.vy = 0;
          spawnParticles(item.x, item.y, "#a855f7", 30);
          portalTimerRef.current = frameCountRef.current + 600;
        } else {
          playSound("powerup");
          if (item.type === "shield") {
            pUps.shield = 600; // 10 seconds
            spawnParticles(item.x, item.y, "#3b82f6", 30);
          } else if (item.type === "boost") {
            pUps.boost = 300; // 5 seconds
            spawnParticles(item.x, item.y, "#f97316", 30);
          } else if (item.type === "double_score") {
            pUps.doubleScore = 600; // 10 seconds
            spawnParticles(item.x, item.y, "#eab308", 30);
          } else if (item.type === "weapon") {
            pUps.weapon = 480; // 8 seconds
            spawnParticles(item.x, item.y, "#22c55e", 30);
          } else if (item.type === "star") {
            pUps.star = 600; // 10 seconds
            spawnParticles(item.x, item.y, "#fcd34d", 30);
          } else if (item.type === "slow") {
            pUps.slow = 300; // 5 seconds
            spawnParticles(item.x, item.y, "#c084fc", 30);
          }
          setPowerups({ ...pUps });
        }

        setScore(scoreRef.current);
        itemsRef.current.splice(i, 1);
        continue;
      }

      if (item.x + item.radius < 0) {
        itemsRef.current.splice(i, 1);
      }
    }

    // Update Particles
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life++;
      if (p.life >= p.maxLife) {
        particlesRef.current.splice(i, 1);
      }
    }

    // Update floating score texts: rise and fade out
    for (let i = floatTextsRef.current.length - 1; i >= 0; i--) {
      const t = floatTextsRef.current[i];
      t.y -= 0.7;
      t.life++;
      if (t.life >= t.maxLife) {
        floatTextsRef.current.splice(i, 1);
      }
    }

    if (teleportAnimRef.current.active) {
      teleportAnimRef.current.timer++;
      if (teleportAnimRef.current.timer > 30) {
        teleportAnimRef.current.active = false;
      }
    }

    // Multiplayer emit (throttled to every 3rd frame; the room
    // server relays it to the other players)
    if (
      isMultiplayerRef.current &&
      roomSocketRef.current &&
      roomSocketRef.current.readyState === WebSocket.OPEN &&
      frameCountRef.current % 3 === 0
    ) {
      roomSocketRef.current.send(
        JSON.stringify({
          type: "update_state",
          progress: scoreRef.current,
          y: player.y,
          trophies: trophiesRef.current,
        }),
      );
    }

    // Dungeon victory condition
    if (currentLevel === "dungeon" && scoreRef.current >= 10000) {
      victory();
    }
  }, [currentLevel]);

  const respawn = () => {
    playSound("crash");
    spawnParticles(
      playerRef.current.x + playerRef.current.width / 2,
      playerRef.current.y + playerRef.current.height / 2,
      "#ef4444",
      50,
    );

    // Find last checkpoint (every 1000 points)
    const checkpoint = Math.floor(scoreRef.current / 1000) * 1000;
    scoreRef.current = checkpoint;
    setScore(checkpoint);

    // Reset player
    playerRef.current.y = CANVAS_HEIGHT / 2;
    playerRef.current.vy = 0;

    // Give temporary invincibility (star power) and reset other powerups
    powerupsRef.current = {
      shield: 0,
      boost: 0,
      doubleScore: 0,
      weapon: 0,
      star: 150,
      slow: 0,
    };
    setPowerups({ ...powerupsRef.current });

    // Clear obstacles on screen to prevent immediate death
    obstaclesRef.current = [];
    itemsRef.current = [];
    bulletsRef.current = [];
    enemyBulletsRef.current = [];
    comboRef.current = { count: 0, timer: 0, maxTimer: 240 };
    setComboState({ count: 0, timer: 0, multiplier: 1 });
    yHistoryRef.current = [];
  };

  const finishRunCloud = () => {
    if (replayModeRef.current) {
      replayModeRef.current = false;
      return;
    }
    if (dailyModeRef.current) {
      sendDailyScore(playerNameRef.current, scoreRef.current, currentShipRef.current);
      dailyModeRef.current = false;
      fetchDailyChallenge().then(setDailyChallenge);
    }
    if (playerNameRef.current.trim()) {
      const achievements: string[] = [];
      if (bossKilledRef.current) achievements.push("boss_kill");
      if (maxComboRef.current >= 15) achievements.push("combo_15");
      updateProfile({
        name: playerNameRef.current.trim(),
        score: scoreRef.current,
        coins: coinsThisRunRef.current,
        ship: currentShipRef.current,
        achievements,
      }).then((p) => {
        if (p) setProfile(p);
      });
    }
  };

  const gameOver = () => {
    if (isMultiplayerRef.current) {
      respawn();
      return;
    }
    playSound("crash");
    isPlayingRef.current = false;
    isPausedRef.current = false;
    setIsPaused(false);
    bossRef.current.active = false;
    setBossUi({ active: false, hp: 0, maxHp: 0, level: 1 });
    setGameState("gameover");
    finishRunCloud();
    saveScore(scoreRef.current);
    setHighScore((prev) => Math.max(prev, scoreRef.current));
    sendGameStatsToGoogleAppsScript(scoreRef.current, currentLevel);
    spawnParticles(
      playerRef.current.x + playerRef.current.width / 2,
      playerRef.current.y + playerRef.current.height / 2,
      "#ef4444",
      50,
    );
  };

  const victory = () => {
    playSound("victory");
    isPlayingRef.current = false;
    isPausedRef.current = false;
    setIsPaused(false);
    bossRef.current.active = false;
    setBossUi({ active: false, hp: 0, maxHp: 0, level: 1 });
    setGameState("victory");
    finishRunCloud();
    saveScore(scoreRef.current);
    setHighScore((prev) => Math.max(prev, scoreRef.current));
    sendGameStatsToGoogleAppsScript(scoreRef.current, currentLevel);
    spawnParticles(
      playerRef.current.x + playerRef.current.width / 2,
      playerRef.current.y + playerRef.current.height / 2,
      "#10b981",
      100,
    );
  };

  const quitMultiplayer = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (roomSocketRef.current) {
      roomSocketRef.current.close();
      roomSocketRef.current = null;
    }
    isHostRef.current = false;

    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setCountdown(null);
    setGameState("start");
    setRoomState(null);
    roomStateRef.current = null;
    setRoomId("");
    roomIdRef.current = "";
    myPlayerIdRef.current = "";
    isPlayingRef.current = false;
    isMultiplayerRef.current = false;
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // HiDPI: backing store is scaled by devicePixelRatio (see canvas
    // width/height below), so scale coordinates back to 800x600 logic
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lowQ = lowQualityRef.current;
    const sb = lowQ ? 0 : 1; // shadowBlur scale: off on slow devices
    const player = playerRef.current;

    // Background: random theme per game (dungeon keeps its purple)
    const theme = bgThemeRef.current;
    const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    if (currentLevel === "dungeon") {
      sky.addColorStop(0, "#150f38");
      sky.addColorStop(1, "#2a1b5e");
    } else {
      sky.addColorStop(0, theme.skyTop);
      sky.addColorStop(1, theme.skyBottom);
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Grid lines for speed illusion
    const currentSpeed =
      (speedRef.current + (powerupsRef.current.boost > 0 ? 10 : 0)) *
      (powerupsRef.current.slow > 0 ? 0.5 : 1);
    // Parallax starfield: two layers scrolling at different speeds,
    // positions are deterministic from the index so stars never flicker
    const drawStars = (count: number, size: number, speedFactor: number, baseAlpha: number) => {
      for (let i = 0; i < count; i++) {
        const x0 = (i * 137 + 31) % CANVAS_WIDTH;
        const y = (i * 197 + 17) % CANVAS_HEIGHT;
        const scroll = (frameCountRef.current * currentSpeed * speedFactor) % CANVAS_WIDTH;
        let x = x0 - scroll;
        if (x < 0) x += CANVAS_WIDTH;
        const twinkle = baseAlpha + 0.25 * Math.sin(frameCountRef.current * 0.05 + i * 1.7);
        ctx.globalAlpha = Math.max(0.1, Math.min(1, twinkle));
        ctx.fillStyle = currentLevel === "dungeon" ? "#e9d5ff" : theme.star;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    // Soft nebula blobs (fixed, very faint)
    const nebula = (x: number, y: number, r: number, color: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (!lowQ) {
      // Nebula blobs drift very slowly; positions vary per theme
      const drift = (frameCountRef.current * currentSpeed * 0.02) % (CANVAS_WIDTH + 400);
      const seed = BACKGROUND_THEMES.indexOf(theme) * 173;
      const wrapX = (x: number) => {
        let v = (x - drift) % (CANVAS_WIDTH + 400);
        if (v < -200) v += CANVAS_WIDTH + 400;
        return v;
      };
      nebula(wrapX(150 + (seed % 300)), 110 + (seed % 90), 190, currentLevel === "dungeon" ? "rgba(147,51,234,0.16)" : theme.nebulaA);
      nebula(wrapX(620 - (seed % 200)), 470 - (seed % 80), 210, currentLevel === "dungeon" ? "rgba(99,102,241,0.14)" : theme.nebulaB);
      nebula(wrapX(420 + (seed % 160)), 300, 150, currentLevel === "dungeon" ? "rgba(76,29,149,0.14)" : theme.nebulaA);

      // Distant planet, slowly drifting across the sky
      const planetX = wrapX(660 - (seed % 240));
      const planetY = 105 + (seed % 70);
      const planetR = 34 + (seed % 18);
      const planetGrad = ctx.createRadialGradient(
        planetX - planetR * 0.4, planetY - planetR * 0.4, planetR * 0.15,
        planetX, planetY, planetR,
      );
      planetGrad.addColorStop(0, currentLevel === "dungeon" ? "#c4b5fd" : theme.planetLight);
      planetGrad.addColorStop(1, currentLevel === "dungeon" ? "#4c1d95" : theme.planetDark);
      ctx.globalAlpha = 0.85;
      // Atmosphere glow around the planet
      const atmo = ctx.createRadialGradient(planetX, planetY, planetR * 0.9, planetX, planetY, planetR * 1.45);
      atmo.addColorStop(0, theme.nebulaA.replace(/[\d.]+\)$/, "0.35)"));
      atmo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = atmo;
      ctx.beginPath();
      ctx.arc(planetX, planetY, planetR * 1.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = planetGrad;
      ctx.beginPath();
      ctx.arc(planetX, planetY, planetR, 0, Math.PI * 2);
      ctx.fill();
      // Surface bands
      ctx.save();
      ctx.beginPath();
      ctx.arc(planetX, planetY, planetR, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "rgba(255,255,255,0.13)";
      ctx.fillRect(planetX - planetR, planetY - planetR * 0.45, planetR * 2, planetR * 0.22);
      ctx.fillRect(planetX - planetR, planetY + planetR * 0.12, planetR * 2, planetR * 0.3);
      ctx.restore();
      if (theme.ring) {
        ctx.strokeStyle = "rgba(255,255,255,0.4)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(planetX, planetY + planetR * 0.12, planetR * 1.55, planetR * 0.36, -0.18, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Stars sit behind the scenery
      drawStars(70, 1.2, 0.15, 0.45);
      drawStars(28, 2, 0.4, 0.7);

      // Stage scenery like a fighting-game arena: two parallax
      // silhouette layers that scroll at different speeds
      const sceneRand = (n: number) => {
        const v = Math.sin(n * 127.1 + seed * 0.37) * 43758.5453;
        return v - Math.floor(v);
      };
      const scene = currentLevel === "dungeon" ? "castle" : theme.scene;
      const layerScroll = (speedFactor: number, span: number) =>
        (frameCountRef.current * currentSpeed * speedFactor) % span;
      const drawSceneLayer = (speedFactor: number, baseY: number, color: string, scale: number, layerSeed: number) => {
        const span = scene === "space" ? 280 : 160;
        const off = layerScroll(speedFactor, span);
        ctx.fillStyle = color;
        for (let i = -1; i < CANVAS_WIDTH / span + 1; i++) {
          const idx = Math.floor(frameCountRef.current * currentSpeed * speedFactor / span) + i;
          const x = i * span - off;
          const r1 = sceneRand(idx * 3 + layerSeed);
          const r2 = sceneRand(idx * 7 + layerSeed + 40);
          const r3 = sceneRand(idx * 11 + layerSeed + 80);
          if (scene === "city") {
            const bw = 52 + r1 * 46;
            const bh = (90 + r2 * 150) * scale;
            ctx.fillRect(x + 14, baseY - bh, bw, bh);
            ctx.fillRect(x + 14 + bw * 0.3, baseY - bh - 12 * scale, bw * 0.4, 12 * scale);
            // Lit windows
            ctx.fillStyle = "rgba(253,224,71,0.75)";
            for (let wy = 0; wy < 6; wy++) {
              for (let wx = 0; wx < 3; wx++) {
                if (sceneRand(idx * 31 + wy * 3 + wx + layerSeed) > 0.45) {
                  ctx.fillRect(x + 22 + wx * (bw / 3.2), baseY - bh + 12 + wy * (bh / 7), 5, 7);
                }
              }
            }
            ctx.fillStyle = color;
          } else if (scene === "castle") {
            const tw = 34 + r1 * 18;
            const th = (110 + r2 * 120) * scale;
            ctx.fillRect(x + 30, baseY - th, tw, th);
            // Battlements
            for (let b = 0; b < 4; b++) ctx.fillRect(x + 30 + b * (tw / 4), baseY - th - 9 * scale, tw / 6, 9 * scale);
            // Cone roof on some towers
            if (r3 > 0.45) {
              ctx.beginPath();
              ctx.moveTo(x + 26, baseY - th - 8 * scale);
              ctx.lineTo(x + 30 + tw / 2, baseY - th - 44 * scale);
              ctx.lineTo(x + 34 + tw, baseY - th - 8 * scale);
              ctx.closePath();
              ctx.fill();
            }
            ctx.fillRect(x + 30 + tw, baseY - th * 0.55, 62, th * 0.55);
            // Torch window
            ctx.fillStyle = "rgba(251,191,36,0.9)";
            ctx.fillRect(x + 30 + tw / 2 - 3, baseY - th + 26 * scale, 6, 10);
            ctx.fillStyle = color;
          } else if (scene === "forest") {
            // Rolling hill
            ctx.beginPath();
            ctx.ellipse(x + span / 2, baseY + 30 * scale, span * 0.72, 62 * scale, 0, Math.PI, 0);
            ctx.fill();
            // Pine trees
            for (let tIdx = 0; tIdx < 3; tIdx++) {
              const tx = x + 24 + tIdx * 52 + sceneRand(idx * 13 + tIdx + layerSeed) * 18;
              const th = (58 + sceneRand(idx * 17 + tIdx + layerSeed) * 52) * scale;
              const ty = baseY - 16 * scale;
              ctx.fillRect(tx - 2.5, ty - th * 0.22, 5, th * 0.22);
              for (let tier = 0; tier < 3; tier++) {
                const tw2 = (30 - tier * 7) * scale;
                const tyy = ty - th * 0.18 - tier * th * 0.26;
                ctx.beginPath();
                ctx.moveTo(tx - tw2 / 2, tyy);
                ctx.lineTo(tx, tyy - th * 0.38);
                ctx.lineTo(tx + tw2 / 2, tyy);
                ctx.closePath();
                ctx.fill();
              }
            }
          } else if (scene === "ice") {
            // Snow peaks
            const ph = (100 + r2 * 130) * scale;
            ctx.beginPath();
            ctx.moveTo(x - 10, baseY);
            ctx.lineTo(x + span * (0.35 + r1 * 0.2), baseY - ph);
            ctx.lineTo(x + span + 10, baseY);
            ctx.closePath();
            ctx.fill();
            // Snow cap
            ctx.fillStyle = "rgba(240,249,255,0.85)";
            const peakX = x + span * (0.35 + r1 * 0.2);
            ctx.beginPath();
            ctx.moveTo(peakX - 17 * scale, baseY - ph + 26 * scale);
            ctx.lineTo(peakX, baseY - ph);
            ctx.lineTo(peakX + 17 * scale, baseY - ph + 26 * scale);
            ctx.lineTo(peakX + 6 * scale, baseY - ph + 18 * scale);
            ctx.lineTo(peakX, baseY - ph + 25 * scale);
            ctx.lineTo(peakX - 7 * scale, baseY - ph + 17 * scale);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = color;
          } else if (scene === "volcano") {
            const vh = (95 + r2 * 105) * scale;
            ctx.beginPath();
            ctx.moveTo(x - 14, baseY);
            ctx.lineTo(x + span * 0.42, baseY - vh);
            ctx.lineTo(x + span * 0.58, baseY - vh);
            ctx.lineTo(x + span + 14, baseY);
            ctx.closePath();
            ctx.fill();
            // Lava cap + flowing streaks
            ctx.fillStyle = "rgba(249,115,22,0.95)";
            ctx.fillRect(x + span * 0.42, baseY - vh, span * 0.16, 5);
            ctx.strokeStyle = "rgba(251,146,60,0.55)";
            ctx.lineWidth = 3;
            for (let sIdx = 0; sIdx < 3; sIdx++) {
              const sx = x + span * (0.44 + sIdx * 0.05 + r3 * 0.03);
              ctx.beginPath();
              ctx.moveTo(sx, baseY - vh + 4);
              ctx.quadraticCurveTo(sx - 5 + sIdx * 5, baseY - vh * 0.72, sx - 9 + sIdx * 9, baseY - vh * 0.45);
              ctx.stroke();
            }
            ctx.fillStyle = color;
          } else {
            // space: station modules and asteroids
            const sy = 70 + r1 * 130;
            const sw = 58 + r2 * 40;
            ctx.fillRect(x + 20, sy, sw, 17 * scale);
            ctx.fillRect(x + 20 + sw * 0.32, sy - 13 * scale, sw * 0.36, 13 * scale);
            // Solar panels
            ctx.fillStyle = "rgba(56,130,246,0.8)";
            ctx.fillRect(x + 2, sy + 2, 16, 12 * scale);
            ctx.fillRect(x + 22 + sw, sy + 2, 16, 12 * scale);
            ctx.fillStyle = color;
            // Station lights
            ctx.fillStyle = "rgba(253,224,71,0.9)";
            for (let li = 0; li < 4; li++) ctx.fillRect(x + 27 + li * (sw / 4), sy + 6 * scale, 4, 4);
            ctx.fillStyle = color;
            // Asteroid
            const ax = x + 40 + r3 * 80;
            const ay = 300 + r2 * 170;
            const ar = (9 + r1 * 13) * scale;
            ctx.beginPath();
            for (let k = 0; k < 7; k++) {
              const a = (k / 7) * Math.PI * 2;
              const rr = ar * (0.72 + sceneRand(idx * 19 + k + layerSeed) * 0.45);
              const px = ax + Math.cos(a) * rr;
              const py = ay + Math.sin(a) * rr;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
          }
        }
      };
      // Far layer (lighter, slower) then near layer (darker, faster)
      const farColor = currentLevel === "dungeon" ? "rgba(124,58,237,0.32)" : scene === "space" ? "rgba(71,85,105,0.5)" : theme.pillarMid + "38";
      const nearColor = currentLevel === "dungeon" ? "rgba(76,29,149,0.62)" : scene === "space" ? "rgba(100,116,139,0.72)" : theme.pillarMid + "66";
      drawSceneLayer(0.06, CANVAS_HEIGHT, farColor, 0.72, 3);
      // Atmospheric haze between the layers for depth
      const haze = ctx.createLinearGradient(0, CANVAS_HEIGHT * 0.45, 0, CANVAS_HEIGHT);
      haze.addColorStop(0, "rgba(255,255,255,0)");
      haze.addColorStop(1, theme.nebulaA.replace(/[\d.]+\)$/, "0.20)"));
      ctx.fillStyle = haze;
      ctx.fillRect(0, CANVAS_HEIGHT * 0.45, CANVAS_WIDTH, CANVAS_HEIGHT * 0.55);
      drawSceneLayer(0.14, CANVAS_HEIGHT, nearColor, 1, 57);

      // Aurora ribbons on the ice stage
      if (scene === "ice") {
        for (let band = 0; band < 3; band++) {
          ctx.beginPath();
          for (let x = 0; x <= CANVAS_WIDTH; x += 16) {
            const y = 58 + band * 26 + Math.sin(x * 0.008 + frameCountRef.current * 0.012 + band * 1.7) * 20;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = band === 1 ? "rgba(74,222,128,0.30)" : "rgba(45,212,191,0.22)";
          ctx.lineWidth = 13 - band * 3;
          ctx.lineCap = "round";
          ctx.stroke();
        }
        ctx.lineCap = "butt";
      }

      // Occasional shooting star
      const shootCycle = frameCountRef.current % 420;
      if (shootCycle < 26) {
        const sx = CANVAS_WIDTH - shootCycle * 26 - (seed % 200);
        const sy = 40 + (seed % 90) + shootCycle * 9;
        const tail = ctx.createLinearGradient(sx, sy, sx + 90, sy - 32);
        tail.addColorStop(0, "rgba(255,255,255,0.95)");
        tail.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = tail;
        ctx.lineWidth = 2.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 90, sy - 32);
        ctx.stroke();
        ctx.lineCap = "butt";
      }

      // Ambient weather particles per stage: snow, embers,
      // fireflies, petals, sparks or drifting dust
      const weather: Record<string, { color: string; fall: number; sway: number; size: number }> = {
        ice: { color: "rgba(240,249,255,0.9)", fall: 0.9, sway: 14, size: 2 },
        volcano: { color: "rgba(251,146,60,0.95)", fall: -0.7, sway: 10, size: 2 },
        forest: { color: "rgba(190,242,100,0.95)", fall: 0.25, sway: 22, size: 2.2 },
        city: { color: "rgba(249,168,212,0.85)", fall: 0.6, sway: 18, size: 2.4 },
        castle: { color: "rgba(196,181,253,0.85)", fall: 0.4, sway: 12, size: 1.8 },
        space: { color: "rgba(186,230,253,0.8)", fall: 0.15, sway: 6, size: 1.6 },
      };
      const wCfg = weather[scene];
      for (let i = 0; i < 42; i++) {
        const speed = 0.6 + sceneRand(i * 3 + 7) * 0.9;
        const fallDist = frameCountRef.current * wCfg.fall * speed;
        let py = (sceneRand(i * 7 + 1) * CANVAS_HEIGHT + fallDist) % CANVAS_HEIGHT;
        if (py < 0) py += CANVAS_HEIGHT;
        const px =
          ((sceneRand(i * 11 + 5) * CANVAS_WIDTH -
            frameCountRef.current * currentSpeed * 0.25 * speed) %
            CANVAS_WIDTH + CANVAS_WIDTH) % CANVAS_WIDTH +
          Math.sin(frameCountRef.current * 0.03 + i * 1.9) * wCfg.sway * 0.4;
        const blink = scene === "forest" ? 0.35 + 0.65 * Math.abs(Math.sin(frameCountRef.current * 0.04 + i * 2.3)) : 0.75;
        ctx.globalAlpha = blink;
        ctx.fillStyle = wCfg.color;
        ctx.beginPath();
        ctx.arc(px, py, wCfg.size * (0.7 + sceneRand(i * 13) * 0.7), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Foreground silhouette strip rushing past at the bottom
      ctx.fillStyle = "rgba(2,6,18,0.55)";
      ctx.beginPath();
      ctx.moveTo(0, CANVAS_HEIGHT);
      const fgOff = (frameCountRef.current * currentSpeed * 0.55) % 120;
      for (let x = -120; x <= CANVAS_WIDTH + 120; x += 30) {
        const idx = Math.floor((x + frameCountRef.current * currentSpeed * 0.55) / 30);
        const fy = CANVAS_HEIGHT - 8 - sceneRand(idx * 3 + 99) * 22;
        ctx.lineTo(x - fgOff + 120, fy);
      }
      ctx.lineTo(CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.closePath();
      ctx.fill();
    } else {
      drawStars(35, 1.2, 0.15, 0.45);
      drawStars(14, 2, 0.4, 0.7);
    }
    if (currentLevel === "dungeon") {
      ctx.strokeStyle = "rgba(124,58,237,0.18)";
    } else {
      ctx.strokeStyle = theme.grid;
    }
    ctx.lineWidth = 2;
    const offset = (frameCountRef.current * currentSpeed) % 100;
    for (let i = -offset; i < CANVAS_WIDTH; i += 100) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, CANVAS_HEIGHT);
      ctx.stroke();
    }

    // Speed lines if boosting
    if (powerupsRef.current.boost > 0) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 20; i++) {
        const y = Math.random() * CANVAS_HEIGHT;
        const length = 50 + Math.random() * 150;
        ctx.beginPath();
        ctx.moveTo(CANVAS_WIDTH, y);
        ctx.lineTo(CANVAS_WIDTH - length, y);
        ctx.stroke();
      }
    }

    // Particles
    particlesRef.current.forEach((p) => {
      ctx.globalAlpha = 1 - p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1.0;

    // Floating score texts
    floatTextsRef.current.forEach((t) => {
      ctx.globalAlpha = Math.max(0, 1 - t.life / t.maxLife);
      ctx.fillStyle = t.color;
      ctx.font = `bold ${t.size}px monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "#000000";
      ctx.shadowBlur = 4 * sb;
      ctx.fillText(t.text, t.x, t.y);
      ctx.shadowBlur = 0;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    });
    ctx.globalAlpha = 1.0;

    // Bullets
    bulletsRef.current.forEach((b) => {
      if (b.type === "missile") {
        ctx.fillStyle = "#ef4444";
        ctx.shadowColor = "#ef4444";
        ctx.shadowBlur = 15 * sb;
        ctx.fillRect(b.x, b.y, b.width, b.height);
        ctx.fillStyle = "#f97316";
        ctx.fillRect(b.x - 5, b.y + 1, 5, b.height - 2);
        ctx.shadowBlur = 0;
      } else {
        ctx.fillStyle = "#22c55e";
        ctx.shadowColor = "#22c55e";
        ctx.shadowBlur = 10 * sb;
        ctx.fillRect(b.x, b.y, b.width, b.height);
        ctx.fillStyle = "#fff";
        ctx.fillRect(b.x + b.width - 5, b.y + 1, 5, b.height - 2);
        ctx.shadowBlur = 0;
      }
    });

    // Obstacles (colors and pattern follow the background theme)
    const obsTheme = currentLevel === "dungeon"
      ? { pillarLight: "#a78bfa", pillarMid: "#6d28d9", pillarDark: "#4c1d95", accent: "#c4b5fd", pattern: "crystal" as const }
      : theme;
    const drawPillarPattern = (obs: { x: number; y: number; width: number; height: number }) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(obs.x, obs.y, obs.width, obs.height);
      ctx.clip();
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2;
      if (obsTheme.pattern === "stripes") {
        for (let y = obs.y - obs.width; y < obs.y + obs.height; y += 22) {
          ctx.beginPath();
          ctx.moveTo(obs.x, y + obs.width);
          ctx.lineTo(obs.x + obs.width, y);
          ctx.stroke();
        }
      } else if (obsTheme.pattern === "crystal") {
        for (let y = obs.y + 14; y < obs.y + obs.height; y += 34) {
          ctx.beginPath();
          ctx.moveTo(obs.x + obs.width / 2, y - 11);
          ctx.lineTo(obs.x + obs.width - 5, y);
          ctx.lineTo(obs.x + obs.width / 2, y + 11);
          ctx.lineTo(obs.x + 5, y);
          ctx.closePath();
          ctx.stroke();
        }
      } else if (obsTheme.pattern === "waves") {
        for (let y = obs.y + 12; y < obs.y + obs.height; y += 26) {
          ctx.beginPath();
          for (let x = 0; x <= obs.width; x += 4) {
            const yy = y + Math.sin((x / obs.width) * Math.PI * 2) * 4;
            if (x === 0) ctx.moveTo(obs.x + x, yy);
            else ctx.lineTo(obs.x + x, yy);
          }
          ctx.stroke();
        }
      } else if (obsTheme.pattern === "dots") {
        for (let y = obs.y + 12; y < obs.y + obs.height; y += 24) {
          for (const fx of [0.28, 0.72]) {
            ctx.beginPath();
            ctx.arc(obs.x + obs.width * fx, y, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (obsTheme.pattern === "diamonds") {
        for (let y = obs.y + 13; y < obs.y + obs.height; y += 26) {
          ctx.beginPath();
          ctx.moveTo(obs.x + obs.width / 2, y - 8);
          ctx.lineTo(obs.x + obs.width / 2 + 7, y);
          ctx.lineTo(obs.x + obs.width / 2, y + 8);
          ctx.lineTo(obs.x + obs.width / 2 - 7, y);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // hex
        for (let y = obs.y + 13; y < obs.y + obs.height; y += 26) {
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
            const px = obs.x + obs.width / 2 + Math.cos(a) * 9;
            const py = y + Math.sin(a) * 9;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    obstaclesRef.current.forEach((obs) => {
      ctx.save();
      if (obs.type === "moving") {
        const mg = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        mg.addColorStop(0, obsTheme.accent);
        mg.addColorStop(0.5, obsTheme.pillarMid);
        mg.addColorStop(1, obsTheme.pillarDark);
        ctx.fillStyle = mg;
        ctx.shadowColor = obsTheme.accent;
        ctx.shadowBlur = 12 * sb;
        ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
        ctx.shadowBlur = 0;
        drawPillarPattern(obs);
        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
        ctx.fillRect(obs.x, obs.y, 3, obs.height);
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 20px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("⇅", obs.x + obs.width / 2, obs.y + obs.height / 2);
        // Direction chevron: points where the pillar is heading
        const dir = (obs.vy || 0) >= 0 ? 1 : -1;
        const cy = dir > 0 ? obs.y + obs.height - 8 : obs.y + 8;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(obs.x + obs.width / 2, cy + dir * 5);
        ctx.lineTo(obs.x + obs.width / 2 - 6, cy - dir * 4);
        ctx.lineTo(obs.x + obs.width / 2 + 6, cy - dir * 4);
        ctx.closePath();
        ctx.fill();
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
      } else if (obs.type === "laser") {
        // Emitter pods at top and bottom edges (theme accent)
        ctx.fillStyle = obsTheme.accent;
        ctx.shadowColor = obsTheme.accent;
        ctx.shadowBlur = 10 * sb;
        ctx.fillRect(obs.x - 3, 0, obs.width + 6, 20);
        ctx.fillRect(obs.x - 3, CANVAS_HEIGHT - 20, obs.width + 6, 20);
        ctx.shadowBlur = 0;
        ctx.fillStyle = obsTheme.pillarDark;
        ctx.fillRect(obs.x - 3, 14, obs.width + 6, 3);
        ctx.fillRect(obs.x - 3, CANVAS_HEIGHT - 17, obs.width + 6, 3);
        if (obs.laserActive) {
          const pulse = 0.55 + 0.45 * Math.sin((frameCountRef.current || 0) * 0.35);
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.fillStyle = obsTheme.pillarMid;
          ctx.shadowColor = obsTheme.pillarMid;
          ctx.shadowBlur = 20 * sb;
          ctx.fillRect(obs.x, 20, obs.width - 4, CANVAS_HEIGHT - 40);
          // White-hot core inside the beam
          ctx.shadowBlur = 0;
          ctx.globalAlpha = pulse * 0.85;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(obs.x + 5, 20, obs.width - 14, CANVAS_HEIGHT - 40);
          ctx.restore();
        } else if ((obs.laserTimer || 0) >= 55) {
          // Telegraph: dashed warning line before beam turns on
          ctx.save();
          ctx.strokeStyle = obsTheme.accent;
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 6]);
          ctx.strokeRect(obs.x + 2, 20, obs.width - 8, CANVAS_HEIGHT - 40);
          ctx.restore();
        }
      } else if (obs.type === "homing_missile") {
        // Rocket shape (also shown while it waits at the right edge
        // before launching, so the player can see it coming)
        const missileGrad = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        missileGrad.addColorStop(0, obsTheme.pillarLight);
        missileGrad.addColorStop(1, obsTheme.pillarDark);
        ctx.fillStyle = missileGrad;
        ctx.shadowColor = obsTheme.pillarMid;
        ctx.shadowBlur = 12 * sb;
        ctx.beginPath();
        ctx.moveTo(obs.x + obs.width, obs.y + obs.height / 2);
        ctx.lineTo(obs.x + obs.width * 0.35, obs.y);
        ctx.lineTo(obs.x, obs.y + obs.height / 2);
        ctx.lineTo(obs.x + obs.width * 0.35, obs.y + obs.height);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = obsTheme.accent;
        ctx.beginPath();
        ctx.arc(obs.x + obs.width * 0.6, obs.y + obs.height / 2, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(obs.x + obs.width * 0.6 - 1.2, obs.y + obs.height / 2 - 1.2, 1.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (currentLevel === "dungeon") {
        // Dungeon obstacles (e.g., stone pillars or magical barriers)
        const dg = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        dg.addColorStop(0, obsTheme.pillarLight);
        dg.addColorStop(0.5, obsTheme.pillarMid);
        dg.addColorStop(1, obsTheme.pillarDark);
        ctx.fillStyle = dg;
        ctx.shadowColor = obsTheme.pillarMid;
        ctx.shadowBlur = 15 * sb;
        ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
        ctx.shadowBlur = 0;
        drawPillarPattern(obs);
        ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
        ctx.fillRect(obs.x, obs.y, 3, obs.height);

        // Add some "runes" or details
        ctx.fillStyle = obsTheme.pillarLight;
        ctx.font = "16px monospace";
        ctx.fillText(
          "CSIE",
          obs.x + obs.width / 2 - 18,
          obs.y + obs.height / 2,
        );
      } else {
        const og = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        og.addColorStop(0, obsTheme.pillarLight);
        og.addColorStop(0.5, obsTheme.pillarMid);
        og.addColorStop(1, obsTheme.pillarDark);
        ctx.fillStyle = og;
        ctx.shadowColor = obsTheme.pillarMid;
        ctx.shadowBlur = 10 * sb;
        ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
        ctx.shadowBlur = 0;
        drawPillarPattern(obs);
        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
        ctx.fillRect(obs.x, obs.y, 3, obs.height);
        // 3D side face + inner shadow for depth
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillRect(obs.x + obs.width - 7, obs.y, 7, obs.height);
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.fillRect(obs.x + 3, obs.y, 2, obs.height);
        // Bright cap on the gap-facing edge
        ctx.fillStyle = obsTheme.accent;
        if (obs.y <= 0) ctx.fillRect(obs.x, obs.y + obs.height - 4, obs.width, 4);
        else ctx.fillRect(obs.x, obs.y, obs.width, 4);
      }
      ctx.restore();
    });

    // Enemy Bullets (Boss projectiles)
    enemyBulletsRef.current.forEach((eb) => {
      ctx.save();
      ctx.fillStyle = "#ef4444";
      ctx.shadowColor = "#ef4444";
      ctx.shadowBlur = 12 * sb;
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Boss
    if (bossRef.current.active) {
      const boss = bossRef.current;
      const hpRatio = boss.maxHp > 0 ? boss.hp / boss.maxHp : 0;
      const corePulse = 0.75 + 0.25 * Math.sin(frameCountRef.current * 0.15);
      const hullColor =
        boss.hitFlash > 0
          ? "#ffffff"
          : hpRatio < 0.25
            ? "#991b1b"
            : hpRatio < 0.5
              ? "#9a3412"
              : "#7c2d12";
      const coreColor =
        hpRatio < 0.25 ? "#ef4444" : hpRatio < 0.5 ? "#fb923c" : "#fbbf24";
      const cx = boss.x + boss.width / 2;
      const cy = boss.y + boss.height / 2;
      ctx.save();
      // Outer armor plate (hexagon, darker edge)
      ctx.fillStyle = "#451a03";
      ctx.shadowColor = coreColor;
      ctx.shadowBlur = 22 * sb;
      ctx.beginPath();
      ctx.moveTo(boss.x + 8, boss.y - 4);
      ctx.lineTo(boss.x + boss.width - 8, boss.y - 4);
      ctx.lineTo(boss.x + boss.width + 4, cy);
      ctx.lineTo(boss.x + boss.width - 8, boss.y + boss.height + 4);
      ctx.lineTo(boss.x + 8, boss.y + boss.height + 4);
      ctx.lineTo(boss.x - 4, cy);
      ctx.closePath();
      ctx.fill();
      // Inner armor plate (hexagon, HP-tinted, reddens as HP drops)
      ctx.shadowBlur = 0;
      ctx.fillStyle = hullColor;
      ctx.beginPath();
      ctx.moveTo(boss.x + 12, boss.y);
      ctx.lineTo(boss.x + boss.width - 12, boss.y);
      ctx.lineTo(boss.x + boss.width, cy);
      ctx.lineTo(boss.x + boss.width - 12, boss.y + boss.height);
      ctx.lineTo(boss.x + 12, boss.y + boss.height);
      ctx.lineTo(boss.x, cy);
      ctx.closePath();
      ctx.fill();
      // Rivets at the hull corners
      ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
      [
        [boss.x + 16, boss.y + 8],
        [boss.x + boss.width - 16, boss.y + 8],
        [boss.x + 16, boss.y + boss.height - 8],
        [boss.x + boss.width - 16, boss.y + boss.height - 8],
      ].forEach(([rx, ry]) => {
        ctx.beginPath();
        ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
      // Glowing core: halo + pulsing core + eye (colour follows HP)
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, 26);
      halo.addColorStop(0, coreColor);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.55 * corePulse;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = coreColor;
      ctx.beginPath();
      ctx.arc(cx, cy, 11 + 3 * corePulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();
      // Cannon barrels
      ctx.fillStyle = "#292524";
      ctx.fillRect(boss.x - 18, boss.y + 12, 20, 8);
      ctx.fillRect(boss.x - 18, boss.y + boss.height - 20, 20, 8);
      ctx.fillRect(boss.x - 18, boss.y + boss.height / 2 - 4, 20, 8);
      // Muzzle glow just before firing
      if (boss.attackTimer < 15 && !boss.entering) {
        ctx.fillStyle = "#fb923c";
        ctx.shadowColor = "#fb923c";
        ctx.shadowBlur = 14 * sb;
        ctx.beginPath();
        ctx.arc(boss.x - 18, boss.y + 16, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(boss.x - 18, boss.y + boss.height - 16, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(boss.x - 18, cy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }

    // Boss approaching banner
    if (bossBannerTimerRef.current > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, bossBannerTimerRef.current / 45);
      ctx.fillStyle = "#f43f5e";
      ctx.font = "bold 36px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        `⚠ BOSS LV.${bossRef.current.level} APPROACHING!`,
        CANVAS_WIDTH / 2,
        CANVAS_HEIGHT / 2,
      );
      ctx.restore();
    }

    // Items
    itemsRef.current.forEach((item) => {
      // Coins gently pulse so they catch the eye (visual only)
      const drawRadius =
        item.type === "coin"
          ? item.radius * (1 + 0.12 * Math.sin(frameCountRef.current * 0.15 + item.id))
          : item.radius;
      ctx.beginPath();
      ctx.arc(item.x, item.y, drawRadius, 0, Math.PI * 2);

      if (item.type === "coin") {
        ctx.fillStyle = "#eab308";
        ctx.shadowColor = "#eab308";
      } else if (item.type === "shield") {
        ctx.fillStyle = "#3b82f6";
        ctx.shadowColor = "#3b82f6";
      } else if (item.type === "boost") {
        ctx.fillStyle = "#f97316";
        ctx.shadowColor = "#f97316";
      } else if (item.type === "double_score") {
        ctx.fillStyle = "#fbbf24";
        ctx.shadowColor = "#fbbf24";
      } else if (item.type === "weapon") {
        ctx.fillStyle = "#22c55e";
        ctx.shadowColor = "#22c55e";
      } else if (item.type === "star") {
        const hue = (frameCountRef.current * 5) % 360;
        const starColor = `hsl(${hue}, 100%, 50%)`;
        ctx.fillStyle = starColor;
        ctx.shadowColor = starColor;
      } else if (item.type === "slow") {
        ctx.fillStyle = "#c084fc";
        ctx.shadowColor = "#c084fc";
      } else if (item.type === "missile") {
        ctx.fillStyle = "#ef4444";
        ctx.shadowColor = "#ef4444";
      } else if (item.type === "portal") {
        ctx.fillStyle = "#a855f7";
        ctx.shadowColor = "#a855f7";
      } else if (item.type === "trophy") {
        ctx.fillStyle = "#fbbf24";
        ctx.shadowColor = "#fbbf24";
      }

      ctx.shadowBlur = 15 * sb;
      ctx.fill();

      // Inner glow/icon representation
      ctx.beginPath();
      ctx.arc(item.x, item.y, item.radius * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
      ctx.fill();

      // Draw symbol
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 14px Arial";
      ctx.shadowBlur = 0;
      if (item.type === "shield") ctx.fillText("S", item.x, item.y);
      if (item.type === "boost") ctx.fillText("B", item.x, item.y);
      if (item.type === "double_score") ctx.fillText("2x", item.x, item.y);
      if (item.type === "weapon") ctx.fillText("W", item.x, item.y);
      if (item.type === "star") ctx.fillText("★", item.x, item.y);
      if (item.type === "slow") ctx.fillText("⏱", item.x, item.y);
      if (item.type === "missile") ctx.fillText("M", item.x, item.y);
      if (item.type === "portal") ctx.fillText("O", item.x, item.y);
      if (item.type === "trophy") ctx.fillText("🏆", item.x, item.y);
    });

    // Finish Line (Multiplayer & Dungeon)
    const isMultiplayer =
      gameState === "multiplayer_playing" ||
      gameState === "multiplayer_gameover";
    const isDungeon =
      currentLevel === "dungeon" &&
      (gameState === "playing" ||
        gameState === "victory" ||
        gameState === "gameover");

    if (isMultiplayer || isDungeon) {
      const goal = isMultiplayer ? multiplayerGoal : 10000;
      const smoothScore =
        scoreRef.current +
        ((frameCountRef.current % 10) / 10) *
          (powerupsRef.current.doubleScore > 0 ? 2 : 1);
      const finishLineX =
        playerRef.current.x + (goal - smoothScore) * (speedRef.current * 10);

      if (finishLineX > -100 && finishLineX < CANVAS_WIDTH + 100) {
        ctx.save();
        const squareSize = 20;
        for (let y = 0; y < CANVAS_HEIGHT; y += squareSize) {
          ctx.fillStyle =
            Math.floor(y / squareSize) % 2 === 0 ? "#fff" : "#000";
          ctx.fillRect(finishLineX, y, squareSize, squareSize);
          ctx.fillStyle =
            Math.floor(y / squareSize) % 2 === 0 ? "#000" : "#fff";
          ctx.fillRect(finishLineX + squareSize, y, squareSize, squareSize);
        }
        ctx.fillStyle = "#FFD700";
        ctx.font = "bold 24px monospace";
        ctx.textAlign = "center";
        ctx.shadowColor = "#000";
        ctx.shadowBlur = 4 * sb;
        ctx.fillText("FINISH", finishLineX + squareSize, 40);
        ctx.restore();
      }
    }

    // Other Players (Multiplayer)
    if (isMultiplayerRef.current && roomStateRef.current) {
      Object.values(otherPlayersRef.current).forEach((p: any) => {
        if (p.id === myPlayerIdRef.current) return;

        // Calculate relative X position based on progress difference
        const progressDiff = p.progress - scoreRef.current;
        // Scale difference so it fits on screen (e.g., 1 progress = 1 pixel)
        const relativeX = playerRef.current.x + progressDiff;

        if (relativeX > -50 && relativeX < CANVAS_WIDTH + 50) {
          ctx.save();
          ctx.translate(
            relativeX + playerRef.current.width / 2,
            p.y + playerRef.current.height / 2,
          );
          ctx.globalAlpha = 0.5; // Ghost effect

          // Draw a simple ship for other players
          ctx.fillStyle = p.color || "#4285F4";
          ctx.beginPath();
          ctx.moveTo(playerRef.current.width / 2, 0);
          ctx.lineTo(
            -playerRef.current.width / 2,
            playerRef.current.height / 2,
          );
          ctx.lineTo(-playerRef.current.width / 4, 0);
          ctx.lineTo(
            -playerRef.current.width / 2,
            -playerRef.current.height / 2,
          );
          ctx.closePath();
          ctx.fill();

          // Name tag
          ctx.fillStyle = "#fff";
          ctx.font = "10px Arial";
          ctx.textAlign = "center";
          ctx.fillText(p.name, 0, -playerRef.current.height);

          ctx.restore();
        }
      });
    }

    // Player
    const pUps = powerupsRef.current;
    const shipConfig = SHIPS[currentShip];

    if (gameState !== "gameover" || particlesRef.current.length > 0) {
      ctx.save();
      ctx.translate(player.x + player.width / 2, player.y + player.height / 2);

      ctx.rotate(Math.min(Math.max(player.vy * 0.05, -0.5), 0.5));

      // Player body color based on powerups
      let shipColor = shipConfig.baseColor;
      if (pUps.star > 0) {
        const hue = (frameCountRef.current * 10) % 360;
        shipColor = `hsl(${hue}, 100%, 50%)`;
        ctx.shadowColor = shipColor;
        ctx.shadowBlur = 20 * sb;
      } else if (pUps.boost > 0) {
        shipColor = "#f97316";
        ctx.shadowColor = "#f97316";
        ctx.shadowBlur = 20 * sb;
      } else if (pUps.doubleScore > 0) {
        shipColor = "#fbbf24";
        ctx.shadowColor = "#fbbf24";
        ctx.shadowBlur = 15 * sb;
      } else if (pUps.weapon > 0) {
        shipColor = "#22c55e";
        ctx.shadowColor = "#22c55e";
        ctx.shadowBlur = 15 * sb;
      } else {
        ctx.shadowColor = shipColor;
        ctx.shadowBlur = 10 * sb;
      }

      // Engine glow behind the ship while thrusting / boosting
      if (isThrusting.current || pUps.boost > 0) {
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(player.width, player.height));
        glow.addColorStop(0, shipColor);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = pUps.boost > 0 ? 0.4 : 0.22;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(player.width, player.height), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Draw Ship using its specific draw function
      shipConfig.draw(
        ctx,
        player.width,
        player.height,
        shipColor,
        isThrusting.current,
        pUps.boost > 0,
      );

      ctx.restore();

      // Draw Shield
      if (pUps.shield > 0) {
        ctx.beginPath();
        ctx.arc(
          player.x + player.width / 2,
          player.y + player.height / 2,
          Math.max(player.width, player.height),
          0,
          Math.PI * 2,
        );
        ctx.strokeStyle = `rgba(59, 130, 246, ${0.5 + Math.sin(frameCountRef.current * 0.1) * 0.3})`;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = "rgba(59, 130, 246, 0.2)";
        ctx.fill();
        // Outer faint ring
        ctx.beginPath();
        ctx.arc(
          player.x + player.width / 2,
          player.y + player.height / 2,
          Math.max(player.width, player.height) + 8,
          0,
          Math.PI * 2,
        );
        ctx.strokeStyle = "rgba(147, 197, 253, 0.35)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Draw Grace Period Indicator
      if (gameState === "playing" && frameCountRef.current < 120) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
        ctx.textAlign = "center";
        ctx.font = "bold 20px Arial";
        ctx.fillText("GET READY!", player.x + player.width / 2, player.y - 20);
      }
    }

    // Cinematic vignette + soft top light
    if (!lowQ) {
      const vignette = ctx.createRadialGradient(
        CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2, CANVAS_HEIGHT * 0.42,
        CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2, CANVAS_WIDTH * 0.72,
      );
      vignette.addColorStop(0, "rgba(0,0,0,0)");
      vignette.addColorStop(1, "rgba(0,0,0,0.42)");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      const topLight = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT * 0.4);
      topLight.addColorStop(0, theme.nebulaA.replace(/[\d.]+\)$/, "0.13)"));
      topLight.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = topLight;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT * 0.4);
    }

    // Draw teleport animation
    if (teleportAnimRef.current.active) {
      const { timer, x, y, targetY } = teleportAnimRef.current;
      ctx.save();
      ctx.globalCompositeOperation = "screen";

      if (timer < 15) {
        const radius = 50 * (1 - timer / 15);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(168, 85, 247, ${1 - timer / 15})`;
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = "#d8b4fe";
        ctx.stroke();
      }

      if (timer > 5) {
        const expandTimer = timer - 5;
        const radius = 50 * Math.sin((expandTimer / 25) * Math.PI);
        if (radius > 0) {
          ctx.beginPath();
          ctx.arc(x, targetY, radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(168, 85, 247, ${1 - Math.abs(expandTimer - 12.5) / 12.5})`;
          ctx.fill();
          ctx.lineWidth = 5;
          ctx.strokeStyle = "#d8b4fe";
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }, [gameState, currentLevel, currentShip]);

  const loop = useCallback(
    (time: number) => {
      // Schedule the next frame FIRST: if update/draw ever throws,
      // the game must keep running instead of freezing on the last frame
      requestRef.current = requestAnimationFrame(loop);
      try {
        if (lastTimeRef.current === 0) {
          lastTimeRef.current = time;
        }
        const deltaTime = time - lastTimeRef.current;
        lastTimeRef.current = time;

        // Adaptive quality: if frames are consistently slow (phones),
        // drop expensive effects (shadows, nebula) so it stays playable
        if (isPlayingRef.current && deltaTime > 0) {
          const capped = Math.min(deltaTime, 100);
          frameTimeEmaRef.current =
            frameTimeEmaRef.current * 0.9 + capped * 0.1;
          if (!lowQualityRef.current && frameTimeEmaRef.current > 26) {
            lowQualityRef.current = true;
          }
        }

        // Cap deltaTime to avoid spiral of death if tab is inactive
        accumulatorRef.current += Math.min(deltaTime, 100);

        const TIME_STEP = 1000 / 60; // 60 FPS fixed time step

        while (accumulatorRef.current >= TIME_STEP) {
          update();
          accumulatorRef.current -= TIME_STEP;
        }

        draw();
      } catch (e) {
        // One bad frame must never freeze the game
        console.error("Sky Dash frame error (recovered):", e);
        accumulatorRef.current = 0;
      }
    },
    [update, draw],
  );

  useEffect(() => {
    requestRef.current = requestAnimationFrame(loop);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [loop]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.code === "KeyP" || e.key === "p") && gameState === "playing") {
        togglePause();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (gameState === "start") {
          setGameState("level_select");
        } else if (
          (gameState === "playing" && !isPausedRef.current) ||
          gameState === "multiplayer_playing"
        ) {
          isThrusting.current = true;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        isThrusting.current = false;
      }
    };

    const handleBlur = () => {
      if (
        isPlayingRef.current &&
        !isMultiplayerRef.current &&
        !isPausedRef.current
      ) {
        togglePause();
      }
    };
    const handleVisibilityChange = () => {
      if (
        document.hidden &&
        isPlayingRef.current &&
        !isMultiplayerRef.current &&
        !isPausedRef.current
      ) {
        togglePause();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [gameState, togglePause]);

  useEffect(() => {
    if (gameState === "leaderboard") {
      fetchLeaderboardData();
    }
    if (gameState === "start") {
      fetchPlayerCount().then(setTotalPlayers);
    }
  }, [gameState, leaderboardMode, fetchLeaderboardData]);

  const handlePointerDown = () => {
    if (gameState === "start") {
      setGameState("level_select");
    } else if (
      (gameState === "playing" && !isPausedRef.current) ||
      gameState === "multiplayer_playing"
    ) {
      isThrusting.current = true;
    }
  };

  const handlePointerUp = () => {
    isThrusting.current = false;
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      containerRef.current?.requestFullscreen().catch(() => {});
    }
  };

  // Helper to render ship preview in UI
  const renderShipPreview = (shipId: ShipType, isSelected: boolean) => {
    const ship = SHIPS[shipId];
    return (
      <button
        key={ship.id}
        onClick={(e) => {
          e.stopPropagation();
          selectShip(ship.id);
        }}
        className={`relative flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all cursor-pointer ${
          isSelected
            ? "bg-slate-800 border-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.3)]"
            : "bg-slate-900/50 border-slate-700 hover:border-slate-500 hover:bg-slate-800"
        }`}
      >
        <ShipPreviewCanvas ship={ship} size={80} />
        <span
          className={`font-bold text-sm ${isSelected ? "text-emerald-400" : "text-slate-300"}`}
        >
          {ship.name}
        </span>
        {isSelected && (
          <div className="absolute -top-2 -right-2 bg-emerald-500 text-slate-900 rounded-full p-1">
            <Star className="w-3 h-3 fill-current" />
          </div>
        )}
      </button>
    );
  };

  const { currentRank, nextRank } = getRank(score);
  return (
    <div
      ref={containerRef}
      className="relative aspect-[4/3] w-[min(100vw,calc(100dvh*4/3))] max-w-4xl bg-slate-900 overflow-hidden shadow-2xl sm:rounded-xl sm:ring-4 sm:ring-slate-800 touch-none select-none"
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH * Math.min(window.devicePixelRatio || 1, 2)}
        height={CANVAS_HEIGHT * Math.min(window.devicePixelRatio || 1, 2)}
        className="w-full h-full block cursor-pointer touch-none"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />

      {/* Portrait phones: prompt to rotate for fullscreen landscape play */}
      {!rotateHintDismissed && (
        <div className="absolute inset-0 z-50 hidden flex-col items-center justify-center gap-4 bg-slate-950/95 text-center p-6 [@media(orientation:portrait)_and_(max-width:820px)]:flex">
          <Smartphone className="w-14 h-14 text-cyan-400 rotate-90" />
          <p className="text-white text-xl font-bold">把手機轉橫的玩</p>
          <p className="text-slate-300 text-sm">
            轉橫之後遊戲會填滿整個螢幕，不會擠在一起
          </p>
          <button
            onClick={() => setRotateHintDismissed(true)}
            className="mt-2 bg-slate-800 hover:bg-slate-700 text-slate-200 px-4 py-2 rounded-lg font-bold cursor-pointer"
          >
            先直式看
          </button>
        </div>
      )}

      {/* Name Input Screen */}
      {gameState === "name_input" && (
        <div className="absolute inset-0 bg-slate-900/95 backdrop-blur-sm flex flex-col items-center justify-center">
          <div className="flex flex-col items-center gap-6 bg-slate-800/50 p-12 rounded-3xl border border-slate-700 backdrop-blur-md">
            <h1 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-br from-emerald-400 to-cyan-500 tracking-tight">
              SKY DASH
            </h1>
            <p className="text-xl text-slate-300 font-semibold">
              Enter Your Name
            </p>

            <input
              type="text"
              value={playerName}
              onChange={(e) => {
                const newName = e.target.value.slice(0, 20);
                setPlayerName(newName);
              }}
              onKeyPress={(e) => {
                if (e.key === "Enter" && playerName.trim()) {
                  setGameState("start");
                }
              }}
              autoFocus
              maxLength={20}
              className="w-full max-w-xs bg-slate-900 border-2 border-slate-700 focus:border-emerald-500 rounded-xl px-6 py-4 text-white text-center text-xl focus:outline-none transition-colors"
              placeholder="Type your name..."
            />

            <button
              onClick={() => {
                if (playerName.trim()) {
                  setGameState("start");
                }
              }}
              disabled={!playerName.trim()}
              className="w-full max-w-xs bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-500 text-slate-900 font-black text-lg px-6 py-4 rounded-xl transition-all hover:scale-105 disabled:hover:scale-100 cursor-pointer"
            >
              START
            </button>
          </div>
        </div>
      )}

      {/* Top HUD */}
      {gameState === "playing" && (
        <div className="absolute top-0 left-0 w-full p-6 flex flex-col gap-4 pointer-events-none">
          <div className="flex justify-between items-start">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <div className="bg-slate-800/80 backdrop-blur px-4 py-2 rounded-lg border border-slate-700 flex items-center gap-3">
                  <Trophy className={`w-5 h-5 ${currentRank.color}`} />
                  <span className="text-white font-mono text-xl font-bold">
                    {score}
                  </span>
                </div>
                {comboState.count >= 2 && (
                  <div className="bg-slate-800/80 backdrop-blur px-3 py-2 rounded-lg border border-amber-500/50 flex flex-col items-start gap-1">
                    <div className="flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-amber-400" />
                      <span className="text-amber-400 font-mono text-sm font-bold">
                        COMBO x{comboState.count}
                      </span>
                      <span className="text-white bg-amber-500/20 text-amber-300 text-xs font-mono font-bold px-2 py-0.5 rounded">
                        {comboState.multiplier.toFixed(1)}x
                      </span>
                    </div>
                    <div className="w-full h-1 bg-slate-700 rounded overflow-hidden">
                      <div
                        className="h-full bg-amber-400 transition-none"
                        style={{ width: `${(comboState.timer / 240) * 100}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <div className="bg-slate-800/50 backdrop-blur px-3 py-1 rounded-lg border border-slate-700/50 flex items-center gap-2">
                  <span
                    className={`font-mono text-sm font-bold ${LEVELS[currentLevel].color}`}
                  >
                    {LEVELS[currentLevel].name.toUpperCase()}
                  </span>
                </div>
                <div className="bg-slate-800/50 backdrop-blur px-3 py-1 rounded-lg border border-slate-700/50 flex items-center gap-2">
                  <span className={`font-mono text-xs font-bold text-gray-400`}>
                    MAP: {LEVELS[currentLevel].id.toUpperCase()}
                  </span>
                </div>
                <div className="bg-slate-800/50 backdrop-blur px-3 py-1 rounded-lg border border-slate-700/50 flex items-center gap-2">
                  <span
                    className={`font-mono text-sm font-bold ${currentRank.color}`}
                  >
                    {currentRank.name}
                  </span>
                </div>
                <button
                  onClick={copyWorldCode}
                  className={`bg-slate-800/50 backdrop-blur px-3 py-1 rounded-lg border flex items-center gap-2 cursor-pointer transition-all pointer-events-auto ${
                    copiedWorldCode
                      ? "border-green-500/50 bg-green-500/10"
                      : "border-slate-700/50 hover:border-cyan-500/50 hover:bg-slate-700/50"
                  }`}
                  title="Click to copy world code"
                >
                  <span
                    className={`font-mono text-xs font-bold ${copiedWorldCode ? "text-green-400" : "text-cyan-400"}`}
                  >
                    {copiedWorldCode
                      ? "COPIED!"
                      : `WORLD: ${generateWorldCode(currentSeedRef.current)}`}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2 items-end">
              <div className="flex gap-2">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePause();
                  }}
                  className="bg-slate-700/80 hover:bg-slate-600 text-white px-4 py-2 rounded-lg font-bold transition-all cursor-pointer pointer-events-auto flex items-center gap-2"
                  title="暫停 / 繼續 (P)"
                >
                  {isPaused ? (
                    <Play className="w-4 h-4" />
                  ) : (
                    <Pause className="w-4 h-4" />
                  )}
                  <span>{isPaused ? "RESUME" : "PAUSE"}</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFullscreen();
                  }}
                  className="bg-slate-700/80 hover:bg-slate-600 text-white px-3 py-2 rounded-lg font-bold transition-all cursor-pointer pointer-events-auto flex items-center"
                  title="全螢幕"
                >
                  <Maximize className="w-4 h-4" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    exitSinglePlayerGame();
                  }}
                  className="bg-red-600/80 hover:bg-red-500 text-white px-4 py-2 rounded-lg font-bold transition-all cursor-pointer pointer-events-auto flex items-center gap-2"
                >
                  <X className="w-4 h-4" />
                  <span>EXIT</span>
                </button>
              </div>
              <div className="flex gap-2 flex-wrap justify-end">
                {powerups.shield > 0 && (
                  <div className="px-3 py-2 rounded-lg border flex items-center gap-2 shield-active">
                    <Shield className={`w-5 h-5 ${powerups.shield > 120 ? 'text-blue-400' : powerups.shield > 60 ? 'text-purple-400' : 'text-pink-400'}`} />
                    <span className={`font-mono text-sm ${powerups.shield > 120 ? 'text-blue-300' : powerups.shield > 60 ? 'text-purple-300' : 'text-pink-300'}`}>
                      {Math.ceil(powerups.shield / 60)}s
                    </span>
                  </div>
                )}
              {powerups.boost > 0 && (
                <div className="bg-orange-500/20 px-3 py-2 rounded-lg border border-orange-500/50 flex items-center gap-2 animate-pulse">
                  <Zap className="w-5 h-5 text-orange-400" />
                  <span className="text-orange-300 font-mono text-sm">
                    {Math.ceil(powerups.boost / 60)}s
                  </span>
                </div>
              )}
              {powerups.doubleScore > 0 && (
                <div className="bg-yellow-500/20 px-3 py-2 rounded-lg border border-yellow-500/50 flex items-center gap-2 animate-pulse">
                  <Star className="w-5 h-5 text-yellow-400" />
                  <span className="text-yellow-300 font-mono text-sm">
                    {Math.ceil(powerups.doubleScore / 60)}s
                  </span>
                </div>
              )}
              {powerups.weapon > 0 && (
                <div className="bg-green-500/20 px-3 py-2 rounded-lg border border-green-500/50 flex items-center gap-2 animate-pulse">
                  <Crosshair className="w-5 h-5 text-green-400" />
                  <span className="text-green-300 font-mono text-sm">
                    {Math.ceil(powerups.weapon / 60)}s
                  </span>
                </div>
              )}
              {powerups.star > 0 && (
                <div className="bg-yellow-300/20 px-3 py-2 rounded-lg border border-yellow-300/50 flex items-center gap-2 animate-pulse">
                  <Star className="w-5 h-5 text-yellow-300" />
                  <span className="text-yellow-200 font-mono text-sm">
                    {Math.ceil(powerups.star / 60)}s
                  </span>
                </div>
              )}
              {powerups.slow > 0 && (
                <div className="bg-purple-500/20 px-3 py-2 rounded-lg border border-purple-500/50 flex items-center gap-2 animate-pulse">
                  <History className="w-5 h-5 text-purple-400" />
                  <span className="text-purple-300 font-mono text-sm">
                    {Math.ceil(powerups.slow / 60)}s
                  </span>
                </div>
              )}
              </div>
            </div>
          </div>

          {/* Progress Bar (Rank) */}
          <div className="w-full max-w-md mx-auto flex flex-col gap-1">
            <div className="flex justify-between text-xs font-mono font-bold">
              <span className={currentRank.color}>{currentRank.name}</span>
              {currentRank.name !== nextRank.name && (
                <span className={nextRank.color}>{nextRank.name}</span>
              )}
            </div>
            <div className="w-full bg-slate-800/80 backdrop-blur rounded-full h-3 border border-slate-700 overflow-hidden relative">
              <div
                className={`h-full bg-gradient-to-r ${currentRank.from} ${currentRank.to} transition-all duration-100`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
          {/* Boss HP Bar */}
          {bossUi.active && (
            <div className="w-full max-w-md mx-auto flex flex-col gap-1">
              <div className="flex justify-between text-xs font-mono font-bold">
                <span className="text-orange-400">BOSS LV.{bossUi.level}</span>
                <span className="text-orange-300">
                  {bossUi.hp} / {bossUi.maxHp}
                </span>
              </div>
              <div className="w-full bg-slate-800/80 backdrop-blur rounded-full h-4 border border-orange-500/50 overflow-hidden relative">
                <div
                  className="h-full bg-gradient-to-r from-red-600 to-orange-500 transition-all duration-150"
                  style={{ width: `${Math.max(0, (bossUi.hp / bossUi.maxHp) * 100)}%` }}
                />
              </div>
            </div>
          )}
          {/* Pause Overlay */}
          {isPaused && (
            <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-auto z-50">
              <h2 className="text-5xl font-black text-white mb-4 tracking-tight">
                PAUSED
              </h2>
              <p className="text-slate-300 text-lg mb-8">
                按 P 或點擊按鈕繼續遊戲
              </p>
              <button
                onClick={togglePause}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-black text-xl px-8 py-4 rounded-xl transition-all hover:scale-105 cursor-pointer flex items-center gap-2"
              >
                <Play className="w-5 h-5" />
                繼續遊戲
              </button>
            </div>
          )}
        </div>
      )}

      {/* Start Screen */}
      {gameState === "start" && (
        <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm flex flex-col items-center justify-center">
          <h1 className="mt-[64px] text-6xl font-black text-transparent bg-clip-text bg-gradient-to-br from-emerald-400 to-cyan-500 mb-3 tracking-tight">
            SKY DASH
          </h1>
          {totalPlayers > 0 && (
            <p className="text-slate-400 text-sm mb-8">
              已有{" "}
              <span className="text-emerald-400 font-bold">
                {totalPlayers.toLocaleString()}
              </span>{" "}
              位玩家挑戰過
            </p>
          )}

          {gameConfig?.announcement && (
            <div className="mb-4 px-5 py-2 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-200 text-sm font-bold pointer-events-none">
              📢 {gameConfig.announcement}
            </div>
          )}
          {gameConfig?.event.eventName && (
            <div className="mb-4 px-5 py-2 rounded-full bg-fuchsia-500/15 border border-fuchsia-400/50 text-fuchsia-200 text-sm font-bold pointer-events-none">
              🎉 活動：{gameConfig.event.eventName}
              {gameConfig.event.coinMultiplier > 1 &&
                `（金幣 ${gameConfig.event.coinMultiplier} 倍）`}
            </div>
          )}

          <div className="flex flex-col items-center gap-3 mb-6 pointer-events-auto">
            <button
              onClick={(e) => {
                e.stopPropagation();
                startDailyChallenge();
              }}
              className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-900 px-8 py-3 rounded-full font-black text-lg transition-all hover:scale-105 cursor-pointer"
            >
              📅 每日挑戰
              {dailyChallenge ? `（${dailyChallenge.date}）` : ""}
            </button>
            {dailyChallenge && dailyChallenge.rows.length > 0 && (
              <div className="bg-slate-800/70 border border-slate-700 rounded-xl px-5 py-3 text-sm">
                <div className="text-amber-300 font-bold mb-1">今日挑戰前 10 名</div>
                {dailyChallenge.rows.map((r, i) => (
                  <div key={i} className="flex justify-between gap-8 text-slate-300">
                    <span>{i + 1}. {r.playerName}</span>
                    <span className="font-mono font-bold text-white">{r.score.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
            {profile && (
              <div className="bg-slate-800/70 border border-slate-700 rounded-xl px-5 py-3 text-sm text-slate-300">
                <div className="text-cyan-300 font-bold">
                  {profile.name}｜最佳 {profile.best_score.toLocaleString()} 分｜
                  {profile.games} 局｜金幣 {profile.coins_total}
                </div>
                <div className="mt-1 flex flex-wrap gap-1 justify-center">
                  {ACHIEVEMENT_DEFS.map((a) => {
                    const unlocked = profile.achievements.includes(a.id);
                    return (
                      <span
                        key={a.id}
                        title={a.desc}
                        className={
                          unlocked
                            ? "px-2 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-400/60 text-yellow-200 text-xs font-bold"
                            : "px-2 py-0.5 rounded-full bg-slate-700/50 border border-slate-600 text-slate-500 text-xs"
                        }
                      >
                        {unlocked ? "🏆" : "🔒"} {a.label}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="absolute top-6 right-6 flex gap-3">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("multiplayer_lobby");
              }}
              className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg border border-indigo-400 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Users className="w-5 h-5" />
              <span className="font-bold">Multiplayer</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("ship_select");
              }}
              className="bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 rounded-lg border border-slate-600 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plane className="w-5 h-5" />
              <span className="font-bold">Hangar</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("history");
              }}
              className="bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 rounded-lg border border-slate-600 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <History className="w-5 h-5" />
              <span className="font-bold">History</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("leaderboard");
              }}
              className="bg-yellow-600 hover:bg-yellow-500 text-white px-4 py-2 rounded-lg border border-yellow-400 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Trophy className="w-5 h-5" />
              <span className="font-bold">Leaderboard</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowInstructions(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg border border-emerald-400 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <HelpCircle className="w-5 h-5" />
              <span className="font-bold">遊戲說明</span>
            </button>
          </div>

          {showInstructions && (
            <div className="absolute inset-0 bg-slate-900/95 z-50 flex flex-col items-center justify-center p-8">
              <div className="w-full max-w-2xl bg-slate-800 border border-slate-700 rounded-3xl p-8 overflow-y-auto max-h-[80vh]">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-3xl font-black text-white">遊戲說明</h2>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowInstructions(false);
                    }}
                    className="p-2 bg-slate-700 hover:bg-slate-600 rounded-full transition-colors cursor-pointer"
                  >
                    <X className="w-6 h-6 text-slate-300" />
                  </button>
                </div>

                <div className="space-y-6 text-slate-300 leading-relaxed pointer-events-auto">
                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      基本操作
                    </h3>
                    <ul className="list-disc pl-5 space-y-2">
                      <li>
                        <strong>電腦版：</strong>按住{" "}
                        <code>空白鍵 (Space)</code> 或 <code>滑鼠左鍵</code>{" "}
                        讓飛船上升，放開則會依重力下降。按{" "}
                        <code>P 鍵</code> 可暫停／繼續遊戲，畫面右上角也有暫停和全螢幕按鈕。
                      </li>
                      <li>
                        <strong>手機/平板版：</strong>
                        點擊並按住螢幕任何地方讓飛船上升，放開則會下降。把手機轉橫的玩，遊戲會填滿整個螢幕。
                      </li>
                      <li>
                        開局有短暫的「GET READY!」準備時間，先看清楚障礙物再衝。
                      </li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      遊戲目標與計分
                    </h3>
                    <ul className="list-disc pl-5 space-y-2">
                      <li>避開所有障礙物，飛得越遠分數越高，撞到障礙物或飛出畫面上下邊界遊戲就結束。</li>
                      <li><strong>金幣：</strong>每顆 100 分，吃金幣會累積連擊（Combo）。</li>
                      <li><strong>連擊倍率：</strong>連擊 3 次 1.5 倍、6 次 2 倍、10 次 2.5 倍、15 次 3 倍，太久沒吃金幣連擊會歸零。</li>
                      <li><strong>獎盃：</strong>直接加 1000 分（雙倍分數期間 2000 分）。</li>
                      <li><strong>摧毀障礙物：</strong>用護盾、衝刺、無敵星撞碎或子彈擊碎，每個加 50 分。</li>
                      <li><strong>段位：</strong>銅牌 Bronze → 銀牌 Silver（1000 分）→ 金牌 Gold（3000 分）→ 白金 Platinum（6000 分）→ 鑽石 Diamond（10000 分）→ 大師 Master（15000 分）→ 宗師 Grandmaster（25000 分）。</li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      障礙物與敵人
                    </h3>
                    <ul className="list-disc pl-5 space-y-2">
                      <li><strong>柱子：</strong>上下兩根柱子中間有缺口，從缺口穿過去。柱子的顏色和花紋會跟著背景場景改變。</li>
                      <li><strong>移動柱：</strong>1500 分之後出現，會上下移動，柱子上的箭頭會指出它移動的方向。</li>
                      <li><strong>雷射門：</strong>每 3000 分來一道。先出現虛線警告，接著雷射光束打開，上下兩端的發射器也不能碰，要抓時機通過。</li>
                      <li><strong>追蹤飛彈：</strong>會停在畫面右邊等一下再發射，然後追著你的飛船飛，要上下閃開或用道具摧毀它。</li>
                      <li><strong>Boss：</strong>只有困難（Hard）以上的關卡才有，每 2000 分出現一隻，會發射子彈。用武器或飛彈攻擊它，血量越低顏色越紅，擊敗可獲得大量分數。</li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      隨機背景場景
                    </h3>
                    <p>
                      每一局開始會隨機換一個場景，障礙物的顏色和花紋也會跟著變：
                    </p>
                    <ul className="list-disc pl-5 space-y-2 mt-2">
                      <li><strong>深空藍：</strong>太空站和隕石，紅色斜紋柱。</li>
                      <li><strong>紫色星雲：</strong>城堡塔樓，紫色水晶紋柱。</li>
                      <li><strong>青綠極光：</strong>雪山和極光，會下雪，青綠波浪紋柱。</li>
                      <li><strong>夕陽橘：</strong>火山和岩漿，飄著火星，橘色圓點紋柱。</li>
                      <li><strong>粉紅星雲：</strong>城市大樓亮著窗燈，飄著花瓣，粉紅菱形紋柱。</li>
                      <li><strong>翡翠星系：</strong>森林山丘和松樹，有螢火蟲，綠色六角紋柱。</li>
                      <li><strong>地城模式：</strong>固定紫色城堡場景，柱子上有 CSIE 符文。</li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      道具說明
                    </h3>
                    <ul className="space-y-3">
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-yellow-400/20 border-2 border-yellow-400 flex items-center justify-center shrink-0">
                          <Coins className="w-4 h-4 text-yellow-300" />
                        </div>
                        <div>
                          <strong>金幣 (Coin)：</strong> 每顆 100
                          分，連續吃可以累積連擊倍率，最高 3 倍。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-blue-500/20 border-2 border-blue-500 flex items-center justify-center shrink-0">
                          <Shield className="w-4 h-4 text-blue-400" />
                        </div>
                        <div>
                          <strong>護盾 (Shield)：</strong> 獲得無敵狀態 10
                          秒，可抵擋一次撞擊。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-orange-500/20 border-2 border-orange-500 flex items-center justify-center shrink-0">
                          <Zap className="w-4 h-4 text-orange-400" />
                        </div>
                        <div>
                          <strong>衝刺 (Boost)：</strong> 獲得極速衝刺 5
                          秒，期間無敵且會摧毀障礙物。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-yellow-500/20 border-2 border-yellow-500 flex items-center justify-center shrink-0">
                          <Star className="w-4 h-4 text-yellow-400" />
                        </div>
                        <div>
                          <strong>雙倍分數 (Double Score)：</strong> 10
                          秒內獲得的分數變為兩倍。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-green-500/20 border-2 border-green-500 flex items-center justify-center shrink-0">
                          <Crosshair className="w-4 h-4 text-green-400" />
                        </div>
                        <div>
                          <strong>武器 (Weapon)：</strong> 獲得發射子彈的能力 8
                          秒，可擊碎前方障礙物或攻擊 Boss。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-amber-400/20 border-2 border-amber-400 flex items-center justify-center shrink-0">
                          <Sparkles className="w-4 h-4 text-amber-400" />
                        </div>
                        <div>
                          <strong>無敵星 (Star)：</strong> 獲得完全無敵狀態 10
                          秒，閃爍發光並摧毀所有碰到的障礙物。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-purple-500/20 border-2 border-purple-500 flex items-center justify-center shrink-0">
                          <Clock className="w-4 h-4 text-purple-400" />
                        </div>
                        <div>
                          <strong>減速 (Slow)：</strong> 5
                          秒內讓遊戲速度減緩，更容易閃避障礙物。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-red-500/20 border-2 border-red-500 flex items-center justify-center shrink-0">
                          <Rocket className="w-4 h-4 text-red-400" />
                        </div>
                        <div>
                          <strong>飛彈 (Missile)：</strong>{" "}
                          立即發射一枚導彈，摧毀前方障礙物。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-fuchsia-500/20 border-2 border-fuchsia-500 flex items-center justify-center shrink-0">
                          <Orbit className="w-4 h-4 text-fuchsia-400" />
                        </div>
                        <div>
                          <strong>傳送門 (Portal)：</strong>{" "}
                          隨機傳送飛船到另一個安全位置，躲避危機。
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-yellow-500/20 border-2 border-yellow-500 flex items-center justify-center shrink-0">
                          <Trophy className="w-4 h-4 text-yellow-400" />
                        </div>
                        <div>
                          <strong>獎盃 (Trophy)：</strong> 獲得大量分數 (1000分)
                        </div>
                      </li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      遊戲模式與難度
                    </h3>
                    <ul className="list-disc pl-5 space-y-2">
                      <li><strong>Easy 簡單：</strong>速度慢、障礙少，沒有 Boss，適合新手。</li>
                      <li><strong>Medium 普通：</strong>速度中等，沒有 Boss。</li>
                      <li><strong>Hard 困難：</strong>速度快，每 2000 分有 Boss。</li>
                      <li><strong>Expert 專家：</strong>速度更快、障礙更密，有 Boss。</li>
                      <li><strong>Insane 瘋狂：</strong>最快最密，有 Boss，挑戰極限。</li>
                      <li><strong>CSIE Dungeon 地城：</strong>紫色城堡場景的特殊模式。</li>
                      <li>
                        <strong>多人模式 (Multiplayer)：</strong>
                        可以建立房間並邀請朋友一起競速，首先到達終點線的玩家獲勝。
                      </li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      機庫：12 艘飛船
                    </h3>
                    <p>
                      在機庫（Hangar）可以換飛船，每艘大小不同，大的比較容易撞到、小的比較靈活，選你喜歡的：
                    </p>
                    <ul className="list-disc pl-5 space-y-2 mt-2">
                      <li>Classic Dart 經典飛鏢、Stealth Wing 匿蹤翼、UFO Saucer 飛碟、Pixel Box 像素方塊</li>
                      <li>X-Fighter X 戰機、Space Shuttle 太空梭、Star Cruiser 星際巡洋艦、Needle Dart 針形飛鏢</li>
                      <li>Rocket 火箭、Bat Wing 蝙蝠翼、Crystal Gem 水晶寶石、Ring Runner 光環跑者</li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      排行榜與紀錄
                    </h3>
                    <ul className="list-disc pl-5 space-y-2">
                      <li><strong>全球排行榜：</strong>打完一局分數會自動送上排行榜，全世界玩家都看得到。</li>
                      <li><strong>Daily Top 10：</strong>今天的前 10 名，每天重新計算。</li>
                      <li><strong>Historical Top 10：</strong>歷史最高分前 10 名。</li>
                      <li><strong>個人紀錄（History）：</strong>你自己的每一局成績會存在這台裝置上。</li>
                      <li>主選單會顯示已經有多少位玩家挑戰過。</li>
                    </ul>
                  </section>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-6 mb-12 pointer-events-none">
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-blue-500/20 border-2 border-blue-500 flex items-center justify-center">
                <Shield className="w-6 h-6 text-blue-400" />
              </div>
              <div>
                <div className="text-white font-bold">Shield (8%)</div>
                <div className="text-slate-400 text-sm">Invincible for 10s</div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-orange-500/20 border-2 border-orange-500 flex items-center justify-center">
                <Zap className="w-6 h-6 text-orange-400" />
              </div>
              <div>
                <div className="text-white font-bold">Boost (8%)</div>
                <div className="text-slate-400 text-sm">
                  Extreme speed for 5s
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-yellow-500/20 border-2 border-yellow-500 flex items-center justify-center">
                <Star className="w-6 h-6 text-yellow-400" />
              </div>
              <div>
                <div className="text-white font-bold">Double Score (10%)</div>
                <div className="text-slate-400 text-sm">2x Points for 10s</div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-green-500/20 border-2 border-green-500 flex items-center justify-center">
                <Crosshair className="w-6 h-6 text-green-400" />
              </div>
              <div>
                <div className="text-white font-bold">Weapon (8%)</div>
                <div className="text-slate-400 text-sm">Auto-shoot for 8s</div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-purple-500/20 border-2 border-purple-500 flex items-center justify-center">
                <Star className="w-6 h-6 text-purple-400" />
              </div>
              <div>
                <div className="text-white font-bold">Star (8%)</div>
                <div className="text-slate-400 text-sm">
                  Invincible & destroys all for 10s
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-green-500/20 border-2 border-green-500 flex items-center justify-center">
                <History className="w-6 h-6 text-green-400" />
              </div>
              <div>
                <div className="text-white font-bold">Slow (8%)</div>
                <div className="text-slate-400 text-sm">Slows time for 5s</div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-red-500/20 border-2 border-red-500 flex items-center justify-center">
                <Rocket className="w-6 h-6 text-red-400" />
              </div>
              <div>
                <div className="text-white font-bold">Missile (8%)</div>
                <div className="text-slate-400 text-sm">
                  Fires a missile, +200 pts on hit
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4 bg-slate-800/50 p-3 rounded-xl">
              <div className="w-12 h-12 rounded-full bg-purple-500/20 border-2 border-purple-500 flex items-center justify-center">
                <Orbit className="w-6 h-6 text-purple-400" />
              </div>
              <div>
                <div className="text-white font-bold">Portal (8%)</div>
                <div className="text-slate-400 text-sm">
                  Teleports you anywhere
                </div>
              </div>
            </div>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setGameState("level_select");
            }}
            className="flex items-center gap-3 bg-emerald-500 hover:bg-emerald-400 text-slate-900 px-8 py-4 rounded-full font-bold text-xl transition-all hover:scale-105 cursor-pointer"
          >
            <Play className="w-6 h-6 fill-current" />
            <span>START GAME</span>
          </button>
        </div>
      )}

      {/* Ship Select Screen (Hangar) */}
      {gameState === "ship_select" && (
        <div className="absolute inset-0 bg-slate-900/95 backdrop-blur-md flex flex-col items-center justify-center p-8">
          <div className="w-full max-w-3xl bg-slate-800 rounded-2xl border border-slate-700 flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-slate-700">
              <h2 className="text-2xl font-bold text-white flex items-center gap-3">
                <Plane className="w-6 h-6 text-emerald-400" />
                Hangar - Select Ship
              </h2>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setGameState("start");
                }}
                className="text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-8 h-8" />
              </button>
            </div>

            <div className="p-8 grid grid-cols-2 md:grid-cols-4 gap-6">
              {(Object.keys(SHIPS) as ShipType[]).map((shipId) =>
                renderShipPreview(shipId, currentShip === shipId),
              )}
            </div>

            <div className="p-6 bg-slate-900/50 border-t border-slate-700 flex justify-between items-center rounded-b-2xl">
              <div className="text-slate-400">
                Selected:{" "}
                <span className="text-white font-bold">
                  {SHIPS[currentShip].name}
                </span>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setGameState("start");
                }}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-900 px-6 py-2 rounded-lg font-bold transition-colors cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Level Select Screen */}
      {gameState === "level_select" && (
        <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-md overflow-y-auto flex flex-col items-center p-8">
          <div className="flex flex-col items-center w-full">
            <h2 className="text-4xl font-black text-white mb-8 tracking-tight sticky top-0 z-10">
              SELECT LEVEL
            </h2>

            <div className="w-full max-w-2xl mb-8 bg-slate-800 p-4 rounded-xl border border-slate-700">
              <label className="block text-sm font-bold text-slate-300 mb-2">
                Enter World Code (Optional)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={worldCodeInput}
                  onChange={(e) =>
                    setWorldCodeInput(e.target.value.toUpperCase().slice(0, 6))
                  }
                  placeholder="e.g., A1B2C3"
                  maxLength={6}
                  className="flex-1 bg-slate-700 border border-slate-600 rounded-lg px-4 py-2 text-white font-mono text-center uppercase placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <button
                  onClick={() => {
                    if (worldCodeInput.length === 6) {
                      const seed = codeToSeed(worldCodeInput);
                      currentSeedRef.current = seed;
                      startGame(currentLevel, true);
                      setWorldCodeInput("");
                    }
                  }}
                  className={`px-6 py-2 rounded-lg font-bold transition-all ${
                    worldCodeInput.length === 6
                      ? "bg-cyan-600 hover:bg-cyan-500 text-white cursor-pointer"
                      : "bg-slate-600 text-slate-400 cursor-not-allowed"
                  }`}
                >
                  Load
                </button>
              </div>
              <p className="text-xs text-slate-400 mt-2">
                Enter a 6-character world code to replay a world
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-2xl">
              {(Object.keys(LEVELS) as Difficulty[]).map((levelKey) => {
                const level = LEVELS[levelKey];
                const hasBoss =
                  levelKey === "hard" ||
                  levelKey === "expert" ||
                  levelKey === "insane";
                return (
                  <button
                    key={level.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      startGame(level.id);
                    }}
                    className="bg-slate-800 hover:bg-slate-700 p-6 rounded-2xl border border-slate-700 flex flex-col items-start gap-2 transition-all hover:scale-105 cursor-pointer group"
                  >
                    <div
                      className={`text-2xl font-bold ${level.color} flex items-center justify-between w-full`}
                    >
                      {level.name}
                      <ChevronRight className="w-6 h-6 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <div className="text-slate-400 text-sm text-left">
                      Speed: {level.baseSpeed}x <br />
                      Boss: {hasBoss ? "有" : "無"} <br />
                      Endless Mode
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("start");
              }}
              className="mt-8 mb-8 text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              Back to Menu
            </button>
          </div>
        </div>
      )}

      {/* History Screen */}
      {gameState === "history" && (
        <div className="absolute inset-0 bg-slate-900/95 backdrop-blur-md flex flex-col items-center justify-center p-8">
          <div className="w-full max-w-2xl bg-slate-800 rounded-2xl border border-slate-700 flex flex-col h-[80%]">
            <div className="flex justify-between items-center p-6 border-b border-slate-700">
              <h2 className="text-2xl font-bold text-white flex items-center gap-3">
                <History className="w-6 h-6 text-emerald-400" />
                Score History
              </h2>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setGameState("start");
                }}
                className="text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-8 h-8" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
              {history.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-500 font-mono">
                  No records yet. Play a game!
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {history.map((record, index) => (
                    <div
                      key={index}
                      className="flex justify-between items-center bg-slate-900/50 p-4 rounded-lg border border-slate-700/50"
                    >
                      <div className="flex items-center gap-4">
                        <span className="text-slate-500 font-mono w-8">
                          #{index + 1}
                        </span>
                        <div className="flex flex-col">
                          <span className="text-slate-300 text-sm">
                            {record.date}
                          </span>
                          <div className="flex gap-2 text-xs font-mono mt-1">
                            <span className="text-slate-400">
                              [{record.level}]
                            </span>
                            <span className="text-emerald-400">
                              {record.rank}
                            </span>
                          </div>
                        </div>
                      </div>
                      <span className="text-xl font-bold text-yellow-500 font-mono">
                        {record.score.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Leaderboard Screen */}
      {gameState === "leaderboard" && (
        <div className="absolute inset-0 bg-slate-900/95 backdrop-blur-md flex flex-col items-center justify-center p-8">
          <div className="w-full max-w-3xl bg-slate-800 rounded-2xl border border-slate-700 flex flex-col h-[80%]">
            <div className="flex justify-between items-center p-6 border-b border-slate-700">
              <h2 className="text-2xl font-bold text-white flex items-center gap-3">
                <Trophy className="w-6 h-6 text-yellow-400" />
                Leaderboard
              </h2>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setGameState("start");
                }}
                className="text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-8 h-8" />
              </button>
            </div>

            <div className="flex gap-4 p-6 border-b border-slate-700 pointer-events-auto">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLeaderboardMode("daily");
                }}
                className={`px-4 py-2 rounded-lg font-bold transition-colors ${
                  leaderboardMode === "daily"
                    ? "bg-emerald-500 text-slate-900"
                    : "bg-slate-700 text-white hover:bg-slate-600"
                }`}
              >
                Daily Top 10
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLeaderboardMode("historical");
                }}
                className={`px-4 py-2 rounded-lg font-bold transition-colors ${
                  leaderboardMode === "historical"
                    ? "bg-emerald-500 text-slate-900"
                    : "bg-slate-700 text-white hover:bg-slate-600"
                }`}
              >
                Historical Top 10
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
              {leaderboardData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-500 font-mono">
                  Leaderboard data will appear here
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {leaderboardData.map((entry, index) => (
                    <div
                      key={index}
                      className="flex justify-between items-center bg-slate-900/50 p-4 rounded-lg border border-slate-700/50"
                    >
                      <div className="flex items-center gap-4">
                        <span className="text-slate-500 font-mono w-8">
                          #{index + 1}
                        </span>
                        <div className="flex flex-col">
                          <span className="text-slate-300 font-semibold">
                            {entry.playerName}
                          </span>
                          <span className="text-slate-400 text-xs">
                            {entry.date}
                          </span>
                          <div className="flex gap-2 text-xs font-mono mt-1">
                            <span className="text-emerald-400">
                              [{entry.level}]
                            </span>
                            <span className="text-cyan-400">
                              {entry.rank}
                            </span>
                          </div>
                        </div>
                      </div>
                      <span className="text-xl font-bold text-yellow-500 font-mono">
                        {entry.score.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Game Over Screen */}
      {gameState === "victory" && (
        <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-md flex flex-col items-center justify-center pointer-events-none">
          <h2 className="text-5xl font-black text-emerald-400 mb-4 tracking-tight drop-shadow-[0_0_15px_rgba(16,185,129,0.5)]">
            DUNGEON CLEARED!
          </h2>
          <div className="flex flex-col items-center mb-6">
            <Trophy
              className={`w-16 h-16 mb-2 text-yellow-400 drop-shadow-lg`}
            />
            <p className={`text-2xl font-bold font-mono text-yellow-400`}>
              Legendary
            </p>
          </div>
          <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 mb-8 flex flex-col items-center min-w-[240px]">
            <span className="text-slate-400 font-mono mb-1">SCORE</span>
            <span className="text-4xl font-bold text-white mb-4">{score}</span>
            <div className="w-full h-px bg-slate-700 mb-4" />
            <span className="text-slate-500 font-mono text-sm mb-1">BEST</span>
            <span className="text-2xl font-bold text-yellow-500">
              {highScore}
            </span>
          </div>
          <div className="flex gap-4 pointer-events-auto mb-4">
            <button
              onClick={async (e) => {
                e.stopPropagation();
                const id = await uploadReplay({
                  seed: currentSeedRef.current,
                  level: currentLevel,
                  ship: currentShipRef.current,
                  playerName: playerNameRef.current,
                  score: scoreRef.current,
                  inputs: replayInputsRef.current,
                });
                if (id) {
                  const link = `${window.location.origin}${window.location.pathname}?replay=${id}`;
                  setReplayLink(link);
                  navigator.clipboard?.writeText(link).catch(() => {});
                } else {
                  alert("回放上傳失敗，請檢查網路後再試。");
                }
              }}
              className="flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 text-white px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <span>🎬 分享回放</span>
            </button>
          </div>
          {replayLink && (
            <p className="text-fuchsia-200 text-xs mb-4 px-4 break-all pointer-events-auto select-all">
              已複製回放連結：{replayLink}
            </p>
          )}
          <div className="flex gap-4 pointer-events-auto">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("level_select");
              }}
              className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <X className="w-5 h-5" />
              <span>MENU</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                startGame(currentLevel, true);
              }}
              className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-900 px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              <span>PLAY AGAIN</span>
            </button>
          </div>
        </div>
      )}

      {gameState === "gameover" && (
        <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-md flex flex-col items-center justify-center pointer-events-none">
          <h2 className="text-5xl font-black text-red-500 mb-4 tracking-tight">
            CRASHED!
          </h2>
          <div ref={scoreboardRef} className="flex flex-col items-center mb-8">
            <div className="flex flex-col items-center mb-6">
              <Trophy
                className={`w-16 h-16 mb-2 ${currentRank.color} drop-shadow-lg`}
              />
              <p className={`text-2xl font-bold font-mono ${currentRank.color}`}>
                Rank: {currentRank.name}
              </p>
            </div>
            <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 flex flex-col items-center min-w-[240px]">
              <span className="text-slate-400 font-mono mb-1">SCORE</span>
              <span className="text-4xl font-bold text-white mb-4">{score}</span>
              <div className="w-full h-px bg-slate-700 mb-4" />
              <span className="text-slate-500 font-mono text-sm mb-1">BEST ({LEVELS[currentLevel].name})</span>
              <span className="text-2xl font-bold text-yellow-500">
                {Math.max(...history.filter(r => r.level === LEVELS[currentLevel].name).map(r => r.score), 0)}
              </span>
            </div>
          </div>
          <div className="flex gap-4 pointer-events-auto mb-4">
            <button
              onClick={(e) => {
                e.stopPropagation();
                const bestScore = Math.max(...history.filter(r => r.level === LEVELS[currentLevel].name).map(r => r.score), 0);
                const canvas = document.createElement('canvas');
                canvas.width = 600;
                canvas.height = 500;
                const ctx = canvas.getContext('2d')!;

                // Background
                ctx.fillStyle = '#0f172a';
                ctx.fillRect(0, 0, canvas.width, canvas.height);

                // Title
                ctx.fillStyle = '#ef4444';
                ctx.font = 'bold 48px Arial';
                ctx.textAlign = 'center';
                ctx.fillText('CRASHED!', canvas.width / 2, 80);

                // Trophy and Rank
                ctx.fillStyle = currentRank.color === 'text-red-500' ? '#ef4444' :
                                currentRank.color === 'text-orange-500' ? '#f97316' :
                                currentRank.color === 'text-yellow-500' ? '#eab308' :
                                currentRank.color === 'text-green-500' ? '#22c55e' :
                                currentRank.color === 'text-blue-500' ? '#3b82f6' : '#a78bfa';
                ctx.font = 'bold 32px Arial';
                ctx.fillText(`★ ${currentRank.name} ★`, canvas.width / 2, 150);

                // Score
                ctx.fillStyle = '#94a3b8';
                ctx.font = '14px monospace';
                ctx.textAlign = 'center';
                ctx.fillText('SCORE', canvas.width / 2, 230);

                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 48px Arial';
                ctx.fillText(String(score), canvas.width / 2, 280);

                ctx.fillStyle = '#64748b';
                ctx.font = '12px monospace';
                ctx.fillText(`BEST (${LEVELS[currentLevel].name})`, canvas.width / 2, 325);

                ctx.fillStyle = '#eab308';
                ctx.font = 'bold 28px Arial';
                ctx.fillText(String(bestScore), canvas.width / 2, 360);

                const link = document.createElement('a');
                link.href = canvas.toDataURL('image/png');
                link.download = `sky-dash-${currentLevel}-${score}.png`;
                link.click();
              }}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <Sparkles className="w-5 h-5" />
              <span>SCREENSHOT</span>
            </button>
          </div>
          <div className="flex gap-4 pointer-events-auto mb-4">
            <button
              onClick={async (e) => {
                e.stopPropagation();
                const id = await uploadReplay({
                  seed: currentSeedRef.current,
                  level: currentLevel,
                  ship: currentShipRef.current,
                  playerName: playerNameRef.current,
                  score: scoreRef.current,
                  inputs: replayInputsRef.current,
                });
                if (id) {
                  const link = `${window.location.origin}${window.location.pathname}?replay=${id}`;
                  setReplayLink(link);
                  navigator.clipboard?.writeText(link).catch(() => {});
                } else {
                  alert("回放上傳失敗，請檢查網路後再試。");
                }
              }}
              className="flex items-center gap-2 bg-fuchsia-600 hover:bg-fuchsia-500 text-white px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <span>🎬 分享回放</span>
            </button>
          </div>
          {replayLink && (
            <p className="text-fuchsia-200 text-xs mb-4 px-4 break-all pointer-events-auto select-all">
              已複製回放連結：{replayLink}
            </p>
          )}
          <div className="flex gap-4 pointer-events-auto">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setGameState("level_select");
              }}
              className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <X className="w-5 h-5" />
              <span>MENU</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                startGame(currentLevel, true);
              }}
              className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-900 px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              <span>RETRY</span>
            </button>
          </div>
        </div>
      )}

      {/* Multiplayer Lobby */}
      {gameState === "multiplayer_lobby" && (
        <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-md flex flex-col items-center justify-center p-8">
          <div className="bg-slate-800 w-full max-w-md rounded-2xl border border-slate-700 overflow-hidden flex flex-col pointer-events-auto">
            <div className="p-6 border-b border-slate-700 flex justify-between items-center bg-slate-800/50">
              <div className="flex items-center gap-3">
                <Users className="w-6 h-6 text-indigo-400" />
                <h2 className="text-2xl font-black text-white tracking-tight">
                  MULTIPLAYER
                </h2>
              </div>
              <button
                onClick={quitMultiplayer}
                className="text-slate-400 hover:text-white transition-colors cursor-pointer flex-shrink-0 z-50 pointer-events-auto"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 flex flex-col gap-4">
              {!roomState ? (
                <>
                  <div>
                    <label className="block text-slate-400 text-sm font-bold mb-2">
                      Player Name
                    </label>
                    <input
                      type="text"
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-indigo-500"
                      placeholder="Enter your name"
                      disabled={isLobbyLoading}
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (playerName) createRoom();
                      }}
                      disabled={!playerName || isLobbyLoading}
                      className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:text-slate-500 text-white px-4 py-3 rounded-xl font-bold transition-all cursor-pointer"
                    >
                      {isLobbyLoading ? "WAITING..." : "CREATE NEW"}
                    </button>

                    <div className="flex-1 flex gap-2">
                      <input
                        type="text"
                        value={joinRoomIdInput}
                        onChange={(e) => setJoinRoomIdInput(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-3 text-white focus:outline-none focus:border-indigo-500 text-sm"
                        placeholder="Room ID"
                        disabled={isLobbyLoading}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (joinRoomIdInput && playerName) joinRoom();
                        }}
                        disabled={
                          !joinRoomIdInput || !playerName || isLobbyLoading
                        }
                        className="bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 text-white px-4 py-3 rounded-xl font-bold transition-all cursor-pointer"
                      >
                        JOIN
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="bg-slate-900 rounded-lg p-4 border border-slate-700">
                    <h3 className="text-slate-400 text-sm font-bold mb-3 flex justify-between">
                      <span>
                        Room ID:{" "}
                        <span className="text-white select-all">{roomId}</span>
                      </span>
                      {isHostRef.current && (
                        <span className="text-indigo-400">HOST</span>
                      )}
                    </h3>
                    <div className="flex flex-col gap-2">
                      {Object.values(roomState.players).map((p: any) => (
                        <div
                          key={p.id}
                          className="flex items-center gap-3 bg-slate-800 p-2 rounded-lg"
                        >
                          <div
                            className="w-4 h-4 rounded-full"
                            style={{ backgroundColor: p.color }}
                          ></div>
                          <span className="text-white font-bold">
                            {p.name}{" "}
                            {p.id === myPlayerIdRef.current ? "(You)" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-slate-900 rounded-lg p-4 border border-slate-700">
                    <h3 className="text-slate-400 text-sm font-bold mb-3">
                      Race Distance
                    </h3>
                    <select
                      value={multiplayerGoal}
                      onChange={(e) => {
                        const newGoal = parseInt(e.target.value);
                        setMultiplayerGoal(newGoal);
                        roomSocketRef.current?.send(
                          JSON.stringify({ type: "set_goal", goal: newGoal }),
                        );
                      }}
                      disabled={!isHostRef.current}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-indigo-500 disabled:opacity-50"
                    >
                      <option value={1000}>Sprint (1,000)</option>
                      <option value={3000}>Short (3,000)</option>
                      <option value={5000}>Standard (5,000)</option>
                      <option value={10000}>Marathon (10,000)</option>
                      <option value={20000}>Endurance (20,000)</option>
                    </select>
                  </div>
                  {isHostRef.current ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        startRaceMultiplayer();
                      }}
                      className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-900 px-6 py-4 rounded-xl font-black transition-all cursor-pointer mt-2"
                    >
                      START RACE
                    </button>
                  ) : (
                    <div className="text-center p-4 text-slate-400 font-bold bg-slate-800 rounded-lg border border-slate-700 animate-pulse">
                      WAITING FOR HOST TO START...
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Multiplayer Countdown */}
      {gameState === "multiplayer_playing" && countdown !== null && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-50">
          <span className="text-9xl font-black text-white drop-shadow-[0_0_30px_rgba(255,255,255,0.5)] animate-pulse">
            {countdown > 0 ? countdown : "GO!"}
          </span>
        </div>
      )}

      {/* Multiplayer HUD */}
      {gameState === "multiplayer_playing" && (
        <div className="absolute top-0 left-0 w-full p-6 flex justify-between items-start pointer-events-none">
          {/* Top Left: Quit Button & Score */}
          <div className="flex flex-col gap-2">
            <button
              onClick={quitMultiplayer}
              className="flex items-center gap-2 bg-slate-800/80 backdrop-blur px-4 py-2 border border-red-500/30 text-red-400 hover:text-red-300 hover:bg-slate-700/80 rounded-lg pointer-events-auto transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
              <span className="font-bold text-sm">QUIT</span>
            </button>
            <div className="bg-slate-800/80 backdrop-blur px-4 py-2 rounded-lg border border-slate-700 flex items-center gap-3">
              <Trophy className={`w-5 h-5 ${currentRank.color}`} />
              <span className="text-white font-mono text-xl font-bold">
                {score}
              </span>
            </div>
            <div className="bg-slate-800/50 backdrop-blur px-3 py-1 rounded-lg border border-slate-700/50">
              <span className="font-mono text-xs font-bold text-gray-400">
                MAP: {LEVELS[currentLevel].id.toUpperCase()}
              </span>
            </div>
          </div>

          {/* Top Right: Standings */}
          <div className="flex flex-col gap-2 items-end">
            <div className="bg-slate-800/80 backdrop-blur px-4 py-3 rounded-lg border border-slate-700 flex flex-col gap-2 min-w-[280px]">
              <span className="text-slate-400 text-xs font-bold uppercase tracking-wider">
                Players in Race
              </span>
              {[
                myPlayerIdRef.current,
                ...Object.keys(otherPlayersRef.current).filter(
                  (id) => id !== myPlayerIdRef.current,
                ),
              ].map((playerId) => {
                const p =
                  playerId === myPlayerIdRef.current
                    ? {
                        id: myPlayerIdRef.current,
                        name: playerName,
                        color: SHIPS[currentShip].baseColor,
                        progress: scoreRef.current,
                        trophies: trophiesRef.current,
                      }
                    : otherPlayersRef.current[playerId];
                return p ? (
                  <div key={p.id} className="flex flex-col gap-1">
                    <div className="flex justify-between items-center gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: p.color }}
                        ></div>
                        <span
                          className={`text-xs font-bold truncate ${playerId === myPlayerIdRef.current ? "text-emerald-400" : "text-white"}`}
                        >
                          {p.name}
                          {playerId === myPlayerIdRef.current ? " (You)" : ""}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-300 font-mono text-xs">
                          {Math.floor(p.progress)}
                        </span>
                        <span className="text-slate-500 text-xs">
                          {Math.floor((p.progress / multiplayerGoal) * 100)}%
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, (p.progress / multiplayerGoal) * 100)}%`,
                          backgroundColor: p.color,
                        }}
                      ></div>
                    </div>
                  </div>
                ) : null;
              })}
            </div>
          </div>
        </div>
      )}

      {/* Multiplayer Game Over */}
      {gameState === "multiplayer_gameover" && (
        <div className="absolute inset-0 bg-slate-900/90 backdrop-blur-md flex flex-col items-center justify-center pointer-events-none">
          <h2 className="text-5xl font-black text-yellow-500 mb-2 tracking-tight">
            RACE FINISHED!
          </h2>
          <p className="text-xl text-white mb-8">
            {multiplayerWinner === myPlayerIdRef.current
              ? "You won the race!"
              : `${otherPlayersRef.current[multiplayerWinner || ""]?.name || "Someone"} won the race!`}
          </p>

          <div className="bg-slate-800 p-6 rounded-2xl border border-slate-700 mb-8 flex flex-col gap-4 min-w-[300px]">
            <h3 className="text-slate-400 font-bold text-sm uppercase tracking-wider border-b border-slate-700 pb-2">
              Final Standings
            </h3>
            {Object.values(otherPlayersRef.current)
              .sort(
                (a: any, b: any) =>
                  b.progress +
                  b.trophies * 1000 -
                  (a.progress + a.trophies * 1000),
              )
              .map((p: any, index: number) => (
                <div
                  key={p.id}
                  className={`flex justify-between items-center p-3 rounded-lg ${p.id === multiplayerWinner ? "bg-yellow-500/20 border border-yellow-500/50" : "bg-slate-900/50"}`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-black ${index === 0 ? "text-yellow-500" : index === 1 ? "text-slate-300" : index === 2 ? "text-orange-600" : "text-slate-500"}`}
                    >
                      #{index + 1}
                    </span>
                    <span className="text-white font-bold">{p.name}</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-emerald-400 font-mono font-bold">
                      {Math.floor(p.progress)}
                    </span>
                    <span className="text-yellow-500 text-xs font-mono flex items-center gap-1">
                      <Trophy className="w-3 h-3" /> {p.trophies}
                    </span>
                  </div>
                </div>
              ))}
          </div>

          <div className="flex gap-4 pointer-events-auto">
            <button
              onClick={quitMultiplayer}
              className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-6 py-3 rounded-full font-bold transition-all hover:scale-105 cursor-pointer"
            >
              <X className="w-5 h-5" />
              <span>LEAVE ROOM</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
