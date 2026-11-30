const messagesEl = document.getElementById("messages");
const formEl = document.getElementById("chat-form");
const inputEl = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const modeEl = document.getElementById("mode-select");
const endpointEl = document.getElementById("endpoint-input");
const statusEl = document.getElementById("server-status");
const modelNameEl = document.getElementById("model-name");
const refreshBtn = document.getElementById("refresh-btn");
const saveSbBtn = document.getElementById("save-sb-btn");
const clearBtn = document.getElementById("clear-btn");

let history = [];

function getBaseUrl() {
  return endpointEl.value.trim().replace(/\/+$/, "");
}

function appendMessage(role, text) {
  const box = document.createElement("div");
  box.className = `msg ${role}`;
  const lbl = document.createElement("div");
  lbl.className = "msg-role";
  lbl.textContent = role === "user" ? "You" : "Agent";
  box.appendChild(lbl);
  const body = document.createElement("div");
  body.textContent = text;
  box.appendChild(body);
  messagesEl.appendChild(box);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return box;
}

async function checkServer() {
  const base = getBaseUrl();
  await chrome.storage.local.set({ cramEndpoint: base });
  statusEl.textContent = "Checking...";
  try {
    const res = await fetch(`${base}/v1/models`);
    const data = await res.json();
    const id = data?.data?.[0]?.id || "Local LLM";
    modelNameEl.textContent = id;
    statusEl.textContent = "Online";
  } catch (_) {
    statusEl.textContent = "Offline";
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error("No active tab found.");
  return tab;
}

async function inspectActiveTab() {
  const tab = await getActiveTab();
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => globalThis.__cramAgent.extractPage(60, 4500),
  });
  return { tab, page: result };
}

async function runActionsOnTab(tabId, actions) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (acts) => globalThis.__cramAgent.executeActions(acts),
    args: [actions],
  });
  return result;
}

function parseActionPlan(text) {
  let cleaned = text.trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) cleaned = fence[1].trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}

function renderActionApproval(parentBox, tabId, actions) {
  const card = document.createElement("div");
  card.className = "action-card";
  const heading = document.createElement("strong");
  heading.textContent = `Proposed Actions (${actions.length}):`;
  card.appendChild(heading);

  const list = document.createElement("ul");
  list.className = "action-list";
  for (const a of actions) {
    const li = document.createElement("li");
    li.textContent = JSON.stringify(a);
    list.appendChild(li);
  }
  card.appendChild(list);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "approve-btn";
  btn.textContent = "Approve & Run Actions";
  const resultEl = document.createElement("div");
  resultEl.style.marginTop = "0.35rem";
  resultEl.style.fontSize = "0.78rem";

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      const log = await runActionsOnTab(tabId, actions);
      resultEl.textContent = "Executed:\n" + log.join("\n");
    } catch (err) {
      resultEl.textContent = `Error: ${err.message}`;
      btn.disabled = false;
    }
  });

  card.appendChild(btn);
  card.appendChild(resultEl);
  parentBox.appendChild(card);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

inputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    if (event.isComposing || event.keyCode === 229) return;
    formEl.requestSubmit();
  }
});

refreshBtn.addEventListener("click", () => { checkServer(); });

clearBtn.addEventListener("click", () => {
  history = [];
  messagesEl.innerHTML = "";
});

saveSbBtn.addEventListener("click", async () => {
  saveSbBtn.disabled = true;
  try {
    const { page } = await inspectActiveTab();
    const res = await fetch(`${getBaseUrl()}/api/ingest_page`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: page.title, url: page.url, text: page.text }),
    });
    const data = await res.json();
    appendMessage("assistant", data.ok ? `Saved "${page.title}" to Second Brain (+${data.chunks} local chunks).` : `Save failed: ${data.error}`);
  } catch (err) {
    appendMessage("assistant", `Save failed (requires graft_server on port 8082): ${err.message}`);
  } finally {
    saveSbBtn.disabled = false;
  }
});

formEl.addEventListener("submit", async (event) => {
  event.preventDefault();
  const userText = inputEl.value.trim();
  if (!userText || sendBtn.disabled) return;

  inputEl.value = "";
  appendMessage("user", userText);
  sendBtn.disabled = true;
  const pending = appendMessage("assistant", "Reading page & thinking...");

  try {
    const { tab, page } = await inspectActiveTab();
    const mode = modeEl.value;
    const base = getBaseUrl();

    let messages;
    if (mode === "act") {
      const controlsSummary = page.controls
        .map((c) => {
          const opts = c.options ? ` options=${JSON.stringify(c.options)}` : "";
          const chk = typeof c.checked === "boolean" ? ` checked=${c.checked}` : "";
          return `[${c.id}] ${c.type} "${c.label}"${chk}${opts}`;
        })
        .join("\n");

      const sysPrompt =
        "You are a browser form/workflow automation agent. " +
        "Given the page controls below, return ONLY a JSON array of actions to fulfill the user's request.\n" +
        'Valid action objects: {"action":"click","id":0}, {"action":"type","id":1,"value":"text"}, ' +
        '{"action":"select","id":2,"value":"Option"}, {"action":"scroll","direction":"down"}.\n' +
        "Return ONLY valid JSON array, no prose.";

      messages = [
        { role: "system", content: sysPrompt },
        {
          role: "user",
          content: `Page: ${page.title} (${page.url})\n\nControls:\n${controlsSummary}\n\nGoal: ${userText}`,
        },
      ];
    } else {
      const pageContext = `Active Page: ${page.title} (${page.url})\n\nPage Excerpt:\n${page.text}`;
      messages = [
        { role: "system", content: `Answer concisely using the active web page when relevant.\n\n${pageContext}` },
        ...history.slice(-6),
        { role: "user", content: userText },
      ];
    }

    const res = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages,
        max_tokens: 512,
        temperature: mode === "act" ? 0.1 : 0.3,
      }),
    });
    const data = await res.json();
    const reply = data?.choices?.[0]?.message?.content || data?.error || "(empty response)";
    pending.remove();

    const msgBox = appendMessage("assistant", reply);
    if (mode === "act") {
      const plan = parseActionPlan(reply);
      if (plan && plan.length > 0) {
        renderActionApproval(msgBox, tab.id, plan);
      }
    } else {
      history.push({ role: "user", content: userText }, { role: "assistant", content: reply });
    }
  } catch (err) {
    pending.remove();
    appendMessage("assistant", `Error: ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    inputEl.focus();
  }
});

(async () => {
  const { cramEndpoint } = await chrome.storage.local.get("cramEndpoint");
  if (cramEndpoint) endpointEl.value = cramEndpoint;
  await checkServer();
})();
