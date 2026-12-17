"use client";

import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";

interface ServerResponse {
  message: string;
  playerId: string;
}

interface ChatMessage {
  id: string;
  name?: string;
  message: string;
}

interface Player {
  id: string;
  name: string;
}

interface Tile {
  id: number;
  q: number;
  r: number;
  resource: "wood" | "brick" | "sheep" | "wheat" | "ore" | "desert";
  number: number | null;
  hasRobber: boolean;
}

interface Settlement { vertex: string; playerId: string; type: "settlement" | "city"; }
interface Road { edge: string; playerId: string; }

interface Room {
  code: string;
  hostId: string;
  players: Player[];
  status: "waiting" | "playing";
  board: Tile[];
  phase: "waiting" | "setup" | "main";
  setupOrder: string[];
  setupStep: number;
  setupStage: "settlement" | "road";
  lastSettlement: string | null;
  settlements: Settlement[];
  roads: Road[];
  turnPlayerId: string | null;
}


const TILE_STYLE: Record<Tile["resource"], { fill: string; label: string }> = {
  wood: { fill: "#2e7d32", label: "🌲" },
  brick: { fill: "#e64a19", label: "🧱" },
  sheep: { fill: "#9ccc3c", label: "🐑" },
  wheat: { fill: "#f2c230", label: "🌾" },
  ore: { fill: "#90a4ae", label: "⛰️" },
  desert: { fill: "#e8dcc0", label: "🌵" },
};

