/* ─── Providers & Models ─── */
const PROVIDER_LABELS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google",
  google: "Google",
  deepseek: "DeepSeek",
  llama: "Llama",
  mock: "Mock",
};

let providers = {
  openai: {
    label: "OpenAI",
    models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1-mini", "gpt-4-turbo"],
    caps: ["vision", "files", "tts", "stt", "imggen"],
  },
  anthropic: {
    label: "Anthropic",
    models: [
      "claude-3-5-sonnet-20241022",
      "claude-3-opus-20240229",
      "claude-3-haiku-20240307",
    ],
    caps: ["vision", "files"],
  },
  google: {
    label: "Google",
    models: ["gemini-1.5-pro", "gemini-1.5-flash", "gemini-pro"],
    caps: ["vision", "files"],
  },
};

const CAP_ICONS = {
  vision: { label: "Vision", color: "#a78bfa" },
  files: { label: "Files", color: "#34d399" },
  tts: { label: "TTS", color: "#f59e0b" },
  stt: { label: "STT", color: "#60a5fa" },
  imggen: { label: "ImgGen", color: "#f472b6" },
};

/* ─── State ─── */
let conversations = JSON.parse(localStorage.getItem("ailab_convs") || "[]");
let activeId = conversations[0]?.id || null;
let streaming = true;
let attachments = [];

/* ─── Helpers ─── */
const $ = (id) => document.getElementById(id);
const save = () =>
  localStorage.setItem("ailab_convs", JSON.stringify(conversations));

function getConv() {
  return conversations.find((c) => c.id === activeId);
}

function createConv() {
  const id = Date.now().toString();
  conversations.unshift({ id, title: "New Conversation", messages: [] });
  activeId = id;
  save();
  renderSidebar();
  renderMessages();
}

