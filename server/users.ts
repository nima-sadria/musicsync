import { randomBytes, randomUUID, scryptSync, createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import express from "express";
import sharp from "sharp";

export type Credentials = { username: string; salt?: string; digest: string; legacy?: boolean };
type User = Credentials & { id: string; first: string; last: string; avatar?: string; role: "admin" | "member" };
const digest = (password: string, salt: string) => scryptSync(password, salt, 32).toString("hex");
export function matches(password: string, c: Credentials) {
  const actual = c.legacy ? createHash("sha256").update(password).digest("hex") : digest(password, c.salt!);
  const a = Buffer.from(actual, "hex"), b = Buffer.from(c.digest, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
const validName = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z0-9_.-]{3,64}$/.test(s);
function passwordFields(password: string) {
  const salt = randomBytes(16).toString("hex");
  return { salt, digest: digest(password, salt) };
}
export function users(path: string | undefined, initial: Credentials, changed: (id: string, current: string) => void) {
  let all: User[] = path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) :
    [{ ...initial, id: "owner", first: "", last: "", role: "admin" }];
  const persist = (next: User[]) => {
    if (path) {
      const tmp = path + "." + randomUUID();
      writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      renameSync(tmp, path);
    }
    all = next;
  };
  const publicUser = ({ id, username, first, last, avatar, role }: User) => ({ id, username, first, last, avatar, role });
  const router = express.Router();
  router.use(express.json({ limit: "150kb" }));
  router.get("/api/account", (req, res) => {
    const me = all.find(u => u.id === res.locals.userId)!;
    res.json({ me: publicUser(me), users: me.role === "admin" ? all.map(publicUser) : [] });
  });
  router.post("/api/account/profile", async (req, res) => {
    const me = all.find(u => u.id === res.locals.userId)!;
    const { username, first, last, avatar, current, password } = req.body ?? {};
    if (!validName(username) || all.some(u => u.id !== me.id && u.username.toLowerCase() === username.toLowerCase()) ||
        typeof first !== "string" || first.length > 80 || typeof last !== "string" || last.length > 80 ||
        typeof current !== "string" || current.length > 1024 || !matches(current, me) ||
        typeof password !== "string" || (password && (password.length < 8 || password.length > 1024))) {
      res.status(400).json({ error: "Check your username, current password and new password (minimum 8 characters)." }); return;
    }
    let image = me.avatar;
    if (avatar === "") image = undefined;
    else if (typeof avatar === "string" && avatar !== me.avatar) {
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
        res.status(400).json({ error: "Invalid profile image." }); return;
      }
      try {
        const b = Buffer.from(avatar.split(",")[1], "base64");
        const normalized = await sharp(b, { limitInputPixels: 16000000 }).resize(256, 256, { fit: "cover" }).jpeg({ quality: 80 }).toBuffer();
        image = "data:image/jpeg;base64," + normalized.toString("base64");
      } catch { res.status(400).json({ error: "Invalid profile image." }); return; }
    }
    const updated = { ...me, username, first: first.trim(), last: last.trim(), avatar: image,
      ...(password ? { ...passwordFields(password), legacy: false } : {}) };
    persist(all.map(u => u.id === me.id ? updated : u));
    changed(me.id, res.locals.sessionKey);
    res.json({ me: publicUser(updated) });
  });
  router.post("/api/account/users", (req, res) => {
    if (all.find(u => u.id === res.locals.userId)?.role !== "admin") { res.sendStatus(403); return; }
    const { username, password, first = "", last = "" } = req.body ?? {};
    if (!validName(username) || all.some(u => u.username.toLowerCase() === username.toLowerCase()) ||
        typeof password !== "string" || password.length < 8 || password.length > 1024 ||
        typeof first !== "string" || first.length > 80 || typeof last !== "string" || last.length > 80) {
      res.status(400).json({ error: "Choose a unique username and a password of at least 8 characters." }); return;
    }
    const user: User = { id: randomUUID(), username, first: first.trim(), last: last.trim(), role: "member", ...passwordFields(password) };
    persist([...all, user]);
    res.status(201).json(publicUser(user));
  });
  return { router, find: (username: string) => all.find(u => u.username === username),
    has: (id: string) => all.some(u => u.id === id),
    admin: (id: string) => all.some(u => u.id === id && u.role === "admin") };
}
