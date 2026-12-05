import { readFileSync, mkdirSync, writeFileSync, cpSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { legalPages } from "../standalone/legal.mjs";
const root = process.cwd();
const riveRuntime=resolve(root,"node_modules/@rive-app/canvas");
if(!existsSync(riveRuntime))throw new Error("Install build dependencies with npm ci before building.");
const template = readFileSync(resolve(root, "standalone/worker.js"), "utf8");
const html = readFileSync(resolve(root, "standalone/index.html"), "utf8");
const footer = readFileSync(resolve(root, "standalone/footer.html"), "utf8");
const css = readFileSync(resolve(root, "app/globals.css"), "utf8").replace('@import "tailwindcss";', "");
const iconPack = JSON.parse(readFileSync(resolve(root, "standalone/category-icons.json"), "utf8"));
const iconDefinitions = `const categoryIconPack = ${JSON.stringify(iconPack)};\n`;
const js = iconDefinitions + ["icons.js", "ledger-ui.js", "dashboard.js", "analytics.js", "review.js", "import-ui.js", "settings-ui.js", "app.js"].map(file=>readFileSync(resolve(root, "standalone", file), "utf8")).join("\n");
const scriptVersion = createHash("sha256").update(js).digest("hex").slice(0, 12);
const styleVersion = createHash("sha256").update(css).digest("hex").slice(0, 12);
const versionedHtml = html.replace('src="/app.js"', `src="/app.js?v=${scriptVersion}"`)
  .replace('href="/style.css"',`href="/style.css?v=${styleVersion}"`)
  .replace("__LEDGER_FOOTER__",()=>footer);
const sharedHead=versionedHtml.split("</head>",1)[0];
const legalHtml=Object.fromEntries(Object.entries(legalPages).map(([path,{title,intro,content}])=>[
  path,`${sharedHead.replace("<title>Pocket Ledger</title>",`<title>${title} · Pocket Ledger</title>`)}
  </head><body><div class="legal-shell">
    <main id="legal-main" class="panel legal-page">
      <a class="legal-back" href="/">← Back to Pocket Ledger</a>
      <h1>${title}</h1><p class="sub">${intro}</p>${content}
    </main>${footer}
  </div></body></html>`,
]));
const bundled = iconDefinitions + template.replace("__HTML__", () => JSON.stringify(versionedHtml))
  .replace("__CSS__", () => JSON.stringify(css)).replace("__JS__", () => JSON.stringify(js))
  .replace("__LEGAL_HTML__", () => JSON.stringify(legalHtml));
mkdirSync(resolve(root, "dist/server"), { recursive:true });
writeFileSync(resolve(root, "dist/server/index.js"), bundled);
const assetsDir=resolve(root,"dist/assets");
mkdirSync(assetsDir,{recursive:true});
for(const name of ["rive.js","rive.wasm","rive_fallback.wasm"])cpSync(resolve(riveRuntime,name),resolve(assetsDir,name));
for(const name of ["credit-card-icon.riv","RiveRuntime-LICENSE.txt"])cpSync(resolve(root,"standalone/assets",name),resolve(assetsDir,name));
if (existsSync(resolve(root, ".openai"))) cpSync(resolve(root, ".openai"), resolve(root, "dist/.openai"), { recursive:true });
cpSync(resolve(root, "drizzle"), resolve(root, "dist/drizzle"), { recursive:true });
console.log("Standalone Worker built");
