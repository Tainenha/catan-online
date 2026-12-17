"use client";

import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";

interface Player { id: string; name: string; color: string | null; }
interface Tile { q: number; r: number; resource: string; number: number | null; }
interface Room { code: string; hostId: string; players: Player[]; started: boolean; tiles: Tile[]; }

const COLORS = [
  { id: "red", label: "Đỏ", hex: "#ef4444" },
  { id: "blue", label: "Xanh dương", hex: "#3b82f6" },
  { id: "orange", label: "Cam", hex: "#f97316" },
  { id: "white", label: "Trắng", hex: "#f8fafc" },
];

const RES: Record<string, { label: string; fill: string }> = {
  wood: { label: "Gỗ", fill: "#166534" },
  brick: { label: "Gạch", fill: "#b45309" },
  sheep: { label: "Cừu", fill: "#65a30d" },
  wheat: { label: "Lúa", fill: "#eab308" },
  ore: { label: "Đá", fill: "#64748b" },
  desert: { label: "Sa mạc", fill: "#d6c48f" },
};

function hexPoints(cx: number, cy: number, size: number) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${cx + size * Math.cos(a)},${cy + size * Math.sin(a)}`;
  }).join(" ");
}

export default function Home() {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [room, setRoom] = useState<Room | null>(null);
  const [roomError, setRoomError] = useState("");

  useEffect(() => {
    const socket = io("http://localhost:3001");
    socketRef.current = socket;
    socket.on("connect", () => { setConnected(true); setPlayerId(socket.id ?? ""); });
    socket.on("disconnect", () => { setConnected(false); setPlayerId(""); });
    socket.on("room:updated", (data: Room) => { setRoom(data); setRoomError(""); });
    socket.on("room:error", (m: string) => setRoomError(m));
    return () => { socket.disconnect(); socketRef.current = null; };
  }, []);

  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 p-8 bg-slate-950 text-white">
      <h1 className="text-4xl font-bold">Catan Online</h1>
      <p className={connected ? "text-green-400" : "text-red-400"}>
        {connected ? "Connected" : "Disconnected"}
      </p>
      <div className="rounded-xl border border-slate-700 p-6 w-full max-w-xl space-y-4">
        <h2 className="text-xl font-semibold">Phòng chơi</h2>
        {!room ? (
          <>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên của bạn"
              className="w-full rounded-lg bg-slate-900 border border-slate-700 p-3" />
            <button disabled={!connected}
              onClick={() => socketRef.current?.emit("room:create", name.trim() || "Player")}
              className="w-full rounded-lg bg-green-600 p-3 font-semibold disabled:opacity-40">
              Tạo phòng mới
            </button>
            <div className="flex gap-2">
              <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Mã phòng"
                className="flex-1 rounded-lg bg-slate-900 border border-slate-700 p-3 uppercase" />
              <button disabled={!connected}
                onClick={() => joinCode.trim() && socketRef.current?.emit("room:join", { code: joinCode.trim(), name: name.trim() || "Player" })}
                className="rounded-lg bg-amber-600 px-4 font-semibold disabled:opacity-40">
                Vào phòng
              </button>
            </div>
            {roomError && <p className="text-red-400 text-sm">{roomError}</p>}
          </>
        ) : (
          <>
            <p>Mã phòng: <b className="text-2xl tracking-widest">{room.code}</b></p>
            <ul className="space-y-2">
              {room.players.map((p, i) => (
                <li key={p.id} className="flex justify-between">
                  <span className="flex items-center gap-2">
                    <span className="inline-block h-4 w-4 rounded-full border border-slate-500"
                      style={{ background: COLORS.find((c) => c.id === p.color)?.hex ?? "transparent" }} />
                    {i + 1}. {p.name}{p.id === playerId ? " (bạn)" : ""}
                  </span>
                  {p.id === room.hostId && <span className="text-amber-400 text-sm">Chủ phòng</span>}
                </li>
              ))}
            </ul>
            <p className="text-sm text-slate-400">{room.players.length}/4 người · bản bàn cờ v4</p>
            {!room.started ? (
              <>
                <div>
                  <p className="mb-2 font-semibold">Chọn màu</p>
                  <div className="flex gap-2">
                    {COLORS.map((c) => {
                      const takenBy = room.players.find((p) => p.color === c.id);
                      const mine = takenBy?.id === playerId;
                      return (
                        <button key={c.id} disabled={!!takenBy && !mine}
                          onClick={() => socketRef.current?.emit("player:setColor", c.id)}
                          className={"flex-1 rounded-lg p-2 text-sm font-semibold text-black disabled:opacity-30 " + (mine ? "ring-4 ring-white" : "")}
                          style={{ background: c.hex }}>{c.label}</button>
                      );
                    })}
                  </div>
                </div>
                {room.hostId === playerId ? (
                  <button onClick={() => socketRef.current?.emit("room:start")}
                    className="w-full rounded-lg bg-green-600 p-3 font-semibold">Vào game</button>
                ) : (
                  <p className="text-sm text-slate-400">Chờ chủ phòng bấm Vào game...</p>
                )}
                {roomError && <p className="text-red-400 text-sm">{roomError}</p>}
              </>
            ) : (
              <svg viewBox="-230 -230 460 460" className="w-full">
                {room.tiles.map((tile, i) => {
                  const size = 52;
                  const x = size * Math.sqrt(3) * (tile.q + tile.r / 2);
                  const y = size * 1.5 * tile.r;
                  const res = RES[tile.resource] ?? RES.desert;
                  return (
                    <g key={i}>
                      <polygon points={hexPoints(x, y, size - 2)} fill={res.fill} stroke="#0f172a" strokeWidth="2" />
                      <text x={x} y={y - 8} textAnchor="middle" fontSize="15" fontWeight="bold" fill="#fff">{res.label}</text>
                      {tile.number !== null && (
                        <>
                          <circle cx={x} cy={y + 16} r="14" fill="#fef3c7" />
                          <text x={x} y={y + 21} textAnchor="middle" fontSize="15" fontWeight="bold"
                            fill={tile.number === 6 || tile.number === 8 ? "#dc2626" : "#111"}>{tile.number}</text>
                        </>
                      )}
                    </g>
                  );
                })}
                </svg>
              )}
          </>
        )}
      </div>
    </main>
  );
}