function hexPoints(cx: number, cy: number, size: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${cx + size * Math.cos(angle)},${cy + size * Math.sin(angle)}`);
  }
  return pts.join(" ");
}


const PLAYER_COLORS = ["#ef4444", "#3b82f6", "#f97316", "#a855f7"];

function vKey(x: number, y: number) {
  return `${Math.round(x * 100)},${Math.round(y * 100)}`;
}
function vPos(key: string, size: number) {
  const [x, y] = key.split(",").map(Number);
  return { x: (x / 100) * size, y: (y / 100) * size };
}

function Board({ room, playerId, onVertex, onEdge }: { room: Room; playerId: string; onVertex: (v: string) => void; onEdge: (e: string) => void }) {
  const tiles = room.board;
  const size = 52;
  const w = Math.sqrt(3) * size;
  const vertexSet = new Set<string>();
  const edgeSet = new Set<string>();
  for (const t of tiles) {
    const cx = Math.sqrt(3) * (t.q + t.r / 2);
    const cy = 1.5 * t.r;
    const corners: string[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      const k = vKey(cx + Math.cos(angle), cy + Math.sin(angle));
      corners.push(k);
      vertexSet.add(k);
    }
    for (let i = 0; i < 6; i++) {
      edgeSet.add([corners[i], corners[(i + 1) % 6]].sort().join("|"));
    }
  }
  const myTurn = room.turnPlayerId === playerId && room.phase === "setup";
  const colorOf = (pid: string) =>
    PLAYER_COLORS[Math.max(0, room.players.findIndex((p) => p.id === pid)) % 4];
  return (
    <svg viewBox="-260 -260 520 520" className="h-full max-h-[calc(100vh-110px)]">
      {tiles.map((t) => {
        const x = w * (t.q + t.r / 2);
        const y = 1.5 * size * t.r;
        const style = TILE_STYLE[t.resource];
        const hot = t.number === 6 || t.number === 8;
        return (
          <g key={t.id}>
            <polygon
              points={hexPoints(x, y, size - 2)}
              fill={style.fill}
              stroke="#e8d9a8"
              strokeWidth="5"
            />
            <text x={x} y={y - 14} textAnchor="middle" fontSize="22">
              {style.label}
            </text>
            {t.number !== null && (
              <>
                <rect x={x - 15} y={y + 2} width="30" height="26" rx="6" fill="#fffdf5" />
                <text x={x} y={y + 20} textAnchor="middle" fontSize="15" fontWeight="bold" fill={hot ? "#dc2626" : "#111827"}>
                  {t.number}
                </text>
              </>
            )}
            {t.hasRobber && (
              <text x={x} y={y + 22} textAnchor="middle" fontSize="22">♟</text>
            )}
          </g>
        );
      })}
      {[...edgeSet].map((e) => {
        const [a, b] = e.split("|");
        const pa = vPos(a, size);
        const pb = vPos(b, size);
        const road = (room.roads ?? []).find((r) => r.edge === e);
        const clickable = myTurn && room.setupStage === "road" && !road &&
          e.split("|").includes(room.lastSettlement ?? "");
        return (
          <g key={e}>
            {road && (
              <line x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y}
                stroke={colorOf(road.playerId)} strokeWidth="9" strokeLinecap="round" />
            )}
            {clickable && (
              <line x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y}
                stroke="#ffffff" strokeOpacity="0.35" strokeWidth="12" strokeLinecap="round"
                style={{ cursor: "pointer" }} onClick={() => onEdge(e)} />
            )}
          </g>
        );
      })}
      {[...vertexSet].map((v) => {
        const p = vPos(v, size);
        const s = (room.settlements ?? []).find((x) => x.vertex === v);
        if (s) {
          return (
            <g key={v}>
              <rect x={p.x - 11} y={p.y - 11} width="22" height="22" rx="4"
                fill={colorOf(s.playerId)} stroke="#fff" strokeWidth="5" />
              <text x={p.x} y={p.y + 5} textAnchor="middle" fontSize="22">⌂</text>
            </g>
          );
        }
        if (myTurn && room.setupStage === "settlement") {
          return (
            <circle key={v} cx={p.x} cy={p.y} r="9" fill="#f7e08a" fillOpacity="0.75"
              stroke="#c9a227" strokeWidth="2" style={{ cursor: "pointer" }} onClick={() => onVertex(v)} />
          );
        }
        return null;
      })}
    </svg>
  );
}

export default function Home() {
  const socketRef = useRef<Socket | null>(null);

  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [response, setResponse] = useState("");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [room, setRoom] = useState<Room | null>(null);
  const [roomError, setRoomError] = useState("");

  useEffect(() => {
    const socket = io("http://localhost:3001");
    socketRef.current = socket;

    socket.on("connect", () => {
      console.log("Connected to server:", socket.id);
      setConnected(true);
      setPlayerId(socket.id ?? "");
    });

    socket.on("disconnect", () => {
      setConnected(false);
      setPlayerId("");
    });

    socket.on("pong_server", (data: ServerResponse) => {
      setResponse(data.message);
      setPlayerId(data.playerId);
    });

    socket.on("chat:message", (data: ChatMessage) => {
      setMessages((prev) => [...prev, data]);
    });

    socket.on("room:updated", (data: Room) => {
      setRoom(data);
      setRoomError("");
    });

    socket.on("room:error", (message: string) => {
      setRoomError(message);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  const sendPing = () => {
    socketRef.current?.emit("ping_server");
  };

  const sendMessage = () => {
    if (!input.trim()) return;
    socketRef.current?.emit("chat:message", input.trim());
    setInput("");
  };

  const createRoom = () => {
    socketRef.current?.emit("room:create", name.trim() || "Player");
  };

  const startGame = () => {
    socketRef.current?.emit("room:start");
  };

  const joinRoom = () => {
    if (!joinCode.trim()) return;
    socketRef.current?.emit("room:join", {
      code: joinCode.trim(),
      name: name.trim() || "Player",
    });
  };


  if (room?.status === "playing") {
    const turnName = room.players.find((p) => p.id === room.turnPlayerId)?.name ?? "";
    const myTurn = room.turnPlayerId === playerId;
    const statusText =
      room.phase === "setup"
        ? myTurn
          ? room.setupStage === "settlement"
            ? "Nơi định cư"
            : "Đặt đường"
          : `Chờ ${turnName} đặt...`
        : myTurn
          ? "Lượt của bạn"
          : `Lượt của ${turnName}`;
    return (
      <main className="h-screen w-screen flex bg-[#1b7fc1] text-slate-800 overflow-hidden">
        <section className="flex-1 flex flex-col">
          <div className="flex-1 flex items-center justify-center p-2">
            <Board
              room={room}
              playerId={playerId}
              onVertex={(v) => socketRef.current?.emit("game:placeSettlement", v)}
              onEdge={(e) => socketRef.current?.emit("game:placeRoad", e)}
            />
          </div>
          <div className="flex items-end gap-2 p-2">
            <div className="flex-1 bg-[#f5efe0] rounded-lg px-4 py-3 text-center font-semibold shadow">
              {statusText}
              {roomError && <span className="block text-red-600 text-sm">{roomError}</span>}
            </div>
            {["🔁", "🎲", "🛤️", "🏠", "🏰", "⏳"].map((icon) => (
              <button key={icon} className="w-14 h-14 rounded-lg bg-[#bfe3f2] text-2xl shadow border-2 border-white/60">
                {icon}
              </button>
            ))}
          </div>
        </section>

        <aside className="w-[340px] shrink-0 flex flex-col gap-2 p-2">
          <div className="bg-[#f5efe0] rounded-lg p-3 h-44 overflow-y-auto text-sm shadow">
            <p>Phòng <b>{room.code}</b> · {room.players.length}/4 người</p>
            {(room.settlements ?? []).map((s, i) => (
              <p key={"s" + i}>
                <b style={{ color: PLAYER_COLORS[room.players.findIndex((p) => p.id === s.playerId) % 4] }}>
                  {room.players.find((p) => p.id === s.playerId)?.name}
                </b>{" "}
                đã đặt Nhà 🏠
              </p>
            ))}
            {(room.roads ?? []).map((r, i) => (
              <p key={"r" + i}>
                <b style={{ color: PLAYER_COLORS[room.players.findIndex((p) => p.id === r.playerId) % 4] }}>
                  {room.players.find((p) => p.id === r.playerId)?.name}
                </b>{" "}
                đã đặt Đường 🛤️
              </p>
            ))}
          </div>

          <div className="bg-[#f5efe0] rounded-lg p-3 shadow">
            <div className="h-24 overflow-y-auto text-sm space-y-1">
              {messages.map((m, i) => (
                <p key={i}>
                  <b style={{ color: PLAYER_COLORS[Math.max(0, room.players.findIndex((p) => p.id === m.id)) % 4] }}>
                    {m.name ?? room.players.find((p) => p.id === m.id)?.name ?? "Khách"}:
                  </b>{" "}
                  {m.message}
                </p>
              ))}
            </div>
            <div className="flex gap-2 mt-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                placeholder="Gửi tin nhắn"
                className="flex-1 rounded bg-white border p-2 text-sm"
              />
              <button onClick={sendMessage} className="px-3 rounded bg-slate-700 text-white">➤</button>
            </div>
          </div>

          <div className="bg-[#f5efe0] rounded-lg p-3 shadow flex items-center gap-2 text-xl">
            <span>🏦</span>
            <span>🌲19</span><span>🧱19</span><span>🐑19</span>
            <span>🌾19</span><span>⛰️19</span><span>🃏25</span>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto">
            {room.players.map((p, i) => (
              <div
                key={p.id}
                className={`rounded-lg p-3 shadow flex items-center gap-3 ${
                  room.turnPlayerId === p.id ? "bg-white ring-2 ring-amber-400" : "bg-[#e8e2d2]"
                }`}
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold"
                  style={{ background: PLAYER_COLORS[i % 4] }}
                >
                  {p.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1">
                  <p className="font-bold">
                    {p.name} {p.id === playerId ? "(bạn)" : ""}
                    {p.id === room.hostId ? " 👑" : ""}
                  </p>
                  <p className="text-xs text-slate-500">
                    🏠 {(room.settlements ?? []).filter((s) => s.playerId === p.id).length}
                    {" · "}🛤️ {(room.roads ?? []).filter((r) => r.playerId === p.id).length}
                    {" · "}⭐ {(room.settlements ?? []).filter((s) => s.playerId === p.id).length}
                  </p>
                </div>
                <span className="text-sm">🃏 0</span>
              </div>
            ))}
          </div>
        </aside>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 p-8 bg-slate-950 text-white">
      <h1 className="text-4xl font-bold">Catan Online</h1>

      <div className="rounded-xl border border-slate-700 p-6 w-full max-w-md space-y-4">
        <h2 className="text-xl font-semibold">Server Connection</h2>
        <p>
          Status:{" "}
          <span className={connected ? "text-green-400" : "text-red-400"}>
            {connected ? "Connected" : "Disconnected"}
          </span>
        </p>
        <p className="text-sm text-slate-400 break-all">
          Player ID: {playerId || "Not connected"}
        </p>
        <button
          onClick={sendPing}
          disabled={!connected}
          className="w-full rounded-lg bg-blue-600 p-3 font-semibold disabled:opacity-40"
        >
          Test Server Connection
        </button>
        {response && (
          <div className="rounded-lg bg-green-900/40 p-4">
            <p className="text-green-400 font-semibold">Server Response</p>
            <p>{response}</p>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-700 p-6 w-full max-w-md space-y-4">
        <h2 className="text-xl font-semibold">Phòng chơi</h2>

        {!room ? (
          <>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên của bạn"
              className="w-full rounded-lg bg-slate-900 border border-slate-700 p-3 text-white"
            />
            <button
              onClick={createRoom}
              disabled={!connected}
              className="w-full rounded-lg bg-green-600 p-3 font-semibold disabled:opacity-40"
            >
              Tạo phòng mới
            </button>
            <div className="flex gap-2">
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Mã phòng"
                className="flex-1 rounded-lg bg-slate-900 border border-slate-700 p-3 text-white uppercase"
              />
              <button
                onClick={joinRoom}
                disabled={!connected}
                className="rounded-lg bg-amber-600 px-4 font-semibold disabled:opacity-40"
              >
                Vào phòng
              </button>
            </div>
            {roomError && <p className="text-red-400 text-sm">{roomError}</p>}
          </>
        ) : (
          <>
            <p>
              Mã phòng:{" "}
              <b className="text-2xl tracking-widest">{room.code}</b>
            </p>
            <p className="text-sm text-slate-400">
              Gửi mã này cho bạn bè để vào chung
            </p>
            <ul className="space-y-2">
              {room.players.map((p, i) => (
                <li key={p.id} className="flex justify-between">
                  <span>
                    {i + 1}. {p.name}
                    {p.id === playerId ? " (bạn)" : ""}
                  </span>
                  {p.id === room.hostId && (
                    <span className="text-amber-400 text-sm">Chủ phòng</span>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-sm text-slate-400">
              {room.players.length}/4 người
            </p>
            {roomError && <p className="text-red-400 text-sm">{roomError}</p>}
            {room.status === "playing" ? (
              <div className="rounded-lg bg-green-900/40 p-4 text-center">
                <p className="text-green-400 font-bold text-lg">Game đã bắt đầu!</p>
                <p className="text-sm text-slate-300">{room.phase === "setup"
                    ? room.turnPlayerId === playerId
                      ? room.setupStage === "settlement"
                        ? "Tới bạn: bấm vào 1 đỉnh sáng để đặt nhà"
                        : "Tới bạn: bấm vào cạnh sáng để đặt đường"
                      : `Đang chờ ${room.players.find((p) => p.id === room.turnPlayerId)?.name ?? ""} đặt...`
                    : "Đặt nhà xong! Vào ván chính"}</p>
              </div>
            ) : room.hostId === playerId ? (
              <button onClick={startGame} disabled={room.players.length < 2} className="w-full rounded-lg bg-green-600 p-3 font-semibold disabled:opacity-40">
                Bắt đầu game
              </button>
            ) : (
              <p className="text-center text-slate-400 text-sm">Đang chờ chủ phòng bắt đầu...</p>
            )}
          </>
        )}
      </div>

      {room?.status === "playing" && (room.board ?? []).length > 0 && (
        <div className="rounded-xl border border-slate-700 p-4 w-full max-w-2xl flex flex-col items-center bg-sky-950">
          <p className="text-xs text-slate-400">Debug: phase={String(room.phase)} | lượt={room.players.find((p) => p.id === room.turnPlayerId)?.name ?? "không có"} | bạn là={room.players.find((p) => p.id === playerId)?.name ?? "không khớp ID"}</p>
          <Board room={room} playerId={playerId} onVertex={(v) => socketRef.current?.emit("game:placeSettlement", v)} onEdge={(e) => socketRef.current?.emit("game:placeRoad", e)} />
        </div>
      )}

      <div className="rounded-xl border border-slate-700 p-6 w-full max-w-md space-y-4">
        <h2 className="text-xl font-semibold">Chat Test</h2>
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            placeholder="Nhập tin nhắn..."
            className="flex-1 rounded-lg bg-slate-900 border border-slate-700 p-3 text-white"
          />
          <button
            onClick={sendMessage}
            disabled={!connected}
            className="rounded-lg bg-green-600 px-4 font-semibold disabled:opacity-40"
          >
            Gửi
          </button>
        </div>
        <ul className="space-y-1 text-sm">
          {messages.map((m, i) => (
            <li key={i}>
              <b className="text-slate-300">{m.name ?? "Khách"}:</b> {m.message}
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