/* ─── Sidebar ─── */
function renderSidebar() {
  const list = $("convList");
  list.innerHTML = "";
  conversations.forEach((c) => {
    const el = document.createElement("div");
    el.className = "conv-item" + (c.id === activeId ? " active" : "");
    el.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <span title="${c.title}">${c.title}</span>`;
    el.onclick = () => {
      activeId = c.id;
      renderSidebar();
      renderMessages();
    };
    list.appendChild(el);
  });
}

/* ─── Provider / Model selects ─── */
function buildProviderSelect() {
  const sel = $("providerSelect");
  sel.innerHTML = "";
  Object.entries(providers).forEach(([k, v]) => {
    sel.innerHTML += `<option value="${k}">${v.label}</option>`;
  });
  if (providers.openai) sel.value = "openai";
  sel.onchange = buildModelSelect;
  buildModelSelect();
}

function buildModelSelect() {
  const prov = $("providerSelect").value;
  const sel = $("modelSelect");
  sel.innerHTML = (providers[prov]?.models || [])
    .map((m) => `<option value="${m}">${m}</option>`)
    .join("");
  buildCaps();
}

function buildCaps() {
  const prov = $("providerSelect").value;
  const wrap = $("capabilitiesWrap");
  wrap.innerHTML = "";
  (providers[prov]?.caps || []).forEach((c) => {
    const info = CAP_ICONS[c];
    if (!info) return;
    const pill = document.createElement("span");
    pill.className = "cap-pill";
    pill.textContent = info.label;
    pill.style.borderColor = info.color + "55";
    pill.style.color = info.color;
    wrap.appendChild(pill);
  });
}

/* ─── Streaming toggle ─── */
$("streamPill").onclick = function () {
  streaming = !streaming;
  this.classList.toggle("on", streaming);
};

/* ─── Tab nav ─── */
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.onclick = () => {
    document
      .querySelectorAll(".tab-btn")
      .forEach((b) => b.classList.remove("active"));
    document
      .querySelectorAll(".panel")
      .forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $("panel-" + btn.dataset.tab).classList.add("active");
  };
});

/* ─── Sidebar toggle ─── */
$("sidebarToggle").onclick = () => {
  $("sidebar").classList.toggle("collapsed");
};

/* ─── Messages ─── */
function renderMessages() {
  const area = $("messages");
  const conv = getConv();
  if (!conv || conv.messages.length === 0) {
    area.innerHTML = `
        <div class="welcome-state" id="welcomeState">
          <div class="welcome-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
            </svg>
          </div>
          <h2>What can I help you with?</h2>
          <p>Ask me anything — I support vision, files, streaming responses, and multiple AI providers.</p>
          <div class="suggestion-chips">
            <div class="chip" data-prompt="Explain how neural networks work">Neural networks</div>
            <div class="chip" data-prompt="Write a Python function to sort a list">Sort in Python</div>
            <div class="chip" data-prompt="What are the best practices for REST APIs?">REST API tips</div>
            <div class="chip" data-prompt="Explain async/await in JavaScript">Async/Await JS</div>
          </div>
        </div>`;
    attachChipListeners();
    return;
  }
  area.innerHTML = conv.messages.map(renderBubble).join("");
  area.scrollTop = area.scrollHeight;
}

function renderBubble(msg) {
  const isUser = msg.role === "user";
  const initials = isUser ? "U" : "AI";
  return `
      <div class="msg-row ${isUser ? "user" : "ai"}">
        <div class="avatar ${isUser ? "user" : "ai"}">${initials}</div>
        <div class="bubble">${formatMessageContent(msg.content)}</div>
      </div>`;
}

function appendBubble(role, content) {
  const ws = document.getElementById("welcomeState");
  if (ws) ws.remove();
  const area = $("messages");
  const div = document.createElement("div");
  div.className = `msg-row ${role}`;
  div.innerHTML = `
      <div class="avatar ${role}">${role === "user" ? "U" : "AI"}</div>
      <div class="bubble" id="bubble-${Date.now()}">${formatMessageContent(
        content,
      )}</div>`;
  area.appendChild(div);
  area.scrollTop = area.scrollHeight;
  return div.querySelector(".bubble");
}

function appendTyping() {
  const ws = document.getElementById("welcomeState");
  if (ws) ws.remove();
  const area = $("messages");
  const div = document.createElement("div");
  div.className = "msg-row ai";
  div.id = "typing-row";
  div.innerHTML = `
      <div class="avatar ai">AI</div>
      <div class="bubble">
        <div class="typing-indicator"><span></span><span></span><span></span></div>
      </div>`;
  area.appendChild(div);
  area.scrollTop = area.scrollHeight;
  return div;
}

/* ─── Chip listeners ─── */
function attachChipListeners() {
  document.querySelectorAll(".chip").forEach((chip) => {
    chip.onclick = () => {
      $("msgInput").value = chip.dataset.prompt;
      sendMessage();
    };
  });
}

/* ─── Attachments ─── */
$("attachImageBtn").onclick = () => $("imageInput").click();
$("attachFileBtn").onclick = () => $("fileInput").click();

$("imageInput").onchange = function () {
  Array.from(this.files).forEach((f) =>
    attachments.push({ type: "image", file: f, name: f.name }),
  );
  renderAttachRow();
  this.value = "";
};
$("fileInput").onchange = function () {
  Array.from(this.files).forEach((f) =>
    attachments.push({ type: "file", file: f, name: f.name }),
  );
  renderAttachRow();
  this.value = "";
};

function renderAttachRow() {
  const row = $("attachRow");
  row.innerHTML = attachments
    .map(
      (a, i) => `
      <div class="attach-pill">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          ${
            a.type === "image"
              ? '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'
              : '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>'
          }
        </svg>
        ${a.name}
        <button onclick="removeAttach(${i})">×</button>
      </div>`,
    )
    .join("");
}

window.removeAttach = function (i) {
  attachments.splice(i, 1);
  renderAttachRow();
};

/* ─── Auto-resize textarea ─── */
const ta = $("msgInput");
ta.addEventListener("input", function () {
  this.style.height = "auto";
  this.style.height = Math.min(this.scrollHeight, 160) + "px";
});
ta.addEventListener("keydown", function (e) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

$("sendBtn").onclick = sendMessage;
$("newChatBtn").onclick = createConv;

/* ─── Send ─── */
async function sendMessage() {
  const text = ta.value.trim();
  if (!text && attachments.length === 0) return;
  if (!activeId) createConv();

  const conv = getConv();
  const attachSuffix = attachments.length
    ? ` [+${attachments.length} attachment(s)]`
    : "";
  conv.messages.push({ role: "user", content: text });
  if (conv.messages.length === 1)
    conv.title = text.slice(0, 36) || "New Conversation";
  save();
  renderSidebar();

  appendBubble("user", text + attachSuffix);
  const attachmentsPayload = await buildAttachmentPayload(attachments);
  attachments = [];
  renderAttachRow();
  ta.value = "";
  ta.style.height = "auto";
  $("sendBtn").disabled = true;

  const typingRow = appendTyping();

  const payload = {
    provider: $("providerSelect").value,
    model: $("modelSelect").value,
    messages: conv.messages,
    attachments: attachmentsPayload,
  };

  try {
    typingRow.remove();
    const bubble = appendBubble("ai", "");
    let reply = "";

    if (streaming) {
      try {
        reply = await fetchChatStream(payload, (delta, full) => {
          bubble.innerHTML = formatMessageContent(full);
          $("messages").scrollTop = $("messages").scrollHeight;
        });
      } catch (streamError) {
        reply = await fetchChat(payload);
        const note = streamError?.message
          ? `\n\n[Stream fallback: ${streamError.message}]`
          : "";
        bubble.innerHTML = formatMessageContent(reply + note);
      }
    } else {
      reply = await fetchChat(payload);
      bubble.innerHTML = formatMessageContent(reply);
    }

    conv.messages.push({ role: "assistant", content: reply });
    save();
  } catch (error) {
    const fallback = error?.message || "Chat request failed.";
    appendBubble("ai", `⚠️ ${fallback}`);
  } finally {
    $("sendBtn").disabled = false;
  }
}

function formatMessageContent(text) {
  return String(text || "")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

async function fileToDataUrl(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

async function buildAttachmentPayload(list) {
  if (!list.length) {
    return { imageDataUrls: [], files: [] };
  }

  const imageDataUrls = await Promise.all(
    list
      .filter((item) => item.type === "image")
      .map((item) => fileToDataUrl(item.file)),
  );

  const files = await Promise.all(
    list
      .filter((item) => item.type === "file")
      .map(async (item) => ({
        name: item.name,
        text: await item.file.text(),
      })),
  );

  return {
    imageDataUrls: imageDataUrls.filter(Boolean),
    files: files.filter((file) => file.text),
  };
}

async function fetchChat(payload) {
  const response = await fetch("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.details || data?.error || "Chat request failed.");
  }

  return data?.content || "";
}

async function fetchChatStream(payload, onDelta) {
  const response = await fetch("/chat-stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.details || data?.error || "Stream request failed.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    parts.forEach((part) => {
      const lines = part
        .split("\n")
        .filter((line) => line.startsWith("data: "));
      lines.forEach((line) => {
        const payload = JSON.parse(line.slice(6));
        if (payload.type === "delta") {
          full += payload.delta;
          onDelta?.(payload.delta, full);
        }
        if (payload.type === "error") {
          throw new Error(payload.error || "Stream failed.");
        }
      });
    });
  }

  return full;
}

/* ─── Tools ─── */
$("imgGenBtn").onclick = async () => {
  const p = $("imagePrompt").value.trim();
  if (!p) return;

  const img = $("generatedImage");
  img.classList.remove("visible");

  try {
    const response = await fetch("/generate-image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: p, size: "1024x1024" }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        data?.details || data?.error || "Image generation failed.",
      );
    }

    const source = data?.imageDataUrl || data?.imageUrl;
    if (!source) {
      throw new Error("Image API returned no image data.");
    }

    img.src = source;
    img.classList.add("visible");
  } catch (error) {
    alert(error?.message || "Image generation failed.");
  }
};

$("ttsBtn").onclick = async () => {
  const text = $("ttsText").value.trim();
  if (!text) return;

  const audio = $("ttsAudio");
  audio.removeAttribute("src");

  try {
    const response = await fetch("/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.details || data?.error || "TTS failed.");
    }

    if (!data?.audioDataUrl) {
      throw new Error("TTS returned no audio data.");
    }

    audio.src = data.audioDataUrl;
    audio.play().catch(() => null);
  } catch (error) {
    alert(error?.message || "TTS failed.");
  }
};

$("sttPickBtn").onclick = () => $("sttAudioFile").click();
$("sttAudioFile").onchange = function () {
  if (this.files[0]) $("sttFileName").textContent = "📎 " + this.files[0].name;
};
$("sttBtn").onclick = () => {
  const out = $("sttOutput");
  out.textContent =
    "[ Transcription would appear here — connect your /api/stt endpoint ]";
  out.classList.add("visible");
};

/* ─── Browser ─── */
$("analyzeBtn").onclick = async () => {
  const url = $("urlInput").value.trim();
  if (!url) return;

  const out = $("analyzeOut");
  out.textContent = "Analyzing...";
  out.classList.add("visible");

  try {
    const response = await fetch("/browser-analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.details || data?.error || "Analyze failed.");
    }

    const menu = (data?.menu || []).map((item) => `• ${item}`).join("\n");
    const sections = (data?.sections || [])
      .map((item) => `• ${item}`)
      .join("\n");
    const screenshot = data?.screenshot
      ? `\n\nScreenshot: ${data.screenshot}`
      : "";

    out.textContent = `URL: ${data?.url || url}\n\nMenu\n${menu || "(none)"}\n\nSections\n${sections || "(none)"}${screenshot}`;
  } catch (error) {
    out.textContent = error?.message || "Analyze failed.";
  }
};

async function loadModelCatalog() {
  try {
    const response = await fetch("/models");
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data?.models)) return;

    const grouped = {};
    data.models.forEach((item) => {
      if (!item?.provider || !item?.id) return;
      if (!grouped[item.provider]) {
        grouped[item.provider] = {
          label: PROVIDER_LABELS[item.provider] || item.provider,
          models: [],
          caps: [],
        };
      }

      if (!grouped[item.provider].models.includes(item.id)) {
        grouped[item.provider].models.push(item.id);
      }

      (item.capabilities || []).forEach((cap) => {
        if (!grouped[item.provider].caps.includes(cap)) {
          grouped[item.provider].caps.push(cap);
        }
      });
    });

    if (Object.keys(grouped).length) {
      providers = grouped;
    }
  } catch (error) {
    // Keep fallback provider list if model catalog fails.
  }
}

/* ─── Init ─── */
(async function init() {
  await loadModelCatalog();
  buildProviderSelect();
  if (conversations.length === 0) createConv();
  else {
    renderSidebar();
    renderMessages();
  }
})();
