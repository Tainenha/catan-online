import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";

const app = express();
const httpServer = createServer(app);

app.use(cors({ origin: "http://localhost:3000" }));
app.use(express.json());

const io = new Server(httpServer, {
  cors: { origin: "http://localhost:3000", methods: ["GET", "POST"] },
});

app.get("/health", (req, res) => {
  res.json({ status: "OK", message: "Catan Online Server is running!" });
});

type Player = { id: string; name: string; color: string };
const PLAYER_COLORS = ["#ef4444","#3b82f6","#f97316","#a855f7","#22c55e","#92400e","#ec4899","#eab308"];
type Resource = "wood" | "brick" | "sheep" | "wheat" | "ore" | "desert";
type Tile = {
  id: number; q: number; r: number;
  resource: Resource; number: number | null; hasRobber: boolean;
};
type Settlement = { vertex: string; playerId: string; type: "settlement" | "city" };
type Road = { edge: string; playerId: string };

type Room = {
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
};

const rooms = new Map<string, Room>();

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = "";
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  } while (rooms.has(code));
  return code;
}

function emitRoom(room: Room) {
  io.to(room.code).emit("room:updated", room);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function generateBoard(): Tile[] {
  const coords: { q: number; r: number }[] = [];
  for (let q = -2; q <= 2; q++)
    for (let r = -2; r <= 2; r++)
      if (Math.abs(q + r) <= 2) coords.push({ q, r });
  const resources = shuffle<Resource>([
    "wood","wood","wood","wood","brick","brick","brick",
    "sheep","sheep","sheep","sheep","wheat","wheat","wheat","wheat",
    "ore","ore","ore","desert",
  ]);
  const numbers = shuffle([2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12]);
  let n = 0;
  return coords.map((c, i) => {
    const resource = resources[i];
    const isDesert = resource === "desert";
    return {
      id: i, q: c.q, r: c.r, resource,
      number: isDesert ? null : numbers[n++],
      hasRobber: isDesert,
    };
  });
}

function boardGeometry(board: Tile[]) {
  const vertices = new Set<string>();
  const edges = new Set<string>();
  const adjacent = new Map<string, Set<string>>();
  const addAdj = (a: string, b: string) => {
    if (!adjacent.has(a)) adjacent.set(a, new Set());
    adjacent.get(a)!.add(b);
  };
  for (const t of board) {
    const cx = Math.sqrt(3) * (t.q + t.r / 2);
    const cy = 1.5 * t.r;
    const corners: string[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 180) * (60 * i - 30);
      const k = `${Math.round((cx + Math.cos(angle)) * 100)},${Math.round((cy + Math.sin(angle)) * 100)}`;
      corners.push(k);
      vertices.add(k);
    }
    for (let i = 0; i < 6; i++) {
      const a = corners[i], b = corners[(i + 1) % 6];
      edges.add([a, b].sort().join("|"));
      addAdj(a, b); addAdj(b, a);
    }
  }
  return { vertices, edges, adjacent };
}

