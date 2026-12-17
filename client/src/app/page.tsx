import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";

const app = express();
const httpServer = createServer(app);

app.use(cors({
  origin: "http://localhost:3000"
}));

app.use(express.json());

const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});

app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    message: "Catan Online Server is running!"
  });
});

type Player = {
  id: string;
  name: string;
  color: string | null;
};

type Tile = { q: number; r: number; resource: string; number: number | null };

type Room = {
  code: string;
  hostId: string;
  players: Player[];
  started: boolean;
  tiles: Tile[];
};

const rooms = new Map<string, Room>();

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = "";
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}


function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function generateBoard(): Tile[] {
  const coords: [number, number][] = [];
  for (let q = -2; q <= 2; q++)
    for (let r = Math.max(-2, -q - 2); r <= Math.min(2, -q + 2); r++)
      coords.push([q, r]);
  const resources = shuffle([
    "wood","wood","wood","wood","brick","brick","brick",
    "sheep","sheep","sheep","sheep","wheat","wheat","wheat","wheat",
    "ore","ore","ore","desert",
  ]);
  const numbers = shuffle([2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12]);
  let ni = 0;
  return coords.map(([q, r], i) => ({
    q, r,
    resource: resources[i],
    number: resources[i] === "desert" ? null : numbers[ni++],
  }));
}

function emitRoom(room: Room) {
  io.to(room.code).emit("room:updated", room);
}

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("ping_server", () => {
    console.log("Received ping from:", socket.id);
    socket.emit("pong_server", {
      message: "Hello from Catan Server!",
      playerId: socket.id
    });
  });

  socket.on("room:create", (name: string) => {
    const code = generateRoomCode();
    const room: Room = {
      code,
      hostId: socket.id,
      players: [{ id: socket.id, name: name?.trim() || "Player", color: null }],
      started: false,
      tiles: [],
    };
    rooms.set(code, room);
    socket.join(code);
    console.log("Room created:", code, "by", socket.id);
    emitRoom(room);
  });

  socket.on("room:join", (data: { code: string; name: string }) => {
    const code = data.code?.trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      socket.emit("room:error", "Không tìm thấy phòng");
      return;
    }
    if (room.started) {
      socket.emit("room:error", "Phòng đã vào game");
      return;
    }
    if (room.players.length >= 4) {
      socket.emit("room:error", "Phòng đã đủ 4 người");
      return;
    }
    if (!room.players.some((p) => p.id === socket.id)) {
      room.players.push({
        id: socket.id,
        name: data.name?.trim() || "Player",
        color: null,
      });
    }
    socket.join(code);
    console.log(socket.id, "joined room", code);
    emitRoom(room);
  });

  socket.on("player:setColor", (color: string) => {
    for (const room of rooms.values()) {
      const me = room.players.find((p) => p.id === socket.id);
      if (!me) continue;
      if (room.players.some((p) => p.id !== socket.id && p.color === color)) {
        socket.emit("room:error", "Màu này đã có người chọn");
        return;
      }
      me.color = color;
      emitRoom(room);
      return;
    }
  });

  socket.on("room:start", () => {
    for (const room of rooms.values()) {
      if (!room.players.some((p) => p.id === socket.id)) continue;
      if (room.hostId !== socket.id) return;
      if (room.players.length < 2) { socket.emit("room:error", "Cần ít nhất 2 người"); return; }
      if (room.players.some((p) => !p.color)) { socket.emit("room:error", "Còn người chưa chọn màu"); return; }
      room.started = true;
      room.tiles = generateBoard();
      emitRoom(room);
      return;
    }
  });

  socket.on("disconnect", () => {
    console.log("Player disconnected:", socket.id);
    for (const room of rooms.values()) {
      const i = room.players.findIndex((p) => p.id === socket.id);
      if (i === -1) continue;
      room.players.splice(i, 1);
      if (room.players.length === 0) rooms.delete(room.code);
      else { if (room.hostId === socket.id) room.hostId = room.players[0].id; emitRoom(room); }
    }
  });
});

const PORT = Number(process.env.PORT) || 3001;

httpServer.listen(PORT, () => {
  console.log(`Catan Server running on port ${PORT}`);
});
