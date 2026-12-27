import { ReviewResults } from "./ReviewResults";
import { Artwork } from "./Artwork";
import React, { useState, useEffect } from "react";
import { api } from "./Curator";
const path = "cider/reviews";
export function Review() {
  const [id, setId] = useState(
    new URLSearchParams(location.search).get("review") || "",
  );
  const [state, set] = useState<any>(),
    [message, notice] = useState(""),
    [quick, mode] = useState(true);
  const [songPrompt, songAsk] = useState(""),
    [batchPrompt, batchAsk] = useState(""),
    [file, attach] = useState<File>(),
    [sending, send] = useState(false);
  const [requestError, requestNotice] = useState("");
  const prompt = quick ? songPrompt : batchPrompt;
  const ask = quick ? songAsk : batchAsk;
  const first = React.useRef(true);
  function selectReview(isQuick: boolean, reviewId?: string) {
    requestNotice("");
    mode(isQuick);
    const next =
      reviewId || state?.history.find((h: any) => !!h.quick === isQuick)?.id;
    if (next) setId(next);
  }
  useEffect(() => {
    let active = true,
      timer: number;
    async function refresh() {
      try {
        const data = await api(
          path + (id ? "?id=" + encodeURIComponent(id) : ""),
        );
        if (active) {
          set(data);
          if (first.current) {
            if (id && data.review) mode(!!data.review.quick);
            first.current = false;
          }
          notice("");
        }
      } catch (e) {
        if (active) notice(String(e));
      }
      if (active) timer = window.setTimeout(refresh, 5000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id]);
  const j = state?.review;
  async function start(resume = false) {
    send(true);
    requestNotice("");
    try {
      let image;
      if (!resume && quick && file) {
        if (file.size > 4000000) throw Error("Maximum screenshot size is 4 MB");
        const bytes = new Uint8Array(await file.arrayBuffer());
        let data = "";
        for (let i = 0; i < bytes.length; i += 8192)
          data += String.fromCharCode(...bytes.subarray(i, i + 8192));
        image = btoa(data);
      }
      const result = await api(
        path + (resume ? "/resume" : ""),
        resume
          ? { id: j.id }
          : {
              quick,
              image,
              prompt:
                prompt.trim() ||
                (quick
                  ? "Identify the recording in the screenshot"
                  : "Recheck each recording for ballad fit and genre using three independent web sources"),
            },
      );
      setId(result.id);
      if (!resume && quick) {
        songAsk("");
        attach(undefined);
      }
      set(await api(path + "?id=" + result.id));
      notice("");
    } catch (e) {
      requestNotice(String(e));
    } finally {
      send(false);
    }
  }
  return (
    <section
      className="line research"
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0,1fr)",
        gap: 12,
        padding: 16,
        overflowWrap: "anywhere",
      }}
    >
      <h2>Find a playlist</h2>
      <details>
        <summary>Ballad preference · 3 independent sources</summary>
        <p>
          Each recording is researched online. Apple Music is used for
          identification only. Genre and ballad fit are assessed separately.
        </p>
        <p>
          Your ballads lean romantic and bittersweet, with an expressive solo.
          Tempo, key and chords provide context. Missing evidence stays
          unverified.
        </p>
      </details>
      <div>
        <button
          type="button"
          disabled={!state}
          aria-pressed={!quick}
          onClick={() => selectReview(false)}
        >
          Genre queue
        </button>{" "}
        <button aria-pressed={quick} onClick={() => selectReview(true)}>
          One song
        </button>
      </div>
      <textarea
        aria-label="Music request"
        dir="auto"
        rows={2}
        maxLength={1200}
        placeholder={
          quick
            ? "Artist and song title, or a link"
            : "Check ballad fit and genre against three independent sources"
        }
        value={prompt}
        onChange={(e) => ask(e.target.value)}
      />
      {quick && state?.enabled && (
        <input
          aria-label="Screenshot"
          type="file"
          accept="image/png,image/jpeg"
          onChange={(e) => {
            attach(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      )}
      {quick && file && (
        <button onClick={() => attach(undefined)}>
          Remove screenshot · {file.name}
        </button>
      )}
      <button
        className="primary"
        disabled={
          !state ||
          sending ||
          !!state.busy ||
          (quick && !prompt.trim() && (!file || !state.enabled))
        }
        onClick={() => void start()}
      >
        {state?.busy
          ? "Researching…"
          : state?.enabled
            ? quick
              ? "Find my playlist"
              : j && !j.quick && j.results.some((item: any) => !item.ballad)
                ? "Recheck queue"
                : "Review queue"
            : "Prepare for ChatGPT"}
      </button>
      {state && !state.enabled && (
        <small>
          Embedded research offline. Open this draft with read_review in a
          connected MusicSync chat. For screenshots, attach the image in chat.
        </small>
      )}
      <div role="status">
        {requestError ||
          message ||
          state?.error ||
          (!state ? "Connecting to your assistant…" : "")}
      </div>
      {state?.history.length > 0 && (
        <select
          aria-label="Review history"
          value={id || j?.id}
          onChange={(e) => {
            setId(e.target.value);
            mode(
              !!state.history.find((h: any) => h.id === e.target.value)?.quick,
            );
          }}
        >
          {state.history.map((h: any) => (
            <option key={h.id} value={h.id}>
              {h.quick ? "Song" : "Queue"} · {h.prompt.slice(0, 60)} ·{" "}
              {h.id.slice(0, 6)}
            </option>
          ))}
        </select>
      )}
      {j && j.quick === quick && (
        <>
          <h3>
            {j.results.length} / {j.tasks.length} ·{" "}
            {j.comparedSnapshot
              ? "Compared with latest Cider sync"
              : j.quick
                ? "Song lookup"
                : "Hezel queue only"}
          </h3>
          <small>Preview only · Apple Music unchanged</small>
          {j.results.some((item: any) => !item.ballad) && (
            <p role="note">
              This report includes earlier decisions. Run a new review to check
              ballad fit and three independent sources. The original report
              stays in history.
            </p>
          )}
          <p>
            {j.changes.filter((c: any) => c.destination).length} playlist
            matches or suggestions ·{" "}
            {j.changes.filter((c: any) => c.sources.length).length} with sources
          </p>
          {!state.enabled && (
            <textarea
              aria-label="ChatGPT review prompt"
              readOnly
              rows={3}
              value={
                "@MusicSync read_review id=" +
                j.id +
                " — research each returned track online, save_review with sources, continue until complete. Answer in English."
              }
            />
          )}
          {state.enabled &&
            !state.busy &&
            j.tasks.length > j.results.length && (
              <button onClick={() => void start(true)}>Resume</button>
            )}
          {!j.quick && (
            <details>
              <summary>Previous decisions · {j.tasks.length}</summary>
              {j.tasks.map((t: any) => (
                <details key={t.key}>
                  <summary>
                    {t.artist} · {t.title} · {t.status}
                  </summary>
                  <strong>
                    {t.previous?.genre} {t.previous?.destination}
                  </strong>
                  <p dir="auto">{t.previous?.reason}</p>
                  {t.previous?.sources?.map((url: string, i: number) => (
                    <a
                      key={i}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {new URL(url).hostname}{" "}
                    </a>
                  ))}
                </details>
              ))}
            </details>
          )}
          {j.proposals?.map((p: any) => (
            <details key={p.name} open>
              <summary>
                {p.name} · {p.tracks.length} / 15 ·{" "}
                {p.ready ? "New playlist draft" : "Collecting tracks"}
              </summary>
              {p.ready && <Artwork draft={p.name} />}
              {p.cover?.startsWith("data:image/") && (
                <img
                  width="160"
                  referrerPolicy="no-referrer"
                  alt={p.coverAlbum || p.name}
                  src={p.cover}
                />
              )}
              {p.tracks.map((t: any) => (
                <p key={t.key}>
                  {t.artist} — {t.title}
                </p>
              ))}
            </details>
          ))}
          {!j.quick && (
            <details>
              <summary>Research notes · {j.messages.length}</summary>
              {j.messages.map((m: string, i: number) => (
                <p key={i} dir="auto">
                  {m}
                </p>
              ))}
            </details>
          )}
          {j.quick &&
            j.messages.map((m: string, i: number) => (
              <p dir="auto" key={i}>
                {m}
              </p>
            ))}
          {j.counts.map((c: any, i: number) => (
            <strong key={i}>
              {c.name} · {c.before} → {c.after}
            </strong>
          ))}
          <ReviewResults key={j.id} tracks={j.changes} mode={j.quick ? "single" : "batch"} />
          <p className="muted">
            Preview only. Changes to personal playlists stay locked until undo
            has been verified.
          </p>
        </>
      )}
    </section>
  );
}
