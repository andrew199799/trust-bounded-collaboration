const state = {
  token: "",
  selectedTaskId: null,
  currentDetail: null,
};

function initToken() {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const queryParams = new URLSearchParams(window.location.search);
  const urlToken = hashParams.get("token") || queryParams.get("token");
  if (urlToken) {
    sessionStorage.setItem("tbc_workbench_token", urlToken);
    window.history.replaceState({}, document.title, window.location.pathname);
  }
  state.token = sessionStorage.getItem("tbc_workbench_token") || "";
  document.getElementById("tokenInput").value = state.token;
}

async function api(path, options = {}) {
  const headers = Object.assign(
    { "Content-Type": "application/json" },
    state.token ? { Authorization: `Bearer ${state.token}` } : {},
    options.headers || {}
  );
  const resp = await fetch(path, { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.detail || `HTTP ${resp.status}`);
  }
  return data;
}

function setStatus(text) {
  document.getElementById("statusMsg").textContent = text;
}

async function refreshAll() {
  try {
    const [queueRes, chainRes] = await Promise.all([api("/api/queue"), api("/api/audit/chain")]);
    const badge = document.getElementById("chainBadge");
    badge.textContent = chainRes.valid
      ? `Chain: VALID (${chainRes.checked})`
      : `Chain: BROKEN (${chainRes.broken_id})`;
    badge.className = `badge ${chainRes.valid ? "ok" : "warn"}`;
    renderQueue(queueRes.items || []);
    if (state.selectedTaskId) {
      await loadTask(state.selectedTaskId);
    }
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  }
}

function renderQueue(items) {
  const list = document.getElementById("queueList");
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No tasks currently awaiting Human review.";
    list.appendChild(empty);
    return;
  }
  for (const item of items) {
    const card = document.createElement("div");
    card.className = "queue-item";
    const title = document.createElement("strong");
    title.textContent = item.task.title;
    const meta = document.createElement("div");
    meta.className = "muted";
    meta.textContent = `${item.task.status} · r${item.task.current_round} · acc v${item.task.acceptance_version}`;
    const flag = document.createElement("div");
    flag.className = item.approval_summary.can_quick_approve ? "badge ok" : "badge warn";
    flag.textContent = item.approval_summary.can_quick_approve
      ? "Ready for sign-off"
      : `${item.approval_summary.unverified_items.length} check(s) required`;
    card.append(title, meta, flag);
    card.addEventListener("click", () => loadTask(item.task.id));
    list.appendChild(card);
  }
}

async function loadTask(taskId) {
  state.selectedTaskId = taskId;
  const detail = await api(`/api/tasks/${encodeURIComponent(taskId)}`);
  state.currentDetail = detail;
  document.getElementById("detailEmpty").classList.add("hidden");
  document.getElementById("detailBody").classList.remove("hidden");

  const summary = detail.approval_summary;
  const metaGrid = document.getElementById("metaGrid");
  metaGrid.replaceChildren();
  const entries = [
    ["Status", detail.task.status],
    ["Publish Target", summary.publish_target],
    ["Target Revision", `${summary.target_artifact_id || "none"} (${(summary.target_artifact_sha256 || "").slice(0, 12)})`],
    ["Review Scope", `${summary.reviewed_scope.verdict || "none"} · media=${summary.reviewed_scope.media_inspection_mode}`],
  ];
  for (const [k, v] of entries) {
    const cell = document.createElement("div");
    cell.className = "meta-cell";
    const label = document.createElement("div");
    label.className = "muted";
    label.textContent = k;
    const val = document.createElement("div");
    val.textContent = v;
    cell.append(label, val);
    metaGrid.appendChild(cell);
  }

  const unverifiedBox = document.getElementById("unverifiedBox");
  if (summary.unverified_items && summary.unverified_items.length) {
    unverifiedBox.textContent = "Unverified items: " + summary.unverified_items.join(" | ");
    unverifiedBox.classList.remove("hidden");
  } else {
    unverifiedBox.classList.add("hidden");
  }

  const intentBox = document.getElementById("intentBox");
  const reconcileBtn = document.getElementById("reconcileBtn");
  if (summary.pending_publish_intent) {
    const p = summary.pending_publish_intent;
    intentBox.textContent = `Pending publish intent ${p.publish_key} (${p.status}) — approved by ${p.approved_by}. Reconcile before retrying.`;
    intentBox.classList.remove("hidden");
    reconcileBtn.classList.remove("hidden");
  } else {
    intentBox.classList.add("hidden");
    reconcileBtn.classList.add("hidden");
  }

  // Disable one-click approve whenever unverified items or pending publish intents exist;
  // disable mutating actions while an unresolved publish intent awaits reconciliation or abort.
  const hasPendingIntent = Boolean(summary.pending_publish_intent);
  document.getElementById("approveBtn").disabled = !summary.can_quick_approve;
  document.getElementById("overrideBtn").disabled = hasPendingIntent;
  document.getElementById("reworkBtn").disabled = hasPendingIntent;
  document.getElementById("amendBtn").disabled = hasPendingIntent;

  const latestArt = (detail.artifacts || []).find((a) => a.id === detail.task.latest_artifact_id);
  document.getElementById("artifactContent").textContent = latestArt ? latestArt.content : "(No artifact)";
}

