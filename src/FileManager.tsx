import React, { useEffect, useRef, useState } from "react";
import { Archive, Inbox, Send, Upload, Download, Share2, File, ShieldCheck, FolderOpen, RefreshCw } from "lucide-react";
import { api } from "./Curator";
import { date, save } from "./io";
import { useExportReady } from "./ExportReady";

type VaultFile = { id: string; direction: "inbox" | "outbox"; name: string; format: string; bytes: number;
  sha: string; imported: string; detail: Record<string, any>;
  related?: { id: string; name: string; direction: "inbox" | "outbox"; match: "identical" | "snapshot" }[] };
export async function storeExport(name: string, format: string, bytes: Uint8Array) {
  return api("vault?direction=outbox&format=" + format + "&name=" + encodeURIComponent(name), bytes);
}
export async function shareFile(name: string, bytes: Uint8Array) {
  const file = new globalThis.File([new Uint8Array(bytes)], name, { type: "application/octet-stream" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: name });
  } else save(name, bytes);
}
export function FileManager({ open }: { open: (files: File[]) => void }) {
  const exports = useExportReady();
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [tab, setTab] = useState<"inbox" | "outbox">("inbox");
  const [selected, select] = useState("");
  const [message, msg] = useState("");
  const [storage, setStorage] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function refresh() {
    try { const r = await api("vault"); setFiles(r.files); setStorage(r.storage); }
    catch (e) { msg(String(e)); }
  }
  useEffect(() => { void refresh(); }, []);
  async function upload(items: FileList | null) {
    if (!items?.length) return;
    setBusy(true); msg("");
    try {
      for (const f of Array.from(items)) {
        const format = f.name.split(".").pop()?.toLowerCase() || "";
        if (!["hezel", "studio"].includes(format)) throw Error("Choose a .hezel or .studio file.");
        if (format === "hezel") await api("file?name=" + encodeURIComponent(f.name), new Uint8Array(await f.arrayBuffer()));
        else await api("vault?direction=inbox&format=studio&name=" + encodeURIComponent(f.name), new Uint8Array(await f.arrayBuffer()));
      }
      setTab("inbox"); await refresh(); msg("Files saved to Inbox.");
    } catch (e) { msg(String(e)); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  async function action(f: VaultFile, kind: "share" | "download" | "open") {
    try {
      const bytes = await api("vault/" + f.id) as Uint8Array;
      if (kind === "share") exports.present(f.name, bytes, true, "/download/" + f.id);
      else if (kind === "download") save(f.name, bytes);
      else open([new globalThis.File([new Uint8Array(bytes)], f.name)]);
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) msg(String(e)); }
  }
  const shown = files.filter(f => f.direction === tab);
  const current = shown.find(f => f.id === selected);
  return <section className="ms-manager">
    <div className="ms-heading"><div><h2>File manager</h2><p>Backups and exports stored on your MusicSync server.</p></div>
      <button className="primary" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? "Importing…" : "Import backup"}</button>
      <input hidden ref={input} type="file" accept=".hezel,.studio" multiple onChange={e => void upload(e.target.files)} />
    </div>
    <div className="ms-tabs">
      <button className={tab === "inbox" ? "active" : ""} onClick={() => { setTab("inbox"); select(""); }}><Inbox /> Inbox</button>
      <button className={tab === "outbox" ? "active" : ""} onClick={() => { setTab("outbox"); select(""); }}><Send /> Outbox</button>
      <button title="Refresh files" onClick={() => void refresh()}><RefreshCw /></button>
    </div>
    <p className="ms-storage"><ShieldCheck /> {storage || "Persistent storage"} · Originals retained · No automatic cleanup</p>
    {message && <p role="status">{message}</p>}
    <div className={"ms-file-layout" + (current ? " has-selection" : "")}><div className="ms-file-list">
      {shown.length === 0 && <p className="ms-empty">No {tab === "inbox" ? "imports" : "exports"} yet.</p>}
      {shown.map(f => <button key={f.id} aria-pressed={selected === f.id} className={"ms-file-row " + (selected === f.id ? "active" : "")} onClick={() => select(f.id)}>
        <File /><span><small className="ms-file-badge">{f.direction === "inbox" ? "Imported" : "Exported"} · {f.format.toUpperCase()}</small><strong>{f.name}</strong><small>{new Date(f.imported).toLocaleString()} · {Math.ceil(f.bytes / 1024)} KB</small>
        {!!f.related?.length && <small>Also in {f.direction === "inbox" ? "Outbox" : "Inbox"}</small>}</span>
      </button>)}
    </div>
    <div className="ms-detail">{current ? <>
      <button className="ms-back-files" onClick={() => select("")}>← Back to files</button>
      <Archive /><h3>{current.name}</h3>
      <dl><dt>Format</dt><dd>{current.format}</dd><dt>Stored</dt><dd>{new Date(current.imported).toLocaleString()}</dd>
      {Object.entries(current.detail).filter(([k,v]) => v != null && !["fields","manifest","preview"].includes(k)).map(([k,v]) =>
        <React.Fragment key={k}><dt>{k}</dt><dd>{k === "backupDate" && typeof v === "number" ? date(v) : String(v)}</dd></React.Fragment>)}
      <dt>SHA-256</dt><dd className="ms-hash">{current.sha}</dd></dl>
      {!!current.related?.length && <section className="ms-related">
        <h3>Related files</h3>
        {current.related.map(r => <button key={r.id} onClick={() => { setTab(r.direction); select(r.id); }}>
          {r.direction === "inbox" ? "Inbox" : "Outbox"} · {r.match === "identical" ? "Identical file" : "Same snapshot ID"} · {r.name}
        </button>)}
      </section>}
      {current.detail.fields && <details><summary>Backup fields</summary><p>{current.detail.fields.join(", ")}</p></details>}
      {(current.detail.manifest || current.detail.preview) && <details><summary>Hezel metadata</summary>
        <pre className="ms-metadata">{JSON.stringify({ manifest: current.detail.manifest, preview: current.detail.preview }, null, 2)}</pre>
      </details>}
      <div className="ms-actions">
        <a className="ms-download-link" href={"/download/" + current.id} download={current.name}><Download /> Download</a>
        <button onClick={() => void action(current, "share")}><Share2 /> Share</button>
        {["hezel","studio"].includes(current.format) && <button onClick={() => void action(current, "open")}><FolderOpen /> Open workspace</button>}
      </div><small>Share opens the device share sheet when supported. Choose Hezel if available.</small>
    </> : <p className="ms-empty">Select a file to see its details.</p>}</div></div>
    {exports.dialog}
  </section>;
}
