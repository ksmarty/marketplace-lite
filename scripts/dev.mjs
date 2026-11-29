import { spawn } from "node:child_process";

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

// The host runs `node scripts/dev.mjs --port <p> --host <h> --base <b>` and
// waits for that port, so vite has to bind exactly there and serve under the
// base path. The API stays on its own fixed port and is proxied by vite.
const port = arg("--port", "5173");
const host = arg("--host", "0.0.0.0");
const base = arg("--base", "/");

const procs = [];

function run(name, cmd, args, color, env = {}) {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    stream.on("data", (buf) => {
      for (const line of buf.toString().split("\n")) {
        if (line.trim()) out.write(tag + line + "\n");
      }
    });
  };
  pipe(p.stdout, process.stdout);
  pipe(p.stderr, process.stderr);
  p.on("exit", (code) => {
    console.log(`${tag}exited with ${code}`);
    shutdown();
  });
  procs.push(p);
  return p;
}

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  for (const p of procs) {
    try {
      p.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
  setTimeout(() => process.exit(0), 400);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// PORT is inherited from the host, so pin the API's own port explicitly.
run("api", process.execPath, ["server/index.mjs"], "36", { PORT: "8787" });
run(
  "web",
  "npx",
  ["vite", "--host", host, "--port", port, "--strictPort", "--base", base],
  "35",
  { VITE_BASE: base, VITE_PORT: port, VITE_HOST: host },
);
