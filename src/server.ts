import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

import { z } from "zod";

import { runDemoSimulation, type DecisionEngineType } from "./agentRuntime.js";
import { parseAllowedTargetAgentIds } from "./agents/guardrails.js";
import { appConfig } from "./core/config.js";
import { logger } from "./core/logger.js";
import { createConnection } from "./core/solana.js";
import { fetchAgentSnapshots, readAgentWalletsFromKeystore } from "./dashboardData.js";

const webRoot = join(process.cwd(), "web");
const port = Number(process.env.PORT ?? 4173);

const RunRequestSchema = z.object({
  agents: z.number().int().min(1).max(20).optional(),
  rounds: z.number().int().min(1).max(100).optional(),
  airdropSol: z.number().positive().optional(),
  transferSol: z.number().positive().optional(),
  retainSol: z.number().positive().optional(),
  minBalanceFloorSol: z.number().nonnegative().optional(),
  maxDailySpendSol: z.number().positive().optional(),
  allowTargets: z.string().optional(),
  agentPrompt: z.string().max(500).optional(),
  engine: z.enum(["threshold", "openclaw"]).optional(),
  skipAirdrop: z.boolean().optional()
});

interface StreamEvent {
  type: "demo_log" | "run_status" | "snapshot";
  payload: unknown;
}

let runInProgress = false;
let currentAbortController: AbortController | null = null;
const eventClients = new Set<ServerResponse>();

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload)
  });
  res.end(payload);
}

function emit(event: StreamEvent): void {
  const chunk = `event: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`;
  for (const client of eventClients) {
    client.write(chunk);
  }
}

function getContentType(filePath: string): string {
  const extension = extname(filePath);
  switch (extension) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "application/javascript; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

async function readRequestJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  if (chunks.length === 0) {
    return {};
  }

  const body = Buffer.concat(chunks).toString("utf8");
  return JSON.parse(body);
}

async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
  const requestPath = pathname === "/" ? "/index.html" : pathname;
  const resolved = normalize(join(webRoot, requestPath));
  if (!resolved.startsWith(webRoot)) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }

  try {
    const file = await readFile(resolved);
    res.writeHead(200, {
      "Content-Type": getContentType(resolved),
      "Content-Length": file.length
    });
    res.end(file);
  } catch {
    sendJson(res, 404, { error: "not_found" });
  }
}

async function fetchCurrentSnapshot() {
  const wallets = await readAgentWalletsFromKeystore();
  const connection = createConnection();
  const agents = await fetchAgentSnapshots(connection, wallets);
  return {
    generatedAt: new Date().toISOString(),
    agents
  };
}

async function handleRunDemo(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (runInProgress) {
    sendJson(res, 409, { error: "run_in_progress" });
    return;
  }

  const body = await readRequestJson(req);
  const parsed = RunRequestSchema.parse(body);

  const knownWallets = await readAgentWalletsFromKeystore();
  const knownCount = knownWallets.length;
  const defaultAgentCount = Math.max(1, knownCount || 1);

  const runId = randomUUID();
  runInProgress = true;
  currentAbortController = new AbortController();

  emit({
    type: "run_status",
    payload: {
      running: true,
      runId,
      startedAt: new Date().toISOString()
    }
  });

  void (async () => {
    try {
      await runDemoSimulation(
        {
          agents: parsed.agents ?? defaultAgentCount,
          rounds: parsed.rounds ?? 3,
          airdropSol: parsed.airdropSol ?? appConfig.defaultAirdropSol,
          transferSol: parsed.transferSol ?? appConfig.defaultTransferSol,
          retainSol: parsed.retainSol ?? 0.01,
          minBalanceFloorSol: parsed.minBalanceFloorSol ?? appConfig.minBalanceFloorSol,
          maxDailySpendSol: parsed.maxDailySpendSol ?? appConfig.maxDailySpendSol,
          allowedTargetAgentIds: parseAllowedTargetAgentIds(
            parsed.allowTargets ?? appConfig.allowedTargetAgentIdsRaw
          ),
          agentPrompt: parsed.agentPrompt,
          engine: (parsed.engine ?? appConfig.decisionEngine) as DecisionEngineType,
          skipAirdrop: parsed.skipAirdrop ?? true
        },
        (event) => {
          emit({ type: "demo_log", payload: event });
        },
        currentAbortController.signal
      );

      const snapshot = await fetchCurrentSnapshot();
      emit({ type: "snapshot", payload: snapshot });
      emit({
        type: "run_status",
        payload: {
          running: false,
          runId,
          finishedAt: new Date().toISOString(),
          success: true
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({
        type: "demo_log",
        payload: {
          level: "error",
          message,
          timestamp: new Date().toISOString()
        }
      });
      emit({
        type: "run_status",
        payload: {
          running: false,
          runId,
          finishedAt: new Date().toISOString(),
          success: false
        }
      });
    } finally {
      runInProgress = false;
      currentAbortController = null;
    }
  })();

  sendJson(res, 202, {
    status: "started",
    runId
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/events") {
    const requestedWith = req.headers["x-requested-with"];
    if (requestedWith !== "XMLHttpRequest") {
      sendJson(res, 403, { error: "forbidden_endpoint" });
      return;
    }
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      runInProgress,
      rpcUrl: appConfig.rpcUrl,
      timestamp: new Date().toISOString()
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/agents") {
    try {
      const snapshot = await fetchCurrentSnapshot();
      sendJson(res, 200, snapshot);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 500, { error: message });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    });
    res.write(`event: run_status\ndata: ${JSON.stringify({ running: runInProgress })}\n\n`);

    eventClients.add(res);
    req.on("close", () => {
      eventClients.delete(res);
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/run-demo") {
    try {
      await handleRunDemo(req, res);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 400, { error: message });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/stop-demo") {
    if (!runInProgress || !currentAbortController) {
      sendJson(res, 400, { error: "no_run_in_progress" });
      return;
    }

    currentAbortController.abort();
    sendJson(res, 200, { status: "stopping" });
    return;
  }

  if (req.method === "GET") {
    await serveStatic(url.pathname, res);
    return;
  }

  sendJson(res, 405, { error: "method_not_allowed" });
});

server.listen(port, () => {
  logger.info(`Agent dashboard running at http://localhost:${port}`);
});
