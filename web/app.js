const runStatePill = document.getElementById("run-state-pill");
const rpcPill = document.getElementById("rpc-pill");
const refreshPill = document.getElementById("refresh-pill");
const eventStatus = document.getElementById("event-status");
const activityFeed = document.getElementById("activity-feed");
const agentsGrid = document.getElementById("agents-grid");
const runForm = document.getElementById("run-form");
const runButton = document.getElementById("run-button");
const stopButton = document.getElementById("stop-button");
const refreshButton = document.getElementById("refresh-button");

const MAX_EVENTS = 120;

function formatTime(iso) {
  const date = new Date(iso);
  return date.toLocaleTimeString();
}

function formatSol(value) {
  return `${Number(value).toFixed(6)} SOL`;
}

function shorten(value, head = 8, tail = 8) {
  if (!value || value.length <= head + tail + 3) {
    return value;
  }
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

function setRunState(running) {
  runStatePill.textContent = running ? "Running" : "Idle";
  runStatePill.style.borderColor = running ? "rgba(77, 212, 198, 0.6)" : "rgba(255,255,255,0.2)";
  runButton.disabled = running;
  stopButton.disabled = !running;
}

function addEvent(event) {
  const row = document.createElement("div");
  row.className = `event ${event.level || "info"}`;

  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent = `${event.level || "info"} | ${formatTime(event.timestamp || new Date().toISOString())}`;

  const msg = document.createElement("div");
  msg.className = "msg";
  msg.textContent = event.message || "(no message)";

  row.append(meta, msg);
  activityFeed.prepend(row);

  while (activityFeed.children.length > MAX_EVENTS) {
    activityFeed.removeChild(activityFeed.lastChild);
  }
}

function renderAgentCard(agent) {
  const card = document.createElement("article");
  card.className = "agent-card";

  const title = document.createElement("h3");
  title.className = "agent-title";
  title.textContent = agent.id;

  const balance = document.createElement("p");
  balance.className = "agent-balance";
  balance.textContent = formatSol(agent.balanceSol);

  const key = document.createElement("p");
  key.className = "agent-key";
  key.textContent = agent.publicKey;

  const txList = document.createElement("ul");
  txList.className = "tx-list";

  if (!agent.recentTransactions.length) {
    const empty = document.createElement("li");
    empty.className = "tx-item";
    empty.textContent = "No recent transactions.";
    txList.appendChild(empty);
  } else {
    for (const tx of agent.recentTransactions.slice(0, 4)) {
      const item = document.createElement("li");
      item.className = "tx-item";

      const link = document.createElement("a");
      link.href = tx.explorerUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = shorten(tx.signature);

      const tag = document.createElement("span");
      const ok = tx.err == null;
      tag.className = `tag ${ok ? "ok" : "fail"}`;
      tag.textContent = ok ? "ok" : "err";

      const slot = document.createElement("div");
      slot.textContent = `slot ${tx.slot}`;

      item.append(link, tag, slot);
      txList.appendChild(item);
    }
  }

  card.append(title, balance, key, txList);
  return card;
}

function renderAgents(snapshot) {
  agentsGrid.innerHTML = "";

  if (!snapshot.agents.length) {
    const empty = document.createElement("div");
    empty.className = "agent-card";
    empty.textContent = "No wallet files found in .keystore yet.";
    agentsGrid.appendChild(empty);
    return;
  }

  for (const agent of snapshot.agents) {
    agentsGrid.appendChild(renderAgentCard(agent));
  }
}

async function loadSnapshot() {
  const response = await fetch("/api/agents", {
    headers: {
      "X-Requested-With": "XMLHttpRequest"
    }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Snapshot request failed: ${response.status}`);
  }

  const snapshot = await response.json();
  renderAgents(snapshot);
  refreshPill.textContent = `Last refresh: ${formatTime(snapshot.generatedAt)}`;
}

async function fetchHealth() {
  const response = await fetch("/api/health", {
    headers: {
      "X-Requested-With": "XMLHttpRequest"
    }
  });
  if (!response.ok) {
    throw new Error(`Health request failed: ${response.status}`);
  }

  const health = await response.json();
  rpcPill.textContent = `RPC: ${health.rpcUrl}`;
  setRunState(Boolean(health.runInProgress));
}

async function triggerRun(payload) {
  const response = await fetch("/api/run-demo", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest"
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Run request failed: ${response.status}`);
  }

  const result = await response.json();
  addEvent({
    level: "info",
    message: `Run requested: ${result.runId}`,
    timestamp: new Date().toISOString()
  });
}

function connectEventStream() {
  const stream = new EventSource("/api/events");

  stream.addEventListener("open", () => {
    eventStatus.textContent = "Live stream connected";
  });

  stream.addEventListener("error", () => {
    eventStatus.textContent = "Live stream reconnecting...";
  });

  stream.addEventListener("run_status", (event) => {
    const data = JSON.parse(event.data);
    setRunState(Boolean(data.running));
    if (data.running) {
      addEvent({
        level: "info",
        message: `Run started (${data.runId || "n/a"})`,
        timestamp: data.startedAt || new Date().toISOString()
      });
      return;
    }

    if (data.finishedAt) {
      addEvent({
        level: data.success === false ? "error" : "info",
        message: data.success === false ? "Run failed" : "Run completed",
        timestamp: data.finishedAt
      });
    }
  });

  stream.addEventListener("demo_log", (event) => {
    const data = JSON.parse(event.data);
    addEvent(data);
  });

  stream.addEventListener("snapshot", (event) => {
    const snapshot = JSON.parse(event.data);
    renderAgents(snapshot);
    refreshPill.textContent = `Last refresh: ${formatTime(snapshot.generatedAt)}`;
  });
}

runForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const form = new FormData(runForm);
  const payload = {
    agents: Number(form.get("agents")),
    rounds: Number(form.get("rounds")),
    transferSol: Number(form.get("transferSol")),
    retainSol: Number(form.get("retainSol")),
    minBalanceFloorSol: Number(form.get("minBalanceFloorSol")),
    maxDailySpendSol: Number(form.get("maxDailySpendSol")),
    allowTargets: String(form.get("allowTargets") || "*"),
    agentPrompt: String(form.get("agentPrompt") || "").trim() || undefined,
    engine: String(form.get("engine") || "openclaw"),
    skipAirdrop: Boolean(form.get("skipAirdrop"))
  };

  try {
    await triggerRun(payload);
  } catch (error) {
    addEvent({
      level: "error",
      message: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString()
    });
  }
});

stopButton.addEventListener("click", async () => {
  stopButton.disabled = true;
  try {
    const response = await fetch("/api/stop-demo", {
      method: "POST",
      headers: {
        "X-Requested-With": "XMLHttpRequest"
      }
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || `Stop request failed: ${response.status}`);
    }

    addEvent({
      level: "info",
      message: "Sending stop signal to simulation...",
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    addEvent({
      level: "error",
      message: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString()
    });
    stopButton.disabled = false;
  }
});

refreshButton.addEventListener("click", async () => {
  try {
    await loadSnapshot();
  } catch (error) {
    addEvent({
      level: "error",
      message: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString()
    });
  }
});

async function boot() {
  connectEventStream();

  try {
    await fetchHealth();
    await loadSnapshot();
  } catch (error) {
    addEvent({
      level: "error",
      message: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString()
    });
  }

  setInterval(async () => {
    try {
      await loadSnapshot();
    } catch {
      // Keep polling in background; stream logs cover failures.
    }
  }, 15000);
}

boot();
