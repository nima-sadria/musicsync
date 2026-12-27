import React, { useEffect, useRef, useState } from "react";
import { Download, Share2, X } from "lucide-react";

type Ready = { name: string; file: File; url: string; serverUrl?: string; storage?: string; share?: boolean };
export function useExportReady() {
  const [ready, setReady] = useState<Ready | null>(null);
  useEffect(() => () => { if (ready) URL.revokeObjectURL(ready.url); }, [ready?.url]);
  function present(name: string, bytes: Uint8Array, share = false, serverUrl?: string, saving = false) {
    const file = new File([new Uint8Array(bytes)], name, { type: "application/octet-stream" });
    const url = URL.createObjectURL(file);
    setReady({ name, file, url, share, serverUrl, storage: saving ? "Saving a copy to Outbox…" : undefined });
    return url;
  }
  function stored(url: string, serverUrl?: string, error?: string) {
    setReady(r => r?.url === url ? { ...r, serverUrl, storage: error || "Copy saved to Outbox." } : r);
  }
  return { present, stored, dialog: ready && <ExportDialog ready={ready} close={() => setReady(null)} /> };
}
function ExportDialog({ ready, close }: { ready: Ready; close: () => void }) {
  const [message, setMessage] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); previous?.focus(); };
  }, []);
  function share() {
    if (!navigator.canShare?.({ files: [ready.file] })) {
      setMessage("File sharing is unavailable here. Use Download to save the file."); return;
    }
    // Call directly from the user's click so iOS retains user activation.
    void navigator.share({ files: [ready.file], title: ready.name }).catch(e => {
      if (e.name !== "AbortError") setMessage("Sharing failed. Use Download or try again.");
    });
  }
  return <div className="export-ready-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
    <section className="export-ready" role="dialog" aria-modal="true" aria-labelledby="export-ready-title">
      <button ref={closeRef} className="export-ready-close" aria-label="Close export" onClick={close}><X /></button>
      <h2 id="export-ready-title">Your export is ready</h2>
      <p className="export-ready-name">{ready.name}</p>
      <p>{(ready.file.size / 1024 / 1024).toFixed(2)} MB</p>
      {ready.storage && <p role="status">{ready.storage}</p>}
      <div className="export-ready-actions">
        <a className="primary" href={ready.serverUrl || ready.url} download={ready.name}><Download /> Download</a>
        <button onClick={share}><Share2 /> Share</button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
  </div>;
}