function bindingFields() {
  const d = state.currentDetail;
  const s = d.approval_summary;
  return {
    target_artifact_id: s.target_artifact_id,
    target_artifact_sha256: s.target_artifact_sha256,
    expected_latest_artifact_id: s.latest_artifact_id,
    expected_status: d.task.status,
    expected_acceptance_version: d.task.acceptance_version,
  };
}

async function submitDecision(decisionType, extra = {}) {
  if (!state.currentDetail) return;
  const actor = document.getElementById("actorInput").value.trim() || "Human Reviewer";
  const note = document.getElementById("noteInput").value.trim();
  const reason = document.getElementById("reasonSelect").value;
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(state.selectedTaskId)}/decisions`, {
      method: "POST",
      body: JSON.stringify({
        decision_type: decisionType,
        actor,
        note,
        feedback: decisionType === "REJECT_REWORK" ? note : "",
        rework_reason: reason,
        ...bindingFields(),
        ...extra,
      }),
    });
    setStatus(`Action ${decisionType} succeeded.`);
    if (res.detail) state.currentDetail = res.detail;
    await refreshAll();
  } catch (err) {
    setStatus(`Blocked: ${err.message}`);
  }
}

document.getElementById("connectBtn").addEventListener("click", () => {
  state.token = document.getElementById("tokenInput").value.trim();
  sessionStorage.setItem("tbc_workbench_token", state.token);
  refreshAll();
});
document.getElementById("refreshBtn").addEventListener("click", refreshAll);
document.getElementById("approveBtn").addEventListener("click", () => submitDecision("ACCEPT_AND_PUBLISH"));
document.getElementById("overrideBtn").addEventListener("click", () => submitDecision("ACCEPT_AND_PUBLISH", { override: true }));
document.getElementById("reworkBtn").addEventListener("click", () => submitDecision("REJECT_REWORK"));
document.getElementById("amendBtn").addEventListener("click", async () => {
  if (!state.currentDetail) return;
  const actor = document.getElementById("actorInput").value.trim() || "Human Reviewer";
  const amendment = document.getElementById("noteInput").value.trim();
  if (!amendment) {
    setStatus("Enter amendment text in the note input first.");
    return;
  }
  try {
    await api(`/api/tasks/${encodeURIComponent(state.selectedTaskId)}/acceptance`, {
      method: "POST",
      body: JSON.stringify({
        actor,
        amendment,
        expected_status: state.currentDetail.task.status,
        expected_acceptance_version: state.currentDetail.task.acceptance_version,
        expected_latest_artifact_id: state.currentDetail.task.latest_artifact_id,
      }),
    });
    setStatus("Acceptance amended; prior approval invalidated.");
    await refreshAll();
  } catch (err) {
    setStatus(`Blocked: ${err.message}`);
  }
});
document.getElementById("reconcileBtn").addEventListener("click", async () => {
  if (!state.currentDetail) return;
  const actor = document.getElementById("actorInput").value.trim() || "Human Reviewer";
  const note = document.getElementById("noteInput").value.trim();
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(state.selectedTaskId)}/publish/reconcile`, {
      method: "POST",
      body: JSON.stringify({ actor, note, retry_if_unconfirmed: false }),
    });
    setStatus(res.confirmed ? `Reconciled: ${res.published_path}` : "Host receipt not yet confirmed.");
    await refreshAll();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  }
});

initToken();
if (state.token) {
  refreshAll();
}
