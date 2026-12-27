import { spawn } from "node:child_process";
import { resolve } from "node:path";
export function runLink(
  port: number,
  ready: (origin: string) => void,
  stop: (reason: string) => void,
) {
  const child = spawn(
    "ssh",
    [
      "-F",
      "none",
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "IdentityAgent=none",
      "-o",
      "PubkeyAuthentication=no",
      "-o",
      "PasswordAuthentication=no",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "UserKnownHostsFile=" + resolve("server/known_hosts"),
      "-o",
      "HostKeyAlgorithms=ssh-ed25519",
      "-o",
      "ExitOnForwardFailure=yes",
      "-o",
      "ServerAliveInterval=20",
      "-o",
      "ServerAliveCountMax=3",
      "-o",
      "ConnectTimeout=12",
      "-R",
      "80:127.0.0.1:" + port,
      "nokey@localhost.run",
      "--",
      "--output",
      "json",
    ],
    { windowsHide: true },
  );
  let buf = "",
    sent = false,
    closed = false;
  function parse(chunk: Buffer) {
    if (closed) return;
    buf = (buf + String(chunk)).slice(-32768);
    const name = buf.match(
      /"subject"\s*:\s*"([a-z0-9-]{6,}\.(?:app\.)?(?:lhr\.life|localhost\.run|lhr\.rocks))"/i,
    )?.[1];
    if (name) {
      buf='';sent = true;
      ready("https://" + name);
    }
  }
  child.stdout.on("data", parse);
  child.stderr.on("data", parse);
  function close(reason: string) {
    if (!closed) {
      closed = true;
      child.kill();
      stop(reason);
    }
  }
  child.on("exit", () => close("Link closed"));
  child.on("error", () => close("Cannot start SSH"));
  setTimeout(() => {
    if (!sent) close("No HTTPS address returned");
  }, 30000).unref();
  return () => close("Disconnected");
}
