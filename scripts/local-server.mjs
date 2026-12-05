import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import worker from "../dist/server/index.js";

const root = resolve(process.cwd());
const directory = process.env.POCKET_LEDGER_DATA_DIR ? resolve(process.env.POCKET_LEDGER_DATA_DIR) : resolve(root, "data");
mkdirSync(directory, { recursive: true });
const database = new DatabaseSync(resolve(directory, "pocket-ledger.sqlite"));
database.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
const sql = readFileSync(resolve(root, "drizzle/0000_initial.sql"), "utf8");
for (const statement of sql.split("--> statement-breakpoint").map(x => x.trim()).filter(Boolean)) {
  database.exec(statement.replace(/^CREATE TABLE /, "CREATE TABLE IF NOT EXISTS ").replace(/^CREATE UNIQUE INDEX /, "CREATE UNIQUE INDEX IF NOT EXISTS "));
}
database.exec("CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)");
const migrations = JSON.parse(readFileSync(resolve(root, "drizzle/meta/_journal.json"), "utf8")).entries;
for (const { tag } of migrations.slice(1)) {
  database.exec("BEGIN IMMEDIATE");
  try {
    if (!database.prepare("SELECT 1 FROM local_migrations WHERE name=?").get(tag)) {
      const migration = readFileSync(resolve(root, "drizzle", tag + ".sql"), "utf8");
      database.exec(migration);
      database.prepare("INSERT INTO local_migrations VALUES (?)").run(tag);
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

const runBound = Symbol("runBound");
const DB = {
  async batch(statements) {
    database.exec("BEGIN IMMEDIATE");
    try {
      const results=statements.map(statement=>statement[runBound]());
      database.exec("COMMIT");
      return results;
    } catch(error) {
      database.exec("ROLLBACK");
      throw error;
    }
  },
  prepare(query) {
    const statement = database.prepare(query);
    return {
      bind(...values) {
        const run=()=>({meta:{changes:Number(statement.run(...values).changes)}});
        return {
          async all() { return { results: statement.all(...values) }; },
          async first() { return statement.get(...values) ?? null; },
          async run() { return run(); },
          [runBound]:run,
        };
      },
    };
  },
};

const port = Number(process.env.POCKET_LEDGER_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid local port");

const screenshotLimit = 10_000_000;
const venvPython = resolve(root, process.platform === "win32" ? ".ocr-venv/Scripts/python.exe" : ".ocr-venv/bin/python");
const paddlePython = process.env.POCKET_LEDGER_OCR_PYTHON || (existsSync(venvPython) ? venvPython : null);
let readingScreenshot = false;

function runOcr(command, args, image, timeout) {
  return new Promise((resolveResult, reject) => {
    const child = execFile(command, args, { windowsHide: true, timeout, maxBuffer: 4_000_000 }, (error, stdout) => {
      if (error) return reject(error);
      try {
        const words = JSON.parse(stdout);
        if (!Array.isArray(words)) throw new Error("Unexpected OCR response");
        resolveResult(words);
      } catch (error) { reject(error); }
    });
    // The process callback reports startup and inference failures.
    child.stdin.on("error", () => {});
    child.stdin.end(image);
  });
}

function recognizeScreenshot(image,usePaddle) {
  if(usePaddle)return runOcr(paddlePython,[resolve(root,"scripts/read-screenshot-paddle.py")],image,150_000);
  return runOcr("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-File", resolve(root, "scripts/read-screenshot.ps1"),
  ], image, 25_000);
}

async function screenshotResponse(incoming,requestedEngine) {
  const origin = incoming.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) {
    return Response.json({ error: "Open Pocket Ledger locally to extract screenshots." }, { status: 403 });
  }
  if (!["image/png", "image/jpeg"].includes(incoming.headers["content-type"])) {
    return Response.json({ error: "Choose a PNG or JPEG screenshot." }, { status: 415 });
  }
  const usePaddle=Boolean(paddlePython)&&requestedEngine!=="windows";
  if (!usePaddle && process.platform !== "win32") {
    return Response.json({ error: "Set up PaddleOCR to extract screenshots on this computer." }, { status: 501 });
  }
  if (readingScreenshot) return Response.json({ error: "Another screenshot is being read." }, { status: 429 });
  const attempt={engine:usePaddle?"PaddleOCR":"Windows OCR",canRetryWithWindows:usePaddle&&process.platform==="win32"};
  readingScreenshot = true;
  try {
    const parts = [];
    let size = 0;
    for await (const part of incoming.iterator({ destroyOnReturn: false })) {
      size += part.length;
      if (size > screenshotLimit) {
        incoming.resume();
        return Response.json({ error: "Choose a screenshot under 10 MB." }, { status: 413 });
      }
      parts.push(part);
    }
    const words=await recognizeScreenshot(Buffer.concat(parts),usePaddle);
    return Response.json({...attempt,words},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    return Response.json({
      ...attempt,error:error.killed?`${attempt.engine} timed out.`:`${attempt.engine} could not read this image.`,
    }, { status: 422 });
  } finally {
    readingScreenshot = false;
  }
}

const analyticsAssets=new Map([
  ["rive.js","text/javascript; charset=utf-8"],
  ["rive.wasm","application/wasm"],
  ["rive_fallback.wasm","application/wasm"],
  ["credit-card-icon.riv","application/octet-stream"],
].map(([name,mime])=>["/assets/"+name,{mime,path:resolve(root,"dist/assets",name)}]));
const server = createServer(async (incoming, outgoing) => {
  try {
    const url=new URL(incoming.url,`http://127.0.0.1:${port}`);
    const asset=analyticsAssets.get(url.pathname);
    if(asset&&["GET","HEAD"].includes(incoming.method)){
      const body=readFileSync(asset.path);
      outgoing.writeHead(200,{"Content-Type":asset.mime,"Content-Length":body.length,"X-Content-Type-Options":"nosniff"});
      outgoing.end(incoming.method==="HEAD"?undefined:body);
      return;
    }
    if (incoming.method === "POST" && url.pathname === "/api/screenshot") {
      const response = await screenshotResponse(incoming,url.searchParams.get("engine"));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(await response.text());
      return;
    }
    const parts = [];
    for await (const part of incoming) parts.push(part);
    const headers = new Headers(incoming.headers);
    headers.set("oai-authenticated-user-id", "local-owner");
    const request = new Request(`http://127.0.0.1:${port}${incoming.url}`, {
      method: incoming.method,
      headers,
      body: ["GET", "HEAD"].includes(incoming.method) ? undefined : Buffer.concat(parts),
    });
    const response = await worker.fetch(request, { DB });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    outgoing.writeHead(500, { "Content-Type": "text/plain" });
    outgoing.end("Local server error");
    console.error("Local request failed:", error);
  }
});
server.on("error", error => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. If Pocket Ledger is running, press Ctrl+C in its original window, then run start-local.cmd again.`);
  } else {
    console.error("Pocket Ledger could not start:", error.message);
  }
  database.close();
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => console.log(`Pocket Ledger local: http://127.0.0.1:${port}`));
