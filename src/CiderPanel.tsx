import React, { useEffect, useState } from "react";
import { api } from "./Curator";

export function CiderPanel() {
  const [pending, setPending] = useState(false);
  const [loading, loadingState] = useState(true);
  const [agents, setAgents] = useState<any[]>([]);
  const [pair, setPair] = useState<any>();
  const [preview, setPreview] = useState<any>();
  const [detail, setDetail] = useState<any>();
  const [job, setJob] = useState("");
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState("");
  async function refresh() {
    const [a, p] = await Promise.all([
      api("cider/agents"),
      api("cider/preview"),
    ]);
    setAgents(a);
    setPreview(p);
    loadingState(false);
  }
  useEffect(() => {
    void refresh().catch((e) => {
      loadingState(false);
      setMessage(String(e));
    });
    const timer = setInterval(
      () =>
        void refresh().catch((e) => {
          loadingState(false);
          setMessage(String(e));
        }),
      10000,
    );
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!job) return;
    const timer = setInterval(() => {
      void api("cider/job/" + job)
        .then((j) => {
          setMessage("Cider sync: " + j.status);
          if (!["queued", "running"].includes(j.status)) {
            setJob("");
            void refresh().catch((e) => setMessage(String(e)));
          }
        })
        .catch((e) => {
          setMessage(String(e));
          setJob("");
        });
    }, 3000);
    return () => clearInterval(timer);
  }, [job]);
  async function run(f: () => Promise<void>) {
    try {
      setMessage("");
      await f();
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function openPlaylist(id: string, offset = 0) {
    const q = new URLSearchParams({
      job: preview.job,
      playlist: id,
      offset: String(offset),
    });
    const r = await api("cider/preview?" + q);
    setDetail({ ...r, offset });
  }
  const origin = pair?.origin || location.origin;
  const command =
    "Invoke-WebRequest -UseBasicParsing -Uri '" +
    origin +
    '/cider-agent.ps1\' -OutFile "$env:TEMP\\cider-agent.ps1"; powershell -NoProfile -ExecutionPolicy Bypass -File "$env:TEMP\\cider-agent.ps1" -Setup -Server \'' +
    origin +
    "'";
  const devices = agents.filter((a) => !a.revoked);
  const device =
    devices.length === 1 ? devices[0] : devices.find((a) => a.id === selected);
  const online = !!device?.seen && Date.now() - device.seen < 35000;
  useEffect(() => {
    if (!pair) return;
    const timer = setTimeout(() => setPair(undefined), 600000);
    return () => clearTimeout(timer);
  }, [pair]);
  useEffect(() => {
    setDetail(undefined);
  }, [preview?.job]);
  return (
    <section className="connection">
      <h2>Cider connection</h2>
      <p role="status">
        <span className={online ? "online" : ""}>
          {loading
            ? "Checking connection…"
            : job
              ? "Sync in progress"
              : online
                ? "Connected"
                : devices.length > 1 && !device
                  ? "Select a device"
                  : agents.some((a) => !a.revoked)
                    ? "Waiting for Cider"
                    : "No paired device"}
        </span>{" "}
        · Open Cider for a fresh sync. Saved previews work while it’s closed.
      </p>
      {!loading && !online && !job && devices.length === 0 && (
        <p>
          Open the MusicSync plugin in Cider, select Connect and enter a
          one-time code.
        </p>
      )}
      <button
        onClick={() =>
          void run(async () => setPair(await api("cider/pair", {})))
        }
      >
        Generate pairing code
      </button>{" "}
      {agents.filter((a) => !a.revoked).length > 1 && (
        <select
          aria-label="Cider agent"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">Select agent</option>
          {agents
            .filter((a) => !a.revoked)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
        </select>
      )}
      <button
        disabled={pending || !!job || !online}
        onClick={() =>
          void run(async () => {
            setPending(true);
            try {
              const r = await api("cider/sync", { agent: device.id });
              setJob(r.job);
              setDetail(undefined);
              setMessage("Sync queued");
            } finally {
              setPending(false);
            }
          })
        }
      >
        Sync library
      </button>
      {pair && (
        <div>
          <p>
            Code expires in 10 minutes. Use it once in the Windows plugin or one
            of the API v2 agents below.
          </p>
          <p>
            <code>{pair.code}</code>
          </p>
          <button
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(pair.code);
                setMessage("Pairing code copied.");
              })
            }
          >
            Copy pairing code
          </button>
          <button onClick={() => setPair(undefined)}>Hide code</button>
          <details>
            <summary>Other connection options</summary>
            <textarea
              aria-label="Windows setup command"
              readOnly
              value={command}
              rows={4}
              style={{ width: "100%" }}
            />
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(command)
                  .catch(() => setMessage("Copy the command manually."))
              }
            >
              Copy setup command
            </button>
            <p>
              Linux with systemd user session and Node.js 18+. Run as the user
              running Cider.
            </p>
            <textarea
              aria-label="Linux setup command"
              readOnly
              value={
                "curl --proto '=https' --tlsv1.2 -fsSL '" +
                origin +
                "/install-cider-linux.sh' | bash -s -- '" +
                origin +
                "'"
              }
              rows={3}
              style={{ width: "100%" }}
            />
          </details>
        </div>
      )}
      {agents.map((a) => (
        <p key={a.id}>
          {a.label} ·{" "}
          {a.revoked
            ? "Revoked"
            : a.seen
              ? new Date(a.seen).toLocaleString()
              : "Paired"}{" "}
          {!a.revoked && (
            <button
              onClick={() => {
                if (confirm("Revoke this Cider agent?"))
                  void run(async () => {
                    await api("cider/revoke", { id: a.id });
                    await refresh();
                  });
              }}
            >
              Revoke
            </button>
          )}
        </p>
      ))}
      {message && <p role="status">{message}</p>}
      {preview && (
        <>
          <p>
            Snapshot · {new Date(preview.capturedAt).toLocaleString()} ·{" "}
            {preview.songs} songs · {preview.playlists.length} playlists
          </p>
          <select
            key={preview.job}
            aria-label="Preview playlist"
            defaultValue=""
            onChange={(e) => void run(() => openPlaylist(e.target.value))}
          >
            <option value="" disabled>
              Select playlist
            </option>
            {preview.playlists.map((p: any) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.trackCount}
              </option>
            ))}
          </select>
          {detail?.job === preview.job && (
            <div>
              <h3>{detail.playlist.name}</h3>
              <ol start={detail.offset + 1}>
                {detail.playlist.tracks.map((t: any, i: number) => (
                  <li key={i}>
                    {t.name} · {t.artistName ?? t.artist} ·{" "}
                    {t.albumName ?? t.album}
                  </li>
                ))}
              </ol>
              <button
                disabled={!detail.offset}
                onClick={() =>
                  void run(() =>
                    openPlaylist(
                      detail.playlist.id,
                      Math.max(0, detail.offset - 100),
                    ),
                  )
                }
              >
                Previous
              </button>{" "}
              <button
                disabled={detail.offset + 100 >= detail.total}
                onClick={() =>
                  void run(() =>
                    openPlaylist(detail.playlist.id, detail.offset + 100),
                  )
                }
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
