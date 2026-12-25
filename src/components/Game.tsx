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
} from "lucide-react";
import Peer, { DataConnection } from "peerjs";

import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  GRAVITY,
  THRUST,
  MAX_FALL_SPEED,
  MAX_RISE_SPEED,
  LEVELS,
  SHIPS,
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

  // Multiplayer state
  const [peer, setPeer] = useState<Peer | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const connectionsRef = useRef<DataConnection[]>([]);
  const isHostRef = useRef(false);
  const hostConnectionRef = useRef<DataConnection | null>(null);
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
    // This is handled by user interaction now
  }, []);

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

  const broadcastState = (state: any) => {
    connectionsRef.current.forEach((conn) => {
      conn.send({ type: "room_state", state });
    });
  };

  const hostHandleData = (senderId: string, data: any) => {
    if (data.type === "join") {
      const newState = { ...roomStateRef.current };
      newState.players[senderId] = {
        id: senderId,
        name: data.name,
        color: data.color,
        progress: 0,
        y: 300,
        trophies: 0,
        isFinished: false,
      };
      setRoomState(newState);
      roomStateRef.current = newState;
      otherPlayersRef.current = newState.players;
      broadcastState(newState);
    } else if (data.type === "update_state") {
      if (!roomStateRef.current) return;
      const newState = { ...roomStateRef.current };
      const p = newState.players[senderId];
      if (p) {
        p.progress = data.progress;
        p.y = data.y;
        p.trophies = data.trophies;

        // win condition logic
        if (p.progress >= newState.goal && !p.isFinished) {
          p.isFinished = true;
          if (!newState.winner) {
            newState.status = "finished";

            let highestScore = -1;
            let winnerId = senderId;
            Object.values(newState.players).forEach((player: any) => {
              const finalScore = player.progress + player.trophies * 1000;
              if (finalScore > highestScore) {
                highestScore = finalScore;
                winnerId = player.id;
              }
            });
            newState.winner = winnerId;

            connectionsRef.current.forEach((conn) => {
              conn.send({
                type: "game_over",
                winner: winnerId,
                players: newState.players,
              });
            });

            isPlayingRef.current = false;
            setMultiplayerWinner(winnerId);
            setGameState("multiplayer_gameover");
          }
        }

        setRoomState(newState);
        roomStateRef.current = newState;
        otherPlayersRef.current = newState.players;

        connectionsRef.current.forEach((conn) => {
          conn.send({
            type: "player_updated",
            playerData: {
              id: senderId,
              progress: data.progress,
              y: data.y,
              trophies: data.trophies,
            },
          });
        });
        setLastUpdate(Date.now());
      }
    }
  };

  const clientHandleData = (data: any) => {
    if (data.type === "room_state") {
      setRoomState(data.state);
      if (data.state.goal) {
        setMultiplayerGoal(data.state.goal);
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
      delete newState.players[data.playerId];
      setRoomState(newState);
      roomStateRef.current = newState;
      otherPlayersRef.current = newState.players;
    }
  };

  const createRoom = () => {
    setIsLobbyLoading(true);
    const shortCode = String(Math.floor(Math.random() * 10000)).padStart(
      4,
      "0",
    );
    const newPeer = new Peer(shortCode);
    newPeer.on("open", (id) => {
      setPeer(newPeer);
      peerRef.current = newPeer;
      setRoomId(shortCode);
      roomIdRef.current = shortCode;
      myPlayerIdRef.current = shortCode;
      isHostRef.current = true;

      const initialState = {
        id: shortCode,
        status: "waiting",
        goal: multiplayerGoal,
        players: {
          [shortCode]: {
            id: shortCode,
            name: playerName,
            color: SHIPS[currentShip].baseColor,
            progress: 0,
            y: 300,
            trophies: 0,
            isFinished: false,
          },
        },
      };
      setRoomState(initialState);
      roomStateRef.current = initialState;
      otherPlayersRef.current = initialState.players;
      setIsLobbyLoading(false);
    });

    newPeer.on("connection", (conn) => {
      conn.on("open", () => {
        connectionsRef.current.push(conn);
      });
      conn.on("data", (data: any) => {
        hostHandleData(conn.peer, data);
      });
      conn.on("close", () => {
        connectionsRef.current = connectionsRef.current.filter(
          (c) => c.peer !== conn.peer,
        );
        const newState = { ...roomStateRef.current };
        if (newState.players[conn.peer]) {
          delete newState.players[conn.peer];
          setRoomState(newState);
          roomStateRef.current = newState;
          otherPlayersRef.current = newState.players;
          broadcastState(newState);
        }
      });
    });
  };

  const joinRoom = () => {
    setIsLobbyLoading(true);
    const newPeer = new Peer();
    newPeer.on("open", (id) => {
      setPeer(newPeer);
      peerRef.current = newPeer;
      myPlayerIdRef.current = id;
      isHostRef.current = false;
      roomIdRef.current = joinRoomIdInput;

      const conn = newPeer.connect(joinRoomIdInput);

      conn.on("open", () => {
        hostConnectionRef.current = conn;
        conn.send({
          type: "join",
          name: playerName,
          color: SHIPS[currentShip].baseColor,
        });
        setIsLobbyLoading(false);
      });

      conn.on("data", (data: any) => {
        clientHandleData(data);
      });

      conn.on("close", () => {
        // handle host disconnect
      });
      conn.on("error", () => {
        setIsLobbyLoading(false);
        alert("Failed to connect.");
      });
    });
  };

  const startRaceMultiplayer = () => {
    if (!isHostRef.current || !roomStateRef.current) return;
    const newState = { ...roomStateRef.current };
    newState.status = "playing";
    newState.startTime = Date.now() + 3000;
    const gameSeed = Math.floor(Math.random() * 233280);
    setRoomState(newState);
    roomStateRef.current = newState;

    connectionsRef.current.forEach((conn) => {
      conn.send({
        type: "game_started",
        startTime: newState.startTime,
        seed: gameSeed,
      });
    });

    // Also trigger self
    clientHandleData({
      type: "game_started",
      startTime: newState.startTime,
      seed: gameSeed,
    });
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
    if (!keepSeed) {
      currentSeedRef.current = Math.floor(Math.random() * 233280);
    }
    rngRef.current = new SeededRandom(currentSeedRef.current);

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
          const comboMult = triggerCombo();
          const gained = Math.round(
            100 * (pUps.doubleScore > 0 ? 2 : 1) * comboMult,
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

    // Multiplayer emit
    if (isMultiplayerRef.current) {
      if (isHostRef.current) {
        // If host, handle directly
        hostHandleData(myPlayerIdRef.current, {
          type: "update_state",
          progress: scoreRef.current,
          y: player.y,
          trophies: trophiesRef.current,
        });
      } else if (hostConnectionRef.current) {
        // If guest, send to host
        hostConnectionRef.current.send({
          type: "update_state",
          progress: scoreRef.current,
          y: player.y,
          trophies: trophiesRef.current,
        });
      }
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
    if (peerRef.current) {
      if (!isHostRef.current && hostConnectionRef.current) {
        hostConnectionRef.current.send({
          type: "player_left",
          playerId: myPlayerIdRef.current,
        });
      }
      peerRef.current.destroy();
      peerRef.current = null;
      setPeer(null);
    }
    connectionsRef.current = [];
    hostConnectionRef.current = null;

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
    const lowQ = lowQualityRef.current;
    const sb = lowQ ? 0 : 1; // shadowBlur scale: off on slow devices
    const player = playerRef.current;

    // Background
    if (currentLevel === "dungeon") {
      ctx.fillStyle = "#1e1b4b"; // Dark purple background for dungeon
    } else {
      ctx.fillStyle = "#0f172a";
    }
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
        ctx.fillStyle = "#e2e8f0";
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
      nebula(150, 120, 180, "rgba(99, 102, 241, 0.12)");
      nebula(650, 480, 200, "rgba(14, 165, 233, 0.10)");
    }
    drawStars(lowQ ? 35 : 70, 1.2, 0.15, 0.45);
    drawStars(lowQ ? 14 : 28, 2, 0.4, 0.7);
    if (currentLevel === "dungeon") {
      ctx.strokeStyle = "#312e81"; // Purple grid lines
    } else {
      ctx.strokeStyle = "#1e293b";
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

    // Obstacles
    obstaclesRef.current.forEach((obs) => {
      ctx.save();
      if (obs.type === "moving") {
        const mg = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        mg.addColorStop(0, "#67e8f9");
        mg.addColorStop(0.5, "#06b6d4");
        mg.addColorStop(1, "#0e7490");
        ctx.fillStyle = mg;
        ctx.shadowColor = "#06b6d4";
        ctx.shadowBlur = 12 * sb;
        ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
        ctx.fillRect(obs.x, obs.y, 3, obs.height);
        ctx.fillStyle = "#a5f3fc";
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
        // Emitter pods at top and bottom edges
        ctx.fillStyle = "#f97316";
        ctx.shadowColor = "#f97316";
        ctx.shadowBlur = 10 * sb;
        ctx.fillRect(obs.x - 3, 0, obs.width + 6, 20);
        ctx.fillRect(obs.x - 3, CANVAS_HEIGHT - 20, obs.width + 6, 20);
        if (obs.laserActive) {
          const pulse = 0.55 + 0.45 * Math.sin((frameCountRef.current || 0) * 0.35);
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.fillStyle = "#ef4444";
          ctx.shadowColor = "#ef4444";
          ctx.shadowBlur = 20 * sb;
          ctx.fillRect(obs.x, 20, obs.width - 4, CANVAS_HEIGHT - 40);
          // White-hot core inside the beam
          ctx.shadowBlur = 0;
          ctx.globalAlpha = pulse * 0.85;
          ctx.fillStyle = "#fef9c3";
          ctx.fillRect(obs.x + 5, 20, obs.width - 14, CANVAS_HEIGHT - 40);
          ctx.restore();
        } else if ((obs.laserTimer || 0) >= 55) {
          // Telegraph: dashed orange warning line before beam turns on
          ctx.save();
          ctx.strokeStyle = "#f97316";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 6]);
          ctx.strokeRect(obs.x + 2, 20, obs.width - 8, CANVAS_HEIGHT - 40);
          ctx.restore();
        }
      } else if (obs.type === "homing_missile") {
        // Rocket shape (also shown while it waits at the right edge
        // before launching, so the player can see it coming)
        ctx.fillStyle = "#f43f5e";
        ctx.shadowColor = "#f43f5e";
        ctx.shadowBlur = 12 * sb;
        ctx.beginPath();
        ctx.moveTo(obs.x + obs.width, obs.y + obs.height / 2);
        ctx.lineTo(obs.x + obs.width * 0.35, obs.y);
        ctx.lineTo(obs.x, obs.y + obs.height / 2);
        ctx.lineTo(obs.x + obs.width * 0.35, obs.y + obs.height);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath();
        ctx.arc(obs.x + obs.width * 0.6, obs.y + obs.height / 2, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (currentLevel === "dungeon") {
        // Dungeon obstacles (e.g., stone pillars or magical barriers)
        const dg = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        dg.addColorStop(0, "#a78bfa");
        dg.addColorStop(0.5, "#6d28d9");
        dg.addColorStop(1, "#4c1d95");
        ctx.fillStyle = dg;
        ctx.shadowColor = "#6d28d9";
        ctx.shadowBlur = 15 * sb;
        ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
        ctx.fillRect(obs.x, obs.y, 3, obs.height);

        // Add some "runes" or details
        ctx.fillStyle = "#a78bfa";
        ctx.font = "16px monospace";
        ctx.fillText(
          "CSIE",
          obs.x + obs.width / 2 - 18,
          obs.y + obs.height / 2,
        );
      } else {
        const og = ctx.createLinearGradient(obs.x, obs.y, obs.x, obs.y + obs.height);
        og.addColorStop(0, "#f87171");
        og.addColorStop(0.5, "#dc2626");
        og.addColorStop(1, "#991b1b");
        ctx.fillStyle = og;
        ctx.shadowColor = "#ef4444";
        ctx.shadowBlur = 10 * sb;
        ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
        ctx.fillRect(obs.x, obs.y, 3, obs.height);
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
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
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
                        <code>P 鍵</code> 可暫停／繼續遊戲。
                      </li>
                      <li>
                        <strong>手機/平板版：</strong>
                        點擊並按住螢幕任何地方讓飛船上升，放開則會下降。
                      </li>
                    </ul>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      遊戲目標與新機制
                    </h3>
                    <p>
                      避開所有紅色的障礙物，盡可能飛得更遠來獲得高分！碰到障礙物遊戲就會結束。連續吃金幣或擊碎障礙物可以累積連擊（Combo），連擊越高分數倍率越高；只有困難(Hard)以上的關卡才會出現
                      Boss，每 2000 分一隻，擊敗 Boss
                      可獲得大量分數與獎勵。雷射門每 3000 分來一道，移動柱要
                      1500 分之後才會出現。
                    </p>
                  </section>

                  <section>
                    <h3 className="text-xl font-bold text-emerald-400 mb-2">
                      道具說明
                    </h3>
                    <ul className="space-y-3">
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
                      遊戲模式
                    </h3>
                    <ul className="list-disc pl-5 space-y-2">
                      <li>
                        <strong>單人模式：</strong>
                        分為簡單(Easy)、普通(Medium)、困難(Hard)、專家(Expert)、瘋狂(Insane)以及地城(Dungeon)模式。難度越高，速度越快、障礙物越密集。
                      </li>
                      <li>
                        <strong>多人模式 (Multiplayer)：</strong>
                        可以建立房間並邀請朋友一起競速！首先到達設定終點線的玩家獲勝。
                      </li>
                      <li>
                        <strong>機庫 (Hangar)：</strong>可以選擇不同外觀的飛船。
                      </li>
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
                        const newState = {
                          ...roomStateRef.current,
                          goal: newGoal,
                        };
                        setRoomState(newState);
                        roomStateRef.current = newState;
                        broadcastState(newState);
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
