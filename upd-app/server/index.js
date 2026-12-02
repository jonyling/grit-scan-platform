/**
 * Local Express adapter around the web-standard API dispatcher.
 * Production / Cursor Apps host uses Next.js route handlers (npm start → next start).
 */
import express from "express";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { dispatchApi } from "./dispatch.js";
import { llmMode } from "./llm.js";
import { TRUST_BANNER } from "./fixture.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);

const app = express();
// Body is re-read as text inside dispatchApi; disable Express JSON parser for /api.
app.use("/api", async (req, res) => {
  try {
    const origin = `http://${req.headers.host || "127.0.0.1"}`;
    const url = new URL(req.originalUrl || req.url, origin);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value == null) continue;
      if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
      else headers.set(key, String(value));
    }
    const hasBody = !["GET", "HEAD"].includes(req.method.toUpperCase());
    const chunks = [];
    if (hasBody) {
      await new Promise((resolve, reject) => {
        req.on("data", (c) => chunks.push(c));
        req.on("end", resolve);
        req.on("error", reject);
      });
    }
    const request = new Request(url, {
      method: req.method,
      headers,
      body: hasBody && chunks.length ? Buffer.concat(chunks) : undefined,
      duplex: hasBody ? "half" : undefined,
    });
    const response = await dispatchApi(request);
    res.status(response.status);
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === "transfer-encoding") return;
      res.setHeader(key, value);
    });
    const buf = Buffer.from(await response.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: err.message || "Server error" });
  }
});

app.use(express.static(join(__dirname, "..", "public")));

app.get("*", (_req, res) => {
  res.sendFile(join(__dirname, "..", "public", "workbench.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`UPD spike (Express) listening on http://127.0.0.1:${PORT}`);
  console.log(`LLM mode: ${llmMode()} (secret: OPENAI_API_KEY)`);
  console.log(TRUST_BANNER);
});
