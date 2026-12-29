// Deploy the built game (dist/index.html) to Cloudflare Pages
// project "sky-dash" via the Direct Upload API.
// Usage: CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... \
//        node cloudflare/deploy-pages.mjs
// (In Muse, the same steps run through the cloudflare connector's
// execute API instead of a raw token.)
import { readFileSync } from "node:fs";

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!accountId || !token) {
  console.error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN first.");
  process.exit(1);
}
const api = async (method, path, body, headers = {}) => {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...headers },
    body,
  });
  const json = await res.json().catch(() => ({}));
  if (!json.success) throw new Error(`${method} ${path}: ${JSON.stringify(json.errors)}`);
  return json.result;
};

const html = readFileSync(new URL("../dist/index.html", import.meta.url));
// Pages asset hash must match wrangler exactly:
// blake3(base64(contents) + extensionWithoutDot).hex.slice(0, 32)
// Plain sha256 of the bytes uploads fine but serves HTTP 500.
let blake3;
try {
  ({ blake3 } = await import("blake3-wasm"));
} catch {
  console.error("Install blake3-wasm first: npm i -D blake3-wasm");
  process.exit(1);
}
const hash = blake3(html.toString("base64") + "html").toString("hex").slice(0, 32);

// 1. Create the project (ignore "already exists")
try {
  await api("POST", `/accounts/${accountId}/pages/projects`, JSON.stringify({
    name: "sky-dash",
    production_branch: "main",
  }), { "Content-Type": "application/json" });
} catch (e) {
  if (!String(e).includes("already exists")) throw e;
}

// 2. Get an asset upload token
const { jwt } = await api("GET", `/accounts/${accountId}/pages/projects/sky-dash/upload-token`);

// 3. Upload the asset (base64) keyed by its hash
await api("POST", `/accounts/${accountId}/pages/assets/upload`, JSON.stringify([{
  key: hash,
  value: html.toString("base64"),
  metadata: { contentType: "text/html" },
  base64: true,
}]), { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` });

// 4. Create the deployment with the manifest
const form = new FormData();
form.append("manifest", JSON.stringify({ "/index.html": hash }));
form.append("branch", "main");
const deployment = await api(
  "POST",
  `/accounts/${accountId}/pages/projects/sky-dash/deployments`,
  form,
);
console.log("Deployed:", deployment.url);
