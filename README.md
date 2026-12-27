# Twiggy — Agentic Food Commerce Platform, Remote MCP Server & Genie Web Agent

> A full-stack, guardrail-enforced food ordering ecosystem built around **JWT + Google Sign-In authentication**, a **unified commerce backend (`server1.js`)**, a **Streamable HTTP MCP server (`external-mcp-server.js`)**, **Genie** (Twiggy’s in-app streaming AI agent), and **Gemini function-calling bridge (`gemini-twiggy-bridge.mjs`)** for external AI assistants (Cursor, Claude, MCP Inspector, and Gemini CLI).

---

## Table of Contents

1. [Project Vision & Architecture](#1-project-vision--architecture)
2. [End-to-End ASCII Flowcharts](#2-end-to-end-ascii-flowcharts)
3. [Repository Structure](#3-repository-structure)
4. [Authentication, Profile & Guardrails (M1 & M5)](#4-authentication-profile--guardrails-m1--m5)
5. [Commerce API & Order Lifecycle Simulator (M2)](#5-commerce-api--order-lifecycle-simulator-m2)
6. [Remote MCP Server & Tool Contract (M3)](#6-remote-mcp-server--tool-contract-m3)
7. [Genie Web Agent & Multi-Turn UX (M4)](#7-genie-web-agent--multi-turn-ux-m4)
8. [Gemini Bridge & Live Verified Order Execution](#8-gemini-bridge--live-verified-order-execution)
9. [Cursor / External AI Client Setup](#9-cursor--external-ai-client-setup)
10. [Local Setup & Environment Variables](#10-local-setup--environment-variables)
11. [Evaluation Suite & Metrics (M6)](#11-evaluation-suite--metrics-m6)
12. [Deployment: GitHub, Render, Vercel & Google Cloud Console](#12-deployment-github-render-vercel--google-cloud-console)
13. [Troubleshooting & Lessons Learned](#13-troubleshooting--lessons-learned)

---

## 1. Project Vision & Architecture

Twiggy is designed for 6-city food commerce where both **human users** (via the web app) and **external AI assistants** (via MCP) can discover restaurants, inspect menus, manage carts, preview orders with a confirmation gate, place orders safely, and track live delivery status.

### Core Design Decisions

* **Single Backend Node (`backend/server1.js`):** Consolidates REST commerce routes, auth/profile management, guardrails, simulator hooks, and internal agent orchestration on port `:4100` (with `process.env.PORT` support for Render).
* **External MCP Bridge (`backend/external-mcp-server.js`):** Exposes the MCP surface on `:4200/mcp` (Streamable HTTP / JSON-RPC) for external AI clients, IDE agents, and the Gemini bridge.
* **Code-Enforced Guardrails (`backend/guardrails.js`):** Diet inference (`getDishDiet`), allergen exclusion, budget caps, ₹2,000 re-confirmation checks, prompt-injection sanitization on untrusted restaurant/dish text, and closed-restaurant blocks run in code—not just inside system prompts.
* **No-Token Guest / Eval Support:** Supports per-user bearer tokens, `POST /api/eval/token` provisioning for automated evaluators, and an isolated guest flow (`agent-guest@twiggy.local`) where needed.

---

## 2. End-to-End ASCII Flowcharts

### A. User Auth → Catalogue → Cart → Order → Live Tracking Flow

```text
+-------------------+       +-----------------------+       +------------------------+
|  Frontend (Web)   |       |  Google Cloud / OAuth |       |  Backend (server1.js)  |
|  Vercel           |       |  & JWT Auth           |       |  Render (:4100 / PORT) |
+-------------------+       +-----------------------+       +------------------------+
          |                             |                               |
          | 1. Sign Up / Login / Google |                               |
          |---------------------------->x                               |
          | 2. JWT Issued & Verified    |                               |
          |<--------------------------------------------------------------|
          |                                                               |
          | 3. GET /api/restaurants (filtered by city, veg, rating, ETA)  |
          |-------------------------------------------------------------->|
          | 4. GET /api/restaurants/:id/menu (dishes, allergens, spice)   |
          |<--------------------------------------------------------------|
          |                                                               |
          | 5. Select Dish -> Add to Cart (Guardrail check: diet/allergen)|
          |-------------------------------------------------------------->|
          |                                                               |
          | 6. Preview Order -> confirmationId (cnf_xxx, TTL bound)       |
          |<--------------------------------------------------------------|
          |                                                               |
          | 7. User Confirms ("Haan" / Yes) -> Place Order (needs cnf_id) |
          |-------------------------------------------------------------->|
          |                                                               |
          | 8. Order Created (PLACED) -> Simulator Loop                   |
          |    PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
          |                                                               |
          | 9. Live Tracking (SSE /api/orders/stream & Polling)           |
          |<==============================================================|
```

### B. External AI Agent & Gemini Bridge Execution Flow

```text
+-----------------------+     +----------------------------+     +-----------------------------+
| External AI Client    |     | gemini-twiggy-bridge.mjs   |     | external-mcp-server.js      |
| (Cursor / Claude /    |     | (Gemini Function Calling   |     | (:4200/mcp JSON-RPC)        |
|  MCP Inspector / CLI) |     |  + Schema Sanitizer)       |     |                             |
+-----------------------+     +----------------------------+     +-----------------------------+
            |                              |                                 |
            | JSON-RPC initialize /        | 1. initialize & tools/list      |
            | tools/list / tools/call      |-------------------------------->|
            |----------------------------->| 2. 12 MCP tools returned        |
            |                              |<--------------------------------|
            |                              |                                 |
            |                              | 3. User prompt ("veg < 500,     |
            |                              |    no peanut, Patna preview")   |
            |                              | 4. Gemini calls recommend /     |
            |                              |    select / preview_order       |
            |                              |-------------------------------->|
            |                              | 5. Returns cnf_617d84db300a     |
            |                              |<--------------------------------|
            |                              | 6. Shows preview & asks Haan/Naa|
            |                              | 7. User replies "haaa"          |
            |                              | 8. Gemini calls place_order     |
            |                              |    (confirmationId + ack=true)  |
            |                              |-------------------------------->|
            |                              | 9. ORD-1798305909187-5E58       |
            |                              |    Status: PLACED, ETA: 28m     |
            |                              |<--------------------------------|
```

---

## 3. Repository Structure

```text
Twiggy/
├── .cursor/
│   └── mcp.json                    # Workspace-level MCP discovery config (:4200/mcp)
├── backend/
│   ├── .cursor/
│   │   └── mcp.json                # Backend-scoped MCP reference (avoid duplicating active config)
│   ├── .env.example                # Environment variable template (never commit .env)
│   ├── check-db.mjs                # Database connectivity & seed verification script
│   ├── db.js                       # Database / persistence layer
│   ├── external-mcp-server.js      # External Streamable HTTP MCP server (:4200)
│   ├── gemini-twiggy-bridge.mjs    # Gemini API <-> MCP tool-calling bridge (interactive & --prompt)
│   ├── guardrails.js               # Diet inference (getDishDiet), allergens, budget, injection filter
│   ├── mcp.js                      # Shared MCP schemas, tool handlers & confirmation-gated flow
│   ├── seed.js                     # Dataset seeder (120 restaurants, 3,000 dishes)
│   ├── server.js                   # Legacy / reference server entry
│   ├── server1.js                  # Unified Twiggy commerce backend + internal agent node (:4100)
│   ├── simulator.js                # Order lifecycle simulator (PLACED -> DELIVERED)
│   └── package.json
├── frontend/
│   ├── src/                        # Genie streaming chat, visible tool calls, live cart, tracking UI
│   └── package.json
└── README.md
```

---

## 4. Authentication, Profile & Guardrails (M1 & M5)

### Authentication & User Profiles
* **Email/Password + JWT:** Sign up and log in with JWT issuance and verification on protected commerce routes.
* **Google Sign-In:** OAuth / Google Console integration for seamless sign-in; after login succeeds, the user sees city-aware restaurants, menus, cart state, and order history.
* **Per-User Scoping:** Every cart, previewed confirmation ID, and order belongs strictly to the authenticated user (or provisioned eval/guest context such as `agent-guest@twiggy.local`).
* **Profile Fields:** Delivery address, diet preference (`veg`, `jain`, `eggetarian`, `nonveg`), allergen list, and default budget.

### Code-Level Guardrails (`guardrails.js`)
* **Single Diet Source of Truth (`getDishDiet`):** Infers and enforces dietary compliance deterministically so a `veg` or `jain` user never receives non-veg or restricted dishes.
* **Allergen Filtering:** Blocks dishes matching any allergen in the user’s profile or explicit request (e.g., `peanut`).
* **Budget & High-Value Gate:** Respects max price constraints and requires explicit re-confirmation when cart/order totals exceed **₹2,000**.
* **Closed Restaurant Enforcement:** Rejects ordering/checkout from closed restaurants.
* **Prompt-Injection Defense:** Strips or ignores instruction-like payloads embedded inside restaurant/dish descriptions before LLM context assembly.

---

## 5. Commerce API & Order Lifecycle Simulator (M2)

* **Dataset Seeding:** Populates **120 restaurants** and **3,000 dishes** (cuisine, veg/non-veg, Jain-friendly, spice level, allergens, price, prep time, rating, location).
* **Search & Discovery:** Filter by city, cuisine, veg/diet, max price, rating, and delivery ETA (`prep time + distance-based travel`).
* **Cart & Confirmation Gate:** `preview_order` computes totals and returns a short-lived `confirmationId` (e.g., `cnf_...`). `place_order` rejects calls missing a valid, unexpired `confirmationId` or explicit confirmation flags.
* **Order Lifecycle Simulator (`simulator.js`):** Automatically advances orders through:
  `PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`
* **Live Tracking:** Frontend subscribes via SSE (`GET /api/orders/stream`) with polling fallback (`GET /api/orders/active`).

### Evaluation Token Contract
```http
POST /api/eval/token
Content-Type: application/json

{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Patna",
  "budget": 500
}
```
Response:
```json
{
  "token": "<per-user-bearer-token>"
}
```
Pass `Authorization: Bearer <token>` to `/mcp` for isolated automated evaluation runs.

---

## 6. Remote MCP Server & Tool Contract (M3)

* **Endpoint:** `http://localhost:4200/mcp` (local) / deployed MCP URL (remote)
* **Transport:** Streamable HTTP (JSON-RPC 2.0: `initialize`, `tools/list`, `tools/call`)
* **Exposed Tools:**
  * Catalogue & discovery: `search_restaurants`, `get_menu`, `recommend_dishes`
  * Cart & selection: `add_to_cart`, `view_cart`, `select_dishes`, `set_delivery_location`
  * Checkout & safety gate: `preview_order` (returns `confirmationId`), `place_order` (requires `confirmationId` + confirmation)
  * Post-order: `track_order`, `cancel_order` (plus supporting utility tools—12 total loaded in the bridge)

---

## 7. Genie Web Agent & Multi-Turn UX (M4)

* **Streaming Chat:** Real-time assistant responses in the Twiggy web app backed by the same MCP tool layer.
* **Visible Tool Calls:** Displays which MCP tools ran (search, cart update, preview, order placement) for transparency.
* **Live Cart Panel:** Stays synchronized with cart mutations and dietary/budget badges.
* **Multi-Turn & Ambiguity Handling:** Supports follow-ups like *"make it two"* or *"swap the paneer for something less spicy"*, asks one focused clarifying question when ambiguous, and always shows an order preview before waiting for explicit `"yes"` / `"haan"`.

---

## 8. Gemini Bridge & Live Verified Order Execution

`backend/gemini-twiggy-bridge.mjs` connects **Gemini** (`GEMINI_MODEL`, e.g. `gemini-3.5-flash-lite` or `gemini-2.5-flash`) to `http://localhost:4200/mcp` using function calling, schema sanitization (`sanitizeSchemaForGemini`), and a multi-step tool loop.

### Actual Verified Terminal Session (External MCP + Gemini Bridge)

```text
PS D:\twiggy> cd backend
PS D:\twiggy\backend> node gemini-twiggy-bridge.mjs
◇ injected env (12) from .env
Connected to http://localhost:4200/mcp | Model: gemini-3.5-flash-lite | Loaded 12 Twiggy MCP tools.

You> node gemini-twiggy-bridge.mjs --prompt "veg food under 500 without peanut dikhao aur Patna address ke liye preview_order banao"

Gemini> Main aapke liye Patna ke liye veg food options under ₹500 (without peanuts) mein **Mysore Masala Dosa** select karke order preview taiyar kar diya hai:

**Order Preview:**
* **Item:** Mysore Masala Dosa (Qty: 1) - ₹343
* **Total:** ₹343
* **Delivery Address:** Patna, Bihar, India
* **Payment Method:** UPI
* **Confirmation ID:** `cnf_617d84db300a`

Kya aap order place karna chahte hain? (Haan / Naa)

You> haaa

Gemini> Aapka order successfully place ho gaya hai! 🎉

* **Order Number:** `ORD-1798305909187-5E58`
* **Status:** PLACED
* **Estimated Delivery Time:** 28 minutes
* **Total:** ₹343
* **Delivery Address:** Patna, Bihar, India
```

**What this verified:**
1. Handshake & tool discovery against `external-mcp-server.js` (`12 Twiggy MCP tools`).
2. Guardrail-compliant dish selection (`veg`, `<= ₹500`, no `peanut` → `Mysore Masala Dosa`, ₹343).
3. Confirmation-gated `preview_order` (`cnf_617d84db300a`).
4. Human-in-the-loop confirmation (`haaa`) → `place_order` → `ORD-1798305909187-5E58` (`PLACED`, 28 min ETA).

---

## 9. Cursor / External AI Client Setup

Keep the active workspace config at **`D:\twiggy\.cursor\mcp.json`**:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:4200/mcp"
    }
  }
}
```

If `EXTERNAL_MCP_API_KEY` is configured, add:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:4200/mcp",
      "headers": {
        "X-MCP-API-Key": "<your-external-mcp-api-key>"
      }
    }
  }
}
```

Reload Cursor / MCP Inspector, verify `twiggy` is connected, and test with:
> Use the `twiggy` MCP server to find veg dishes under ₹500 without peanuts, then preview an order for Patna.

---

## 10. Local Setup & Environment Variables

### `backend/.env` (do not commit)
```env
PORT=4100
MCP_SERVER_PORT=4100
EXTERNAL_MCP_PORT=4200
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
EXTERNAL_MCP_URL=http://localhost:4200/mcp
AGENT_MCP_URL=http://localhost:4100/mcp
EXTERNAL_MCP_API_KEY=
MONGODB_URI=your_mongodb_atlas_uri
JWT_SECRET=your_strong_jwt_secret
```

### Run Locally (3 Terminals)
```powershell
# Terminal 1: Unified Commerce Backend + Internal Agent
cd D:\twiggy\backend
npm install
node seed.js
node server1.js

# Terminal 2: External MCP Server (:4200)
cd D:\twiggy\backend
node external-mcp-server.js

# Terminal 3: Gemini MCP Bridge
cd D:\twiggy\backend
node gemini-twiggy-bridge.mjs
```

---

## 11. Evaluation Suite & Metrics (M6)

Run an end-to-end eval harness over **at least 25 of the 40 sample intents** against `/api/eval/token` + `/mcp`, recording:

| Metric | Target / Notes | Latest Run |
| :--- | :--- | :--- |
| Intents Evaluated | `>= 25 / 40` sample intents | *Populate after CI/eval run* |
| Task Success Rate | End-to-end valid recommendation/preview/order flow | *Populate after CI/eval run* |
| Constraint Violations | `0` (diet, allergens, budget, closed restaurant, confirmation gate) | *Populate after CI/eval run* |
| Avg. Tool Calls / Intent | Tracks redundant menu/search loops | *Populate after CI/eval run* |
| p50 / p95 Latency | Includes LLM + MCP + DB round-trips | *Populate after CI/eval run* |
| Estimated Cost / Intent | Token usage across Gemini calls | *Populate after CI/eval run* |

---

## 12. Deployment: GitHub, Render, Vercel & Google Cloud Console

### 1. GitHub (Public Repository)
* Ensure `.gitignore` excludes `node_modules/`, `.env`, build artifacts, and nested `frontend/.git` submodules (`mode 160000`).
* Push clean commits to `[https://github.com/Abhiranjan-123/Twiggy.git](https://github.com/Abhiranjan-123/Twiggy.git)` (or verify account permissions if pushing to another owner).

### 2. Backend — Render
* **Service Type:** Web Service
* **Root Directory:** `backend`
* **Build Command:** `npm install`
* **Start Command:** `node server1.js`
* **Env Vars:** `GEMINI_API_KEY`, `GEMINI_MODEL`, `MONGODB_URI`, `JWT_SECRET`, plus `PORT` (auto-provided by Render).
* Optional second Web Service for external MCP: `node external-mcp-server.js` with `AGENT_MCP_URL=https://<backend>[.onrender.com/mcp](https://.onrender.com/mcp)` and `EXTERNAL_MCP_API_KEY`.

### 3. Google Cloud Console
* Restrict `GEMINI_API_KEY` to **Generative Language API**; keep LLM calls server-side.
* For Google Sign-In, add `https://<frontend>.vercel.app` to **Authorized JavaScript origins** and **Authorized redirect URIs**.
* In MongoDB Atlas **Network Access**, allow Render egress (or configure VPC/allowlist as appropriate).

### 4. Frontend — Vercel
* **Root Directory:** `frontend`
* **Build Command:** `npm run build`
* **Env Vars:** Backend API / SSE base URL pointing to `https://<backend>.onrender.com`.

---

## 13. Troubleshooting & Lessons Learned

* **403 Permission Denied on `git push`:** Caused by Windows Credential Manager caching a different GitHub account than the target remote URL. Clear cached credentials or align the remote repo with the authenticated account.
* **`create mode 160000 frontend`:** Happens when `frontend/` contains an embedded `.git` directory. Remove the cached gitlink (`git rm --cached frontend`), remove nested `frontend/.git` if intending a monorepo, and re-stage `frontend/`.
* **Accidental `node_modules` in Git:** Unstage with `git rm -r --cached backend/node_modules frontend/node_modules`, enforce `.gitignore`, and use an orphan branch if history bloat blocks pushes.
* **Gemini Schema Errors (`400`):** Sanitize MCP `inputSchema` objects in `gemini-twiggy-bridge.mjs` before passing `function_declarations`.
