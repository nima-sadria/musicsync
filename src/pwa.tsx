import React, { useEffect, useRef, useState } from "react";
import { Download, Share, PlusSquare, X, Smartphone } from "lucide-react";
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let pending: InstallEvent | null = null;
const ios = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => ["standalone","fullscreen","minimal-ui"].some(mode =>
  matchMedia("(display-mode: " + mode + ")").matches) ||
  !!(navigator as Navigator & { standalone?: boolean }).standalone;
document.documentElement.classList.toggle("pwa-installed", installed());
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault(); pending = e as InstallEvent;
});
window.addEventListener("appinstalled", () => { pending = null; });
const showInstructions = () => window.dispatchEvent(new Event("musicsync-install-help"));

export function InstallApp() {
  const [standalone, setStandalone] = useState(installed);
  useEffect(() => {
    const update = () => setStandalone(installed());
    const media = matchMedia("(display-mode: standalone)");
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (standalone) return null;
  return <button onClick={async () => {
    if (pending) { const event = pending; pending = null; await event.prompt(); await event.userChoice; }
    else showInstructions();
  }}><Download /> Install app</button>;
}

export function InstallBanner() {
  const [standalone, setStandalone] = useState(installed);
  const [dismissed, dismiss] = useState(() => localStorage.getItem("hide-install-tip") === "yes");
  const [help, setHelp] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const open = () => setHelp(true);
    const media = matchMedia("(display-mode: standalone)");
    const update = () => setStandalone(installed());
    window.addEventListener("musicsync-install-help", open);
    media.addEventListener("change", update);
    return () => { window.removeEventListener("musicsync-install-help", open); media.removeEventListener("change", update); };
  }, []);
  useEffect(() => {
    if (!help) return;
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setHelp(false); };
    window.addEventListener("keydown", escape);
    return () => { window.removeEventListener("keydown", escape); previous?.focus(); };
  }, [help]);
  if (standalone) return null;
  return <>
    {ios() && !dismissed && <div className="install-tip">
      <Smartphone aria-hidden="true" />
      <span>Install MusicSync for a full-screen experience.</span>
      <button onClick={() => setHelp(true)}>How to install</button>
      <button aria-label="Dismiss installation tip" onClick={() => { localStorage.setItem("hide-install-tip", "yes"); dismiss(true); }}><X /></button>
    </div>}
    {help && <div className="install-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setHelp(false); }}>
      <section className="install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title">
        <button ref={close} className="install-close" aria-label="Close" onClick={() => setHelp(false)}><X /></button>
        <h2 id="install-title">Install MusicSync</h2>
        {ios() ? <ol>
          <li><Share /> Tap Share in Safari.</li>
          <li><PlusSquare /> Select Add to Home Screen.</li>
          <li>Enable Open as Web App if shown, then tap Add.</li>
          <li>Launch MusicSync from your Home Screen.</li>
        </ol> : <p>Use your browser’s Install app or Add to Home Screen option.</p>}
      </section>
    </div>}
  </>;
}
