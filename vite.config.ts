import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [
    tailwind(),
    {
      name: "offline",
      generateBundle(_, files) {
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: `const files=${JSON.stringify([
            "/offline.html", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png",
            ...Object.keys(files)
              .filter((x) => x.startsWith("assets/"))
              .map((x) => "/" + x),
          ])},cache='musicsync-'+files.join('|')
self.addEventListener('install',e=>e.waitUntil(caches.open(cache).then(c=>c.addAll(files)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('musicsync-')&&k!==cache).map(k=>caches.delete(k)))).then(()=>clients.claim())))
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('/offline.html')));return}if(files.includes(u.pathname))e.respondWith(caches.open(cache).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)))})`,
        });
      },
    },
  ],
  server: {
    fs: {
      deny: [
        "**/*.hezel",
        "**/*.zip",
        "**/*.studio",
        "**/reports/**",
        "**/data/**",
        "**/upload/**",
        "**/research_notes/**",
        "**/.git/**",
        "**/.env*",
        "**/*.{crt,pem}",
      ],
    },
  },
});
