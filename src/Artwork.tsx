import React, { useState, useEffect } from "react";
import { api } from "./Curator";
import { save } from "./io";
import { Download, Sparkles } from "lucide-react";
const path = "cider/artwork";
type Item = { id: string; name: string; status: string; motif: string };
function Thumbnail({ item }: { item: Item }) {
  const [image, set] = useState("");
  useEffect(() => {
    let active = true,
      url = "";
    api(path + "/" + item.id)
      .then((bytes) => {
        if (active) {
          url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
          set(url);
        }
      })
      .catch(() => {
        if (active) set("error");
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id]);
  if (image === "error")
    return <p role="alert">Artwork unavailable. Refresh to retry.</p>;
  return image ? (
    <>
      <img width={200} height={200} alt={item.motif} src={image} />
      <a download={item.name + ".jpg"} href={image}>
        <Download /> Download JPG
      </a>
    </>
  ) : (
    <span>Loading artwork…</span>
  );
}
export function Artwork({
  playlists,
  draft,
}: {
  playlists?: { id: string; name: string }[];
  draft?: string;
}) {
  const [selection, select] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [state, set] = useState<{ enabled: boolean; items: Item[] }>();
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true,
      timer: number;
    async function poll() {
      try {
        const data = await api(path);
        if (!active) return;
        set(data);
        if (
          data.items.some((i: Item) => ["queued", "running"].includes(i.status))
        )
          timer = window.setTimeout(poll, 4000);
      } catch (e) {
        if (active) setError(String(e));
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [revision]);
  async function request(body: object) {
    setBusy(true);
    setError("");
    try {
      await api(path, body);
      refresh((x) => x + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const items = (state?.items || []).filter((i) => !draft || i.name === draft);
  const active = items.some(
    (i) =>
      i.name === playlists?.find((p) => p.id === selection)?.name &&
      ["running", "queued"].includes(i.status),
  );
  if (draft && !items.length) return null;
  return (
    <section className="artwork" aria-label="ImageGen covers">
      {!draft && (
        <>
          <h2>
            <Sparkles /> Cover studio
          </h2>
          <p>
            ImageGen uses the playlist name and a sample of its tracks. New
            drafts get a cover automatically at 15 distinct tracks. Your
            originals stay intact.
          </p>
          <div className="art-actions">
            <select
              aria-label="Choose a personal playlist"
              value={selection}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Choose a personal playlist</option>
              {playlists?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              className="primary"
              disabled={!selection || busy || !state?.enabled || active}
              onClick={() => void request({ playlist: selection })}
            >
              {active ? "Generating…" : "Generate cover"}
            </button>
            {items.some((i) => i.status === "ready") && (
              <button
                onClick={() =>
                  void api(path + "/zip")
                    .then((data) => save("MusicSync-ImageGen.zip", data))
                    .catch((e) => setError(String(e)))
                }
              >
                <Download /> Latest covers · ZIP (up to 100)
              </button>
            )}
          </div>
          {state && !state.enabled && (
            <p>Sign in to the assistant to enable ImageGen.</p>
          )}
        </>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            onClick={() => {
              setError("");
              refresh((x) => x + 1);
            }}
          >
            Refresh
          </button>
        </p>
      )}
      <div className="art-grid" aria-live="polite">
        {items.map((item) => (
          <article key={item.id}>
            <strong>{item.name}</strong>
            {item.status === "ready" ? (
              <Thumbnail item={item} />
            ) : ["failed", "interrupted"].includes(item.status) ? (
              <>
                <span>{item.motif || "Generation interrupted"}</span>
                <button
                  disabled={busy}
                  onClick={() => void request({ retry: item.id })}
                >
                  Retry
                </button>
              </>
            ) : (
              <span>
                {item.status === "queued" ? "Queued" : "Designing cover…"}
              </span>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
