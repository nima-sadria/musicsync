import type { Track } from "./core";
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
    x.toString(16),
  ).join("-");
export function job(action: string, data: object): Promise<any> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = ({ data }) => {
      w.terminate();
      data.error ? reject(Error(data.error)) : resolve(data.value);
    };
    w.onerror = (e) => {
      w.terminate();
      reject(Error(e.message));
    };
    w.postMessage({ action, ...data });
  });
}
export const date = (v: number) =>
  v != null
    ? new Date((v + 978307200) * 1000).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
export const duration = (ms: number) =>
  ms
    ? Math.floor(ms / 60000) +
      ":" +
      String(Math.floor(ms / 1000) % 60).padStart(2, "0")
    : "";
export function save(name: string, data: unknown) {
  const content =
    typeof data === "string"
      ? data
      : data instanceof Uint8Array
        ? new Uint8Array(data)
        : JSON.stringify(data, null, 2);
  const url = URL.createObjectURL(
    new Blob([content], { type: "application/octet-stream" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/[\\/:*?"<>|]/g, "_");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function csv(data: unknown[][]) {
  return (
    "\ufeff" +
    data
      .map((r) =>
        r
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^[=+@\-\t\r]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n")
  );
}
export function m3u(t: Track) {
  const url = t.attributes.url ?? t.attributes.location;
  return typeof url === "string" &&
    /^(https?:\/\/|file:\/\/|\/|[A-Z]:\\)/i.test(url) &&
    !/[\r\n]/.test(url)
    ? url
    : "";
}
