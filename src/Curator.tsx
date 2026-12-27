import React, { useState, useEffect } from "react";
import {
  AudioLines,
  Link2,
  RotateCcw,
  Copy,
  ShieldCheck,
  Search,
  BookOpenCheck,
} from "lucide-react";
import { job, save } from "./io";
import type { Obj, Source, Project } from "./core";
import { get, set } from "idb-keyval";
import { CiderPanel } from "./CiderPanel";
import { Review } from "./Review";
export async function api(path: string, body?: any) {
  const binary = body instanceof Uint8Array;
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-Studio": "1",
      ...(body === undefined
        ? {}
        : {
            "Content-Type": binary
              ? "application/octet-stream"
              : "application/json",
          }),
    },
    body: binary ? new Uint8Array(body) : JSON.stringify(body),
  });
  if (r.status === 401)
    throw Error("Session expired. Sign in again in a new tab, then retry.");
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error || "Server unavailable",
    );
  if (r.headers.get("Content-Type")?.includes("application/octet-stream"))
    return new Uint8Array(await r.arrayBuffer());
  return r.json();
}
export async function workspace(progress?: (done: number, total: number) => void) {
  const a = await api("session");
  let done = 0;
  const complete = () => progress?.(++done, a.files.length);
  const sources: Source[] = await Promise.all(a.files.map(async (f: Obj) => {
    const key = "server-source-v1:" + f.uid;
    const cached = await get<Source>(key).catch(() => undefined);
    if (cached && cached.uid === f.uid && cached.bytes && cached.rows) { complete(); return cached; }
    const bytes = await api("file/" + f.uid);
    const source: Source = (await job("open", { ...f, bytes })).sources[0];
    // Caching must never delay opening the workspace.
    void set(key, source).catch(() => {});
    complete();
    return source;
  }));
  return { sources, p: a.p as Project, revision: a.revision };
}
export function Curator({
  server,
  reload,
}: {
  server: boolean;
  reload: () => void;
}) {
  const [s, S] = useState<Obj>(),
    [a, A] = useState<Obj>(),
    [msg, M] = useState(""),
    [tab, T] = useState("Versions"),
    [query, Q] = useState(""),
    [pin, P] = useState(""),
    [prompt, U] = useState("");
  async function refresh() {
    const v = await api("status");
    S(v);
    if (v.revision && v.revision !== a?.revision) A(await api("workspace"));
  }
  useEffect(() => {
    const tick = () =>
      refresh().catch(() =>
        M("Server unavailable. Check your connection and sign in again."),
      );
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [a?.revision]);
  async function perform(f: () => Promise<any>) {
    try {
      M("");
      await f();
      await refresh();
    } catch (e) {
      M(String(e));
    }
  }
  function copy(text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => M("Copied"))
      .catch(() => M(text));
  }
  const history: Obj[] = a?.p.curator || [];
  const list: Obj[] =
    tab === "History" || tab === "Quick Finder"
      ? history
          .filter((e) => tab === "History" || e.action === "quick")
          .slice()
          .reverse()
      : a?.tasks.filter(
          (r: Obj) => r.kind === (tab === "Versions" ? "versions" : "genre"),
        ) || [];
  const undo = (field: string, id: string) =>
    perform(async () => {
      if (confirm("Revert " + field + "?")) {
        const r = await api("undo", { field, id, revision: a!.revision });
        if (r.conflict) M(r.note);
        else reload();
      }
    });
  const ask =
    "@MusicSync " +
    (s?.demo
      ? "Use the sandbox only. Read overview and tracks, record one synthetic defer decision for the first track, then undo that batch. Report both revisions."
      : tab === "Quick Finder"
        ? "Identify this exact recording from my screenshot or text. Research its genre on the web and cite evidence in English. Log quick only, without playlist edits. " +
          prompt
        : "Read overview and the pending versions and genre queues. Follow MusicSync rules. Research each recording online and save evidence-backed decisions in small batches. Keep one session ID. Continue until done or report the resume point. Answer in English.");
  return (
    <section className="curator">
      {server && <><Review/><CiderPanel /></>}
      <div className="banner">
        <div>
          <h2>
            <AudioLines /> MusicSync × ChatGPT &amp; Codex
          </h2>
          <p>
            {server
              ? "Server workspace"
              : "Browser workspace · panel shows server data"}{" "}
            · {s?.demo ? "Sandbox only" : "Personal library"} ·{" "}
            {s?.status || "Checking…"}
          </p>
          <button onClick={reload}>
            {server ? "Refresh library" : "Open server library"}
          </button>
        </div>
        <div className="record" />
      </div>
      {msg && (
        <button className="note" onClick={() => M("")}>
          {msg} ×
        </button>
      )}
      {s?.clients && (
        <div>
          {(["codex", "chatgpt"] as const).map((id) => {
            const use = s.clients.last?.[id];
            return (
              <div className="line" key={id}>
                <b>{id === "codex" ? "Codex" : "ChatGPT web"}</b>
                <span>{s.clients[id] ? "Authorized" : "Not linked"}</span>
                {use ? (
                  <small>
                    Last success · {use.tool} ·{" "}
                    {use.demo ? "Sandbox" : "Personal"} ·{" "}
                    {new Date(use.at).toLocaleString()}
                  </small>
                ) : s.clients[id] ? (
                  <small>No tool use since server start</small>
                ) : null}
                {id === "chatgpt" && (
                  <a
                    href="https://chatgpt.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open ChatGPT ↗
                  </a>
                )}
              </div>
            );
          })}
          <button
            onClick={() =>
              copy(
                "@MusicSync Use read_music to check whether this is a personal library or a sandbox. In personal mode report the playlist count and first editable playlist name. Make no changes.",
              )
            }
          >
            <Copy /> Copy read-only test
          </button>
        </div>
      )}
      <details open={!s?.url || s?.demo || !s?.clients?.chatgpt}>
        <summary>
          <Link2 /> Custom MCP · {s?.status}
        </summary>
        <p>In ChatGPT, add a custom MCP server using the address below and select OAuth. Leave the bearer token field empty in Codex. Enter the owner code only on the MusicSync sign-in page. Never paste it into chat. {s?.fixed ? "Verify the HTTPS address before connecting." : "The temporary address changes when the tunnel restarts."}</p>
        {!s?.url ? (
          <button onClick={() => perform(() => api("connect", {}))}>
            {s?.fixed ? "Start MCP" : "Start test tunnel"}
          </button>
        ) : (
          <>
            <div className="line">
              <code>{s.url}</code>
              <button onClick={() => copy(s.url)}>
                <Copy />
                Copy URL
              </button>
            </div>
            <div className="line">
              <button
                onClick={() =>
                  perform(async () => P((await api("pair", {})).pin))
                }
              >
                Generate owner code · 5 min
              </button>
              {pin && (
                <button
                  onClick={() => {
                    copy(pin);
                    P("");
                  }}
                >
                  <Copy />
                  Copy code and hide
                </button>
              )}
              <button
                onClick={() =>
                  perform(async () => {
                    P("");
                    await api("disconnect", {});
                  })
                }
              >
                Disconnect
              </button>
            </div>
            {s.demo ? (
              <>
                <p>Run the test prompt in chat. Make and undo one sandbox change to unlock the personal library.</p>
                <button onClick={() => copy(ask)}>
                  <Copy />
                  Copy sandbox test
                </button>
              </>
            ) : null}
            <button
              disabled={s.demo && !s.testHistory.some((e: Obj) => e.undone)}
              onClick={() =>
                perform(async () => {
                  if (
                    !s.demo ||
                    confirm(
                      "Allow all linked MCP clients to read MusicSync metadata and organize the personal working copy?",
                    )
                  )
                    await api("switch", { real: s.demo });
                })
              }
            >
              <ShieldCheck />
              {s.demo ? "Enable personal library" : "Return to sandbox"}
            </button>
          </>
        )}
      </details>
      <div className="line">
        <span>
          {a?.base} · revision {a?.revision} · {a?.counts.pending} pending
        </span>
        <button onClick={() => copy(ask)}>
          <Copy />
          {s?.demo ? "Copy test" : "Copy ChatGPT request"}
        </button>
      </div>
      <nav>
        {["Versions", "Genre queue", "Quick Finder", "History", "Sources"].map(
          (n, i) => (
            <button
              key={n}
              className={n === tab ? "active" : ""}
              onClick={() => {
                T(n);
                Q("");
              }}
            >
              {n}{" "}
              {i === 0 ? a?.counts.versions : i === 1 ? a?.counts.genre : ""}
            </button>
          ),
        )}
      </nav>
      {tab === "Quick Finder" && (
        <div>
          <p>Attach a screenshot in ChatGPT or enter the artist and title here and run the prompt in chat. Results include sources and leave your playlists unchanged.</p>
          <div className="line">
            <input
              placeholder="Artist • Song • Release"
              value={prompt}
              onChange={(e) => U(e.target.value)}
            />
            <button disabled={s?.demo} onClick={() => copy(ask)}>
              <Search />
              Copy lookup prompt
            </button>
          </div>
        </div>
      )}
      {tab === "Sources" ? (
        <>
          <h3>Research policy</h3>
          {s?.rules.map((r: string) => (
            <p key={r}>{r}</p>
          ))}
          <h3>Saved workspaces</h3>
          {a?.archives.map((id: string) => (
            <button
              key={id}
              onClick={() =>
                perform(async () =>
                  save(id + ".studio", await api("archive/" + id)),
                )
              }
            >
              Download snapshot · {id.slice(0, 10)}
            </button>
          ))}
          <label>
            Import decision batch · JSON{" "}
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f)
                  perform(async () => {
                    const b = JSON.parse(await f.text());
                    if (
                      confirm(
                        "Apply " +
                          b.items.length +
                          " decisions to the working copy?",
                      )
                    ) {
                      await api("batch", b);
                      reload();
                    }
                  });
              }}
            />
          </label>
        </>
      ) : (
        <>
          <input
            placeholder="Filter by song, artist or status"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          {!list.length && <p>No recorded results yet.</p>}
          {list
            .filter((r) =>
              JSON.stringify(r).toLowerCase().includes(query.toLowerCase()),
            )
            .map((r, i) => (
              <details key={r.id || r.key || i}>
                <summary>
                  <b>{r.title || r.destination}</b> · {r.artist}{" "}
                  <small>
                    {r.undone ? "Reverted" : r.status || r.genre || r.action}
                  </small>
                </summary>
                <p>
                  {r.album} {r.catalog && " · " + r.catalog}
                </p>
                {r.candidates?.map((x: Obj) => (
                  <p key={x.key}>
                    ↳ {x.title} · {x.album} · {x.catalog}
                  </p>
                ))}
                {r.reason && (
                  <>
                    <h3>
                      {r.genre} {r.subgenre}{" "}
                      {r.destination && " → " + r.destination}
                    </h3>
                    <p dir="auto">{r.features}</p>
                    <p dir="auto">{r.reason}</p>
                    {r.evidence?.map(
                      (v: Obj, j: number) =>
                        /^https:\/\//.test(v.url) && (
                          <p key={j}>
                            <a
                              href={v.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {v.date} · {v.url}
                            </a>{" "}
                            {v.note}
                          </p>
                        ),
                    )}
                    {!r.undone && (
                      <div className="line">
                        {["id", "batchId", "session"].map((f, j) => (
                          <button key={f} onClick={() => undo(f, r[f])}>
                            <RotateCcw />
                            Undo {["change", "batch", "session"][j]}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </details>
            ))}
        </>
      )}
    </section>
  );
}
