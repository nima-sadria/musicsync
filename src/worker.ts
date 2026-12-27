import { load, reopen, experimental, hezelCopy, bundle } from "./core";
self.onmessage = async ({ data: m }) => {
  try {
    const value =
      m.action === "open"
        ? m.name.toLowerCase().endsWith(".studio")
          ? reopen(m.bytes)
          : { sources: [load(m.bytes, m.name, m.uid)] }
        : m.action === "bundle"
          ? bundle(m.p, m.sources)
          : m.action === "hezel-copy"
            ? await hezelCopy(m.p, m.sources, m.onlyId)
            : m.action === "experimental"
              ? await experimental(m.p, m.sources)
              : undefined;
    if (!value) throw Error("Unsupported archive action");
    self.postMessage({ value }, { transfer: value instanceof Uint8Array ? [value.buffer] : [] });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
