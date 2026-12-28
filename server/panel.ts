import express from "express";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { users, matches as userMatches } from "./users.ts";
import { join, dirname } from "node:path";

const cookie = "__Host-musicsync";
const lifetime = 7 * 86400000;
const options = {
  secure: true,
  httpOnly: true,
  sameSite: "strict" as const,
  path: "/",
};
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
function reviewId(value:unknown){
  return typeof value==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)?value:""
}
function panelTab(value:unknown){
  return typeof value==="string" && ["#covers","#curator","#files","#accounts"].includes(value) ? value : "";
}
const rememberTab = "if(location.hash)document.forms[0].elements.tab.value=location.hash";
const tabHash = createHash("sha256").update(rememberTab).digest("base64");
const panelStyles = `*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100dvh;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);background:linear-gradient(145deg,#f8fcff,#bfe3ee);color:#0b1f33;font:16px system-ui}
main{width:min(400px,92vw);padding:32px;border:1px solid #fff;background:#ffffffad;box-shadow:0 22px 56px #12385e24;backdrop-filter:blur(18px);border-radius:20px}
b,summary{color:#245a91}label{display:block;margin-top:16px}summary{cursor:pointer}h1{letter-spacing:-1px}input,button{display:block;width:100%;font:inherit;border-radius:10px;padding:13px;margin-top:10px;color:white}
input{background:white;color:#0b1f33;border:1px solid #839fb5}button{background:#305f98;border:0;font-weight:600;margin-top:20px;cursor:pointer}
p[role=alert]{color:#982717}p{color:#465f74;font-size:14px;line-height:1.6}a{color:#245a91}form{margin-bottom:16px}
:focus-visible{outline:3px solid #3e6fab;outline-offset:3px}button:hover{background:#214e81}
@media(prefers-color-scheme:dark){
body{color-scheme:dark;background:radial-gradient(ellipse at 95% 88%,#1a4566,transparent 65%),linear-gradient(155deg,#102b43,#0b1f33 70%);color:#f2fbff}
main{background:#102c46b8;border-color:#aadeff35;box-shadow:0 12px 26px -14px #04112177}
b,summary,a{color:#a6dafa}p{color:#b4cbdf}input{background:#0b1f33;color:#f2fbff;border-color:#7fb4cc}
p[role=alert]{color:#ffb6a6}:focus-visible{outline-color:#a6dafa}}`;
const form = (
  failed: boolean, username: string, review="", tab="",
) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="MusicSync">
<meta name="theme-color" media="(prefers-color-scheme:dark)" content="#0b1f33">
<meta name="theme-color" content="#eaf6fa">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png">
<title>MusicSync · Sign in</title>
<style>${panelStyles}</style><main><b>♫ MusicSync</b><h1>Library Studio</h1>
<form method="post" action="/login">
<input type="hidden" name="tab" value="${panelTab(tab)}">
<script>${rememberTab}</script>
${review?'<input type="hidden" name="review" value="'+review+'">':''}
<label>Username<input type="text" name="username" value="${escape(username)}" required autocomplete="username" autofocus></label>
<label>Password<input type="password" name="password" required autocomplete="current-password"></label>
${failed ? '<p role="alert">Incorrect username or password.</p>' : ""}
<button>Sign in</button></form><p>Sign in with your MusicSync account. To connect ChatGPT or Codex, open Curator after signing in.</p>
<details><summary>Install on iPhone or iPad</summary><p>Safari → Share → Add to Home Screen. Enable Open as Web App if shown.</p></details></main></html>`;

type Credentials = { username: string; salt?: string; digest: string; legacy?: boolean };
const passwordDigest = (password: string, salt: string) => scryptSync(password, salt, 32).toString("hex");
const matches = (password: string, c: Credentials) => {
  const actual = c.legacy ? createHash("sha256").update(password).digest("hex") : passwordDigest(password, c.salt!);
  return timingSafeEqual(Buffer.from(actual,"hex"), Buffer.from(c.digest,"hex"));
};
function accountForm(username: string, message = "") {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MusicSync account</title><style>${panelStyles}</style>
<main><h1>Account settings</h1>${message ? '<p role="status">'+escape(message)+'</p>' : ""}
<form method="post" action="/account">
<label>Username<input name="username" autocomplete="username" required value="${escape(username)}" minlength="3" maxlength="64"></label>
<label>Current password<input type="password" name="current" autocomplete="current-password" required></label>
<label>New password<input type="password" name="password" autocomplete="new-password" minlength="8" placeholder="Leave blank to keep current password"></label>
<label>Confirm new password<input type="password" name="confirm" autocomplete="new-password"></label>
<button>Save account</button></form><a href="/">Back to MusicSync</a></main></html>`;
}
export function panel(origin: string, hash: string, local: express.Express, credentialsPath?: string) {
  if (!/^[a-f0-9]{64}$/.test(hash))
    throw Error("Invalid panel password digest");
  let credentials: Credentials = { username: "admin", digest: hash, legacy: true };
  if (credentialsPath && existsSync(credentialsPath)) {
    const saved = JSON.parse(readFileSync(credentialsPath, "utf8")) as Credentials;
    if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(saved.username) || !/^[a-f0-9]{64}$/.test(saved.digest) ||
        (!saved.legacy && !/^[a-f0-9]{32}$/.test(saved.salt || ""))) throw Error("Invalid saved credentials");
    credentials = saved;
  }
  const persist = (c: Credentials) => {
    if (credentialsPath) {
      const tmp = credentialsPath + "." + randomBytes(8).toString("hex");
      writeFileSync(tmp, JSON.stringify(c), { mode: 0o600, flag: "wx" });
      renameSync(tmp, credentialsPath);
    }
    credentials = c;
  };
  const attempts = new Map<string, { count: number; until: number }>();
  const sessions = new Map<string, { until: number; userId: string }>();
  const accounts = users(credentialsPath ? join(dirname(credentialsPath), "users.json") : undefined, credentials,
    (id, current) => { for (const [key, s] of sessions) if (s.userId === id && key !== current) sessions.delete(key); });
  const router = express.Router({ caseSensitive: true });
  router.use((req, res, next) => {
    if (
      !/^\/(?:$|index\.html$|assets\/|icons\/|sw\.js$|manifest\.webmanifest$|offline\.html$|api(?:\/|$)|download\/|login$|logout$|account$)/.test(
        req.path,
      )
    )
      return next("router");
    res.set({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
    });
    if (
      req.headers.host !== new URL(origin).host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (req.method !== "GET" &&
        req.method !== "HEAD" &&
        req.headers.origin !== origin)
    )
      return void res.sendStatus(403);
    for (const [key, session] of sessions)
      if (session.until <= Date.now() || !accounts.has(session.userId)) sessions.delete(key);
    next();
  });
  router.post(
    "/login",
    express.urlencoded({ extended: false, limit: "4kb" }),
    (req, res) => {
      const { password, username } = req.body ?? {};
      const review=reviewId(req.body?.review);
      const tab=panelTab(req.body?.tab);
      const user = typeof username === "string" ? accounts.find(username) : undefined;
      const ip = req.ip || "unknown";
      const rate = attempts.get(ip);
      if (rate && rate.until > Date.now() && rate.count >= 10) {
        res.status(429).send("Too many attempts. Try again later."); return;
      }
      if (
        typeof password !== "string" || password.length > 1024 ||
        !user || !userMatches(password, user)
      ) {
        attempts.set(ip, { count: rate && rate.until > Date.now() ? rate.count + 1 : 1, until: Date.now() + 300000 });
        res.status(401).send(form(true, credentials.username,review,tab));
        return;
      }
      attempts.delete(ip);
      const key = randomBytes(32).toString("hex");
      if (sessions.size >= 64) sessions.delete(sessions.keys().next().value!);
      sessions.set(key, { until: Date.now() + lifetime, userId: user!.id });
      res
        .cookie(cookie, key, { ...options, maxAge: lifetime })
        .redirect(303, review?"/?review="+review+"#curator":"/"+tab);
    },
  );
  router.use((req, res, next) => {
    const key = req.headers.cookie?.match(
      /(?:^|;\s*)__Host-musicsync=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    if (!key || !sessions.has(key)) {
      if (
        req.method === "GET" &&
        ["/", "/login", "/index.html"].includes(req.path)
      ) {
        res
          .set(
            "Content-Security-Policy",
            `default-src 'none'; script-src 'sha256-${tabHash}'; manifest-src 'self'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
          )
          .send(form(false, "",reviewId(req.query.review)));
      } else res.status(401).json({ error: "Sign in to MusicSync" });
      return;
    }
    if (req.path === "/logout" && req.method === "POST") {
      sessions.delete(key);
      res.clearCookie(cookie, options).sendStatus(204);
      return;
    }
    if (req.path === "/login") {
      res.redirect(303, "/");
      return;
    }
    res.locals.userId = sessions.get(key)!.userId;
    res.locals.sessionKey = key;
    if (req.path === "/account" && req.method === "GET") {
      res.redirect(303, "/#accounts"); return;
    }
    if (req.path.startsWith("/api/account")) {
      accounts.router(req, res, next); return;
    }
    if (!accounts.admin(res.locals.userId) && /^\/api\/(connect|disconnect|pair|switch|curator|batch|undo|cider)(\/|$)/.test(req.path)) {
      res.sendStatus(403); return;
    }
    res.locals.admin = accounts.admin(res.locals.userId);
    res.locals.panel = true;
    local(req, res, next);
  });
  return router;
}
