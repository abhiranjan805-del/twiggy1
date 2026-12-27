import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, ".env") });

const cleanEnv = (v, fallback = "") =>
  String(v ?? fallback).trim().replace(/^["']|["']$/g, "");

const PORT =
  Number(cleanEnv(process.env.PORT || process.env.EXTERNAL_MCP_PORT, "4200")) || 4200;
const AGENT_MCP_URL = cleanEnv(
  process.env.AGENT_MCP_URL,
  "https://twiggy-ai-p4bt.onrender.com/mcp"
);
const MCP_API_KEY = cleanEnv(process.env.EXTERNAL_MCP_API_KEY, ""); // optional

const app = express();
app.use(
  cors({
    origin: true,
    credentials: true,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-MCP-API-Key",
      "x-agent-user-id",
      "mcp-session-id",
    ],
  })
);
app.use(express.json({ limit: "2mb" }));

function isAuthorized(req) {
  if (!MCP_API_KEY) return true;
  const headerKey = String(req.headers["x-mcp-api-key"] || "").trim();
  const auth = String(req.headers.authorization || "").trim();
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  return headerKey === MCP_API_KEY || bearer === MCP_API_KEY;
}

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    server: "twiggy-external-mcp",
    transport: "streamable-http",
    upstreamMcp: AGENT_MCP_URL,
    apiKeyRequired: Boolean(MCP_API_KEY),
    port: PORT,
  });
});

app.get("/.well-known/mcp", (_req, res) => {
  res.json({
    name: "twiggy-external-mcp",
    version: "1.0.0",
    transport: "streamable-http",
    endpoint: "/mcp",
    upstream: AGENT_MCP_URL,
    auth: MCP_API_KEY ? "api-key-or-bearer" : "open-remote",
  });
});

// SSE stream for external MCP clients
app.get("/mcp", async (req, res) => {
  if (!isAuthorized(req)) {
    return res.status(401).json({ error: "Invalid MCP API key" });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  res.write(
    `event: ready\ndata: ${JSON.stringify({
      server: "twiggy-external-mcp",
      upstream: AGENT_MCP_URL,
    })}\n\n`
  );

  const keepAlive = setInterval(() => {
    res.write(": ping\n\n");
  }, 20000);

  req.on("close", () => {
    clearInterval(keepAlive);
    res.end();
  });
});

// JSON-RPC 2.0 Streamable HTTP bridge -> server1.js (/mcp)
app.post("/mcp", async (req, res) => {
  if (!isAuthorized(req)) {
    return res.status(401).json({
      jsonrpc: "2.0",
      id: req.body?.id ?? null,
      error: { code: -32001, message: "Unauthorized: invalid MCP API key" },
    });
  }

  const body = req.body || {};
  const id = body.id ?? null;

  try {
    const headers = { "Content-Type": "application/json" };
    if (req.headers["x-agent-user-id"]) {
      headers["x-agent-user-id"] = String(req.headers["x-agent-user-id"]);
    }
    if (req.headers["mcp-session-id"]) {
      headers["mcp-session-id"] = String(req.headers["mcp-session-id"]);
    }

    const upstreamRes = await fetch(AGENT_MCP_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (upstreamRes.status === 202) {
      return res.status(202).end();
    }

    const data = await upstreamRes.json().catch(() => null);
    if (!data) {
      return res.status(502).json({
        jsonrpc: "2.0",
        id,
        error: { code: -32000, message: "Invalid response from upstream MCP server" },
      });
    }

    return res.status(upstreamRes.status).json(data);
  } catch (err) {
    return res.status(502).json({
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: `Upstream MCP unreachable (${AGENT_MCP_URL}): ${err.message}`,
      },
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`External MCP server running on :${PORT}/mcp -> ${AGENT_MCP_URL}`);
});
