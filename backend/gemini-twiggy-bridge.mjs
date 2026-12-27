import path from "path";
import { fileURLToPath } from "url";
import readline from "readline";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, ".env") });

const cleanEnv = (v, fallback = "") =>
  String(v ?? fallback).trim().replace(/^["']|["']$/g, "");

const GEMINI_API_KEY = cleanEnv(
  process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
);
const GEMINI_MODEL = cleanEnv(process.env.GEMINI_MODEL, "gemini-2.5-flash");
const GEMINI_BASE_URL = cleanEnv(
  process.env.GEMINI_BASE_URL,
  "https://generativelanguage.googleapis.com/v1beta"
);
const MCP_URL = cleanEnv(
  process.env.EXTERNAL_MCP_URL || process.env.AGENT_MCP_URL,
  "http://localhost:4200/mcp"
);
const MCP_API_KEY = cleanEnv(process.env.EXTERNAL_MCP_API_KEY, "");
const AGENT_USER_ID = cleanEnv(process.env.MCP_AGENT_USER_ID, "");

if (!GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY missing in backend/.env");
  process.exit(1);
}

function mcpHeaders() {
  const h = { "Content-Type": "application/json" };
  if (MCP_API_KEY) h["X-MCP-API-Key"] = MCP_API_KEY;
  if (AGENT_USER_ID) h["x-agent-user-id"] = AGENT_USER_ID;
  return h;
}

async function mcpRpc(method, params = {}, id = Date.now()) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: mcpHeaders(),
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

  if (res.status === 202) return {};

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `MCP HTTP ${res.status}`);
  }
  if (data?.error) {
    throw new Error(data.error.message || JSON.stringify(data.error));
  }
  return data?.result || {};
}

function sanitizeSchemaForGemini(schema) {
  if (!schema || typeof schema !== "object") {
    return { type: "OBJECT", properties: {} };
  }

  const out = {};
  const rawType = String(schema.type || "object").toUpperCase();
  out.type = rawType;

  if (schema.description) out.description = String(schema.description);
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    out.enum = schema.enum;
  }
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    out.required = schema.required;
  }

  if (schema.properties && typeof schema.properties === "object") {
    const props = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      props[k] = sanitizeSchemaForGemini(v);
    }
    out.properties = props;
  } else if (rawType === "OBJECT") {
    out.properties = {};
  }

  if (schema.items && typeof schema.items === "object") {
    out.items = sanitizeSchemaForGemini(schema.items);
  }

  return out;
}

function toGeminiDeclarations(mcpTools = []) {
  return mcpTools.map((t) => ({
    name: t.name,
    description: t.description || "",
    parameters: sanitizeSchemaForGemini(t.inputSchema),
  }));
}

async function callGemini(contents, declarations) {
  const url = `${GEMINI_BASE_URL.replace(/\/$/, "")}/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text:
              "You are Twiggy's Gemini MCP agent. Always use the provided MCP tools for searching dishes, selecting items, setting delivery location, previewing orders, and placing orders. Before calling place_order, always show the previewed items, total, and address and ask for explicit user confirmation.",
          },
        ],
      },
      contents,
      tools: [{ function_declarations: declarations }],
      generationConfig: { temperature: 0.2 },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
  }
  return data?.candidates?.[0]?.content;
}

async function runTurn(userMessage, history, declarations) {
  history.push({ role: "user", parts: [{ text: userMessage }] });

  for (let step = 0; step < 8; step++) {
    const modelContent = await callGemini(history, declarations);
    if (!modelContent) return "No response from Gemini.";
    history.push(modelContent);

    const parts = modelContent.parts || [];
    const fnCalls = parts.filter((p) => p.functionCall);

    if (fnCalls.length === 0) {
      return parts.map((p) => p.text || "").join("").trim();
    }

    const responseParts = [];
    for (const part of fnCalls) {
      const { name, args = {} } = part.functionCall;
      let toolOutput;
      try {
        const rpcRes = await mcpRpc("tools/call", { name, arguments: args });
        const payload = rpcRes?.structuredContent ?? rpcRes;
        toolOutput = rpcRes?.isError ? { isError: true, ...payload } : payload;
      } catch (err) {
        toolOutput = { isError: true, error: err.message };
      }

      responseParts.push({
        functionResponse: {
          name,
          response: { output: toolOutput },
        },
      });
    }

    history.push({ role: "user", parts: responseParts });
  }

  return "Tool loop limit reached.";
}

function getCliPromptArg() {
  const idx = process.argv.findIndex((a) => a === "--prompt" || a === "-p");
  if (idx !== -1 && process.argv[idx + 1]) {
    return String(process.argv[idx + 1]).trim();
  }
  return "";
}

async function main() {
  await mcpRpc(
    "initialize",
    {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "gemini-twiggy-bridge", version: "1.0.0" },
    },
    1
  );

  const listRes = await mcpRpc("tools/list", {}, 2);
  const declarations = toGeminiDeclarations(listRes?.tools || []);
  console.log(
    `Connected to ${MCP_URL} | Model: ${GEMINI_MODEL} | Loaded ${declarations.length} Twiggy MCP tools.`
  );

  const history = [];
  const singlePrompt = getCliPromptArg();
  if (singlePrompt) {
    const reply = await runTurn(singlePrompt, history, declarations);
    console.log(`\nGemini> ${reply}`);
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const ask = () =>
    rl.question("\nYou> ", async (line) => {
      const msg = String(line || "").trim();
      if (!msg || msg === "/exit") {
        rl.close();
        return;
      }
      try {
        const reply = await runTurn(msg, history, declarations);
        console.log(`\nGemini> ${reply}`);
      } catch (err) {
        console.error(`\nError> ${err.message}`);
      }
      ask();
    });

  ask();
}

main().catch((err) => {
  console.error("Bridge failed:", err.message);
  process.exit(1);
});