function findRoomOf(playerId: string): Room | undefined {
  for (const room of rooms.values())
    if (room.players.some((p) => p.id === playerId)) return room;
  return undefined;
}

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("ping_server", () => {
    socket.emit("pong_server", { message: "Hello from Catan Server!", playerId: socket.id });
  });

  socket.on("room:create", (name: string) => {
    const code = generateRoomCode();
    const room: Room = {
      code, hostId: socket.id,
      players: [{ id: socket.id, name: name?.trim() || "Player", color: PLAYER_COLORS[0] }],
      status: "waiting", board: [], phase: "waiting",
      setupOrder: [], setupStep: 0, setupStage: "settlement",
      lastSettlement: null, settlements: [], roads: [], turnPlayerId: null,
    };
    rooms.set(code, room);
    socket.join(code);
    console.log("Room created:", code, "by", socket.id);
    emitRoom(room);
  });

  socket.on("room:join", (data: { code: string; name: string }) => {
    const code = data.code?.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return socket.emit("room:error", "Không tìm thấy phòng");
    if (room.status === "playing") return socket.emit("room:error", "Game đã bắt đầu");
    if (room.players.length >= 4) return socket.emit("room:error", "Phòng đã đủ 4 người");
    if (!room.players.some((p) => p.id === socket.id)) {
      const used = new Set(room.players.map((p) => p.color));
      const color = PLAYER_COLORS.find((x) => !used.has(x)) ?? PLAYER_COLORS[0];
      room.players.push({ id: socket.id, name: data.name?.trim() || "Player", color });
    }
    socket.join(code);
    emitRoom(room);
  });

  socket.on("room:setColor", (color: string) => {
    const room = findRoomOf(socket.id);
    if (!room || room.status !== "waiting") return;
    if (!PLAYER_COLORS.includes(color)) return;
    if (room.players.some((p) => p.id !== socket.id && p.color === color))
      return socket.emit("room:error", "Màu này đã có người chọn");
    const me = room.players.find((p) => p.id === socket.id);
    if (me) me.color = color;
    emitRoom(room);
  });

  socket.on("room:start", () => {
    const room = findRoomOf(socket.id);
    if (!room) return;
    if (room.hostId !== socket.id)
      return socket.emit("room:error", "Chỉ chủ phòng mới bắt đầu được");
    if (room.players.length < 2)
      return socket.emit("room:error", "Cần ít nhất 2 người để test");
    room.status = "playing";
    room.board = generateBoard();
    room.phase = "setup";
    const ids = room.players.map((p) => p.id);
    room.setupOrder = [...ids, ...[...ids].reverse()];
    room.setupStep = 0;
    room.setupStage = "settlement";
    room.settlements = [];
    room.roads = [];
    room.turnPlayerId = room.setupOrder[0];
    console.log("Game started in room", room.code);
    emitRoom(room);
  });

  socket.on("game:placeSettlement", (vertex: string) => {
    const room = findRoomOf(socket.id);
    if (!room || room.phase !== "setup") return;
    if (room.turnPlayerId !== socket.id || room.setupStage !== "settlement")
      return socket.emit("room:error", "Chưa tới lượt đặt nhà của bạn");
    const { vertices, adjacent } = boardGeometry(room.board);
    if (!vertices.has(vertex)) return;
    if (room.settlements.some((x) => x.vertex === vertex))
      return socket.emit("room:error", "Đỉnh này đã có nhà");
    const near = adjacent.get(vertex) ?? new Set<string>();
    if (room.settlements.some((x) => near.has(x.vertex)))
      return socket.emit("room:error", "Nhà phải cách nhà khác ít nhất 2 đỉnh");
    room.settlements.push({ vertex, playerId: socket.id, type: "settlement" });
    room.lastSettlement = vertex;
    room.setupStage = "road";
    emitRoom(room);
  });

  socket.on("game:placeRoad", (edge: string) => {
    const room = findRoomOf(socket.id);
    if (!room || room.phase !== "setup") return;
    if (room.turnPlayerId !== socket.id || room.setupStage !== "road")
      return socket.emit("room:error", "Chưa tới lượt đặt đường của bạn");
    const { edges } = boardGeometry(room.board);
    if (!edges.has(edge)) return;
    if (room.roads.some((x) => x.edge === edge))
      return socket.emit("room:error", "Cạnh này đã có đường");
    if (!edge.split("|").includes(room.lastSettlement ?? ""))
      return socket.emit("room:error", "Đường phải nối với nhà vừa đặt");
    room.roads.push({ edge, playerId: socket.id });
    room.setupStep++;
    room.setupStage = "settlement";
    room.lastSettlement = null;
    if (room.setupStep >= room.setupOrder.length) {
      room.phase = "main";
      room.turnPlayerId = room.players[0].id;
      console.log("Setup done in room", room.code);
    } else {
      room.turnPlayerId = room.setupOrder[room.setupStep];
    }
    emitRoom(room);
  });

  socket.on("chat:message", (message: string) => {
    const room = findRoomOf(socket.id);
    const name = room?.players.find((p) => p.id === socket.id)?.name ?? "Khách";
    const payload = { id: socket.id, name, message };
    if (room) io.to(room.code).emit("chat:message", payload);
    else io.emit("chat:message", payload);
  });

  socket.on("disconnect", () => {
    console.log("Player disconnected:", socket.id);
    for (const room of rooms.values()) {
      const before = room.players.length;
      room.players = room.players.filter((p) => p.id !== socket.id);
      if (room.players.length === before) continue;
      if (room.players.length === 0) {
        rooms.delete(room.code);
      } else {
        if (room.hostId === socket.id) room.hostId = room.players[0].id;
        emitRoom(room);
      }
    }
  });
});

const PORT = Number(process.env.PORT) || 3001;
httpServer.listen(PORT, () => {
  console.log(`Catan Server running on port ${PORT}`);
});
