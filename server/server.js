const path = require("path");
const fs = require("fs");
const express = require("express");
const dotenv = require("dotenv");
const multer = require("multer");
const OpenAI = require("openai");
const { chromium } = require("playwright");

dotenv.config();

const app = express();
const upload = multer({ limits: { fileSize: 15 * 1024 * 1024 } });
const PORT = process.env.PORT || 3000;
const SCREENSHOTS_DIR = path.join(__dirname, "..", "screenshots");

if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

const MODEL_CATALOG = [
  {
    id: "gpt-4o-mini",
    provider: "openai",
    label: "GPT-4o Mini",
    capabilities: ["chat", "vision", "files", "stream"],
  },
  {
    id: "gpt-4.1-mini",
    provider: "openai",
    label: "GPT-4.1 Mini",
    capabilities: ["chat", "vision", "files", "stream"],
  },
  {
    id: "gemini-2.0-flash-lite",
    provider: "google",
    label: "Gemini 2.0 Flash Lite",
    capabilities: ["chat", "vision", "files"],
  },
  {
    id: "claude-3-5-sonnet-latest",
    provider: "anthropic",
    label: "Claude 3.5 Sonnet",
    capabilities: ["chat", "vision", "files"],
  },
  {
    id: "deepseek-chat",
    provider: "deepseek",
    label: "DeepSeek Chat",
    capabilities: ["chat", "stream"],
  },
  {
    id: "meta-llama/llama-3.3-70b-instruct",
    provider: "llama",
    label: "Llama 3.3 70B Instruct (OpenRouter)",
    capabilities: ["chat", "stream"],
  },
  {
    id: "gpt-image-1",
    provider: "openai",
    label: "GPT Image 1",
    capabilities: ["image_generation"],
  },
  {
    id: "gpt-image-1-mini",
    provider: "openai",
    label: "GPT Image 1 Mini",
    capabilities: ["image_generation"],
  },
  {
    id: "gpt-4o-mini-tts",
    provider: "openai",
    label: "GPT-4o Mini TTS",
    capabilities: ["tts"],
  },
  {
    id: "gpt-4o-mini-transcribe",
    provider: "openai",
    label: "GPT-4o Mini Transcribe",
    capabilities: ["stt"],
  },
  {
    id: "mock-local",
    provider: "mock",
    label: "Mock Local (Free Test)",
    capabilities: ["chat", "stream", "vision", "files"],
  },
];

app.use(express.json({ limit: "25mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return [];

  return messages
    .filter(
      (m) =>
        m &&
        typeof m === "object" &&
        (m.role === "user" || m.role === "assistant" || m.role === "system") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0,
    )
    .map((m) => ({
      role: m.role,
      content: m.content.trim(),
    }));
}

function sanitizeAttachments(attachments) {
  const safe = {
    imageDataUrls: [],
    files: [],
  };

  if (!attachments || typeof attachments !== "object") return safe;

  if (Array.isArray(attachments.imageDataUrls)) {
    safe.imageDataUrls = attachments.imageDataUrls
      .filter(
        (item) => typeof item === "string" && item.startsWith("data:image/"),
      )
      .slice(0, 3);
  }

  if (Array.isArray(attachments.files)) {
    safe.files = attachments.files
      .filter(
        (file) =>
          file &&
          typeof file.name === "string" &&
          typeof file.text === "string",
      )
      .slice(0, 3)
      .map((file) => ({
        name: file.name.slice(0, 120),
        text: file.text.slice(0, 12000),
      }));
  }

  return safe;
}

function normalizeUrl(inputUrl) {
  if (typeof inputUrl !== "string") return null;
  const trimmed = inputUrl.trim();
  if (!trimmed) return null;

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    return parsed.toString();
  } catch (error) {
    return null;
  }
}

function resolveProvider(inputProvider) {
  const provider = (
    inputProvider ||
    process.env.CHAT_PROVIDER ||
    "openai"
  ).toLowerCase();
  const allowed = [
    "openai",
    "google",
    "anthropic",
    "deepseek",
    "llama",
    "mock",
  ];
  return allowed.includes(provider) ? provider : "openai";
}

function modelForProvider(provider, requestedModel) {
  const requested =
    typeof requestedModel === "string" ? requestedModel.trim() : "";
  const inCatalog = MODEL_CATALOG.find(
    (item) => item.provider === provider && item.id === requested,
  );
  if (inCatalog) return inCatalog.id;
  if (provider === "openai" && requested) return requested;

  const defaults = {
    openai: "gpt-4o-mini",
    google: process.env.GEMINI_MODEL || "gemini-2.0-flash-lite",
    anthropic: process.env.ANTHROPIC_MODEL || "claude-3-5-sonnet-latest",
    deepseek: process.env.DEEPSEEK_MODEL || "deepseek-chat",
    llama: process.env.LLAMA_MODEL || "meta-llama/llama-3.3-70b-instruct",
    mock: "mock-local",
  };

  return defaults[provider];
}

function appendFileContext(messageText, files) {
  if (!files.length) return messageText;

  const blocks = files
    .map((f) => `Attached file: ${f.name}\n${f.text}`)
    .join("\n\n-----\n\n");

  return `${messageText}\n\n${blocks}`;
}

function parseDataUrl(dataUrl) {
  const match = /^data:(.+);base64,(.+)$/.exec(dataUrl || "");
  if (!match) return null;
  return {
    mime: match[1],
    base64: match[2],
  };
}

function buildOpenAIMessages(messages, attachments) {
  const result = messages.map((m) => ({ role: m.role, content: m.content }));
  if (!result.length) return result;

  const lastIdx = [...result]
    .map((m, i) => ({ role: m.role, i }))
    .reverse()
    .find((m) => m.role === "user")?.i;

  if (lastIdx === undefined) return result;

  const fileEnriched = appendFileContext(
    result[lastIdx].content,
    attachments.files,
  );

  if (!attachments.imageDataUrls.length) {
    result[lastIdx].content = fileEnriched;
    return result;
  }

  result[lastIdx].content = [
    { type: "text", text: fileEnriched },
    ...attachments.imageDataUrls.map((url) => ({
      type: "image_url",
      image_url: { url },
    })),
  ];

  return result;
}

function buildGeminiContents(messages, attachments) {
  if (!messages.length) return [];

  const lastUserIndex = [...messages]
    .map((m, i) => ({ role: m.role, i }))
    .reverse()
    .find((item) => item.role === "user")?.i;

  return messages
    .filter((m) => m.role !== "system")
    .map((m, index) => {
      const parts = [];
      let text = m.content;

      if (index === lastUserIndex) {
        text = appendFileContext(text, attachments.files);
      }

      parts.push({ text });

      if (index === lastUserIndex && attachments.imageDataUrls.length) {
        attachments.imageDataUrls.forEach((img) => {
          const parsed = parseDataUrl(img);
          if (parsed) {
            parts.push({
              inline_data: {
                mime_type: parsed.mime,
                data: parsed.base64,
              },
            });
          }
        });
      }

      return {
        role: m.role === "assistant" ? "model" : "user",
        parts,
      };
    });
}

function buildAnthropicMessages(messages, attachments) {
  const transformed = [];
  const lastUserIndex = [...messages]
    .map((m, i) => ({ role: m.role, i }))
    .reverse()
    .find((item) => item.role === "user")?.i;

  messages.forEach((m, index) => {
    if (m.role === "system") return;

    const content = [];
    let text = m.content;

    if (index === lastUserIndex) {
      text = appendFileContext(text, attachments.files);
    }

    content.push({ type: "text", text });

    if (m.role === "user" && index === lastUserIndex) {
      attachments.imageDataUrls.forEach((img) => {
        const parsed = parseDataUrl(img);
        if (parsed) {
          content.push({
            type: "image",
            source: {
              type: "base64",
              media_type: parsed.mime,
              data: parsed.base64,
            },
          });
        }
      });
    }

    transformed.push({
      role: m.role === "assistant" ? "assistant" : "user",
      content,
    });
  });

  return transformed;
}

function getMockReply(messages, attachments, model) {
  const lastUserMessage =
    [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const preview =
    lastUserMessage.length > 180
      ? `${lastUserMessage.slice(0, 180)}...`
      : lastUserMessage;

  return [
    `Mock response from ${model}.`,
    `You said: "${preview || "(empty)"}"`,
    `Image attachments: ${attachments.imageDataUrls.length}`,
    `File attachments: ${attachments.files.length}`,
    "This is a free local test mode for bonus features.",
  ].join("\n");
}

async function getOpenAIReply(messages, model, attachments) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("Missing OPENAI_API_KEY. Add it to your .env file.");
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const completion = await openai.chat.completions.create({
    model,
    messages: buildOpenAIMessages(messages, attachments),
    temperature: 0.7,
  });

  const assistantMessage = completion.choices?.[0]?.message?.content?.trim();
  if (!assistantMessage) {
    throw new Error("OpenAI returned an empty response.");
  }

  return assistantMessage;
}

async function getGeminiReply(messages, model, attachments) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("Missing GEMINI_API_KEY. Add it to your .env file.");
  }

  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;

  const systemParts = messages
    .filter((m) => m.role === "system")
    .map((m) => ({ text: m.content }));

  const requestBody = {
    contents: buildGeminiContents(messages, attachments),
    generationConfig: { temperature: 0.7 },
  };

  if (systemParts.length) {
    requestBody.systemInstruction = { parts: systemParts };
  }

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiError =
      data?.error?.message ||
      data?.error?.status ||
      `Gemini request failed with status ${response.status}`;
    throw new Error(apiError);
  }

  const assistantMessage =
    data?.candidates?.[0]?.content?.parts
      ?.map((p) => p?.text || "")
      .join("")
      .trim() || "";

  if (!assistantMessage) {
    throw new Error("Gemini returned an empty response.");
  }

  return assistantMessage;
}

async function getAnthropicReply(messages, model, attachments) {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("Missing ANTHROPIC_API_KEY. Add it to your .env file.");
  }

  const systemText = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1000,
      temperature: 0.7,
      system: systemText || undefined,
      messages: buildAnthropicMessages(messages, attachments),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiError =
      data?.error?.message ||
      data?.error?.type ||
      `Anthropic request failed with status ${response.status}`;
    throw new Error(apiError);
  }

  const assistantMessage = (data?.content || [])
    .filter((item) => item?.type === "text")
    .map((item) => item?.text || "")
    .join("\n")
    .trim();

  if (!assistantMessage) {
    throw new Error("Anthropic returned an empty response.");
  }

  return assistantMessage;
}

async function getDeepSeekReply(messages, model, attachments) {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error("Missing DEEPSEEK_API_KEY. Add it to your .env file.");
  }

  const formatted = messages.map((m) => ({ role: m.role, content: m.content }));
  const lastUser = [...formatted]
    .map((m, i) => ({ role: m.role, i }))
    .reverse()
    .find((x) => x.role === "user")?.i;

  if (lastUser !== undefined) {
    formatted[lastUser].content = appendFileContext(
      formatted[lastUser].content,
      attachments.files,
    );
  }

  if (attachments.imageDataUrls.length) {
    const note = `\n\n[Note: ${attachments.imageDataUrls.length} image(s) attached, but this model is text-only in this demo.]`;
    if (lastUser !== undefined) {
      formatted[lastUser].content += note;
    }
  }

  const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: formatted,
      temperature: 0.7,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiError =
      data?.error?.message ||
      `DeepSeek request failed with status ${response.status}`;
    throw new Error(apiError);
  }

  const assistantMessage = data?.choices?.[0]?.message?.content?.trim();
  if (!assistantMessage) {
    throw new Error("DeepSeek returned an empty response.");
  }

  return assistantMessage;
}

async function getLlamaReply(messages, model, attachments) {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("Missing OPENROUTER_API_KEY. Add it to your .env file.");
  }

  const formatted = messages.map((m) => ({ role: m.role, content: m.content }));
  const lastUser = [...formatted]
    .map((m, i) => ({ role: m.role, i }))
    .reverse()
    .find((x) => x.role === "user")?.i;

  if (lastUser !== undefined) {
    formatted[lastUser].content = appendFileContext(
      formatted[lastUser].content,
      attachments.files,
    );

    if (attachments.imageDataUrls.length) {
      formatted[lastUser].content +=
        `\n\n[Note: ${attachments.imageDataUrls.length} image(s) attached.]`;
    }
  }

  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        messages: formatted,
        temperature: 0.7,
      }),
    },
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiError =
      data?.error?.message ||
      `Llama request failed with status ${response.status}`;
    throw new Error(apiError);
  }

  const assistantMessage = data?.choices?.[0]?.message?.content?.trim();
  if (!assistantMessage) {
    throw new Error("Llama provider returned an empty response.");
  }

  return assistantMessage;
}

async function generateChatReply(messages, provider, model, attachments) {
  switch (provider) {
    case "google":
      return getGeminiReply(messages, model, attachments);
    case "anthropic":
      return getAnthropicReply(messages, model, attachments);
    case "deepseek":
      return getDeepSeekReply(messages, model, attachments);
    case "llama":
      return getLlamaReply(messages, model, attachments);
    case "mock":
      return getMockReply(messages, attachments, model);
    case "openai":
    default:
      return getOpenAIReply(messages, model, attachments);
  }
}

function sendSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function streamOpenAIReply(res, messages, model, attachments) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("Missing OPENAI_API_KEY. Add it to your .env file.");
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const stream = await openai.chat.completions.create({
    model,
    messages: buildOpenAIMessages(messages, attachments),
    temperature: 0.7,
    stream: true,
  });

  for await (const chunk of stream) {
    const delta = chunk?.choices?.[0]?.delta?.content;
    if (delta) {
      sendSse(res, { type: "delta", delta });
    }
  }

  sendSse(res, { type: "done" });
  res.end();
}

async function acceptCookieBanners(page) {
  const cookieWords = [
    "accept",
    "accept all",
    "ok",
    "i agree",
    "agree",
    "allow all",
    "موافق",
    "قبول",
  ];

  try {
    const clickableCandidates = page.locator(
      "button, [role='button'], input[type='button'], input[type='submit'], a",
    );
    const count = Math.min(await clickableCandidates.count(), 120);

    for (let i = 0; i < count; i += 1) {
      const node = clickableCandidates.nth(i);
      const textRaw = (await node.innerText().catch(() => "")) || "";
      const valueRaw = (await node.getAttribute("value").catch(() => "")) || "";
      const label = `${textRaw} ${valueRaw}`.trim().toLowerCase();

      if (!label) continue;
      if (!cookieWords.some((word) => label.includes(word))) continue;

      const visible = await node.isVisible().catch(() => false);
      if (!visible) continue;

      await node.click({ timeout: 1500 }).catch(() => null);
      await page.waitForTimeout(300);
      break;
    }
  } catch (error) {
    // Ignore cookie handling failures.
  }
}

app.get("/models", (req, res) => {
  res.json({ models: MODEL_CATALOG });
});

app.post("/chat", async (req, res) => {
  try {
    const messages = sanitizeMessages(req.body?.messages);
    if (!messages.length) {
      return res.status(400).json({
        error:
          "messages array is required and must include at least one message.",
      });
    }

    const provider = resolveProvider(req.body?.provider);
    const model = modelForProvider(provider, req.body?.model);
    const attachments = sanitizeAttachments(req.body?.attachments);

    const content = await generateChatReply(
      messages,
      provider,
      model,
      attachments,
    );

    return res.json({ role: "assistant", content, provider, model });
  } catch (error) {
    return res.status(500).json({
      error: "Chat request failed.",
      details: error?.message || "Unknown server error",
    });
  }
});

app.post("/chat-stream", async (req, res) => {
  const messages = sanitizeMessages(req.body?.messages);
  if (!messages.length) {
    return res.status(400).json({
      error:
        "messages array is required and must include at least one message.",
    });
  }

  const provider = resolveProvider(req.body?.provider);
  const model = modelForProvider(provider, req.body?.model);
  const attachments = sanitizeAttachments(req.body?.attachments);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  try {
    if (provider === "openai") {
      await streamOpenAIReply(res, messages, model, attachments);
      return;
    }

    const content = await generateChatReply(
      messages,
      provider,
      model,
      attachments,
    );
    sendSse(res, { type: "delta", delta: content });
    sendSse(res, { type: "done" });
    res.end();
  } catch (error) {
    sendSse(res, {
      type: "error",
      error: error?.message || "Stream failed",
    });
    res.end();
  }
});

app.post("/generate-image", async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(500).json({
        error: "Missing OPENAI_API_KEY. Add it to your .env file.",
      });
    }

    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) {
      return res.status(400).json({ error: "prompt is required." });
    }

    const requestedModel = String(
      req.body?.model || process.env.OPENAI_IMAGE_MODEL || "gpt-image-1-mini",
    );
    const size = String(req.body?.size || "1024x1024");

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const fallbackModels = [
      "gpt-image-1-mini",
      "gpt-image-1",
      "dall-e-3",
      "dall-e-2",
    ];
    const candidates = [requestedModel, ...fallbackModels].filter(
      (item, index, arr) => item && arr.indexOf(item) === index,
    );

    let image = null;
    let usedModel = null;
    let lastError = null;

    for (const candidate of candidates) {
      try {
        image = await openai.images.generate({
          model: candidate,
          prompt,
          size,
        });
        usedModel = candidate;
        break;
      } catch (error) {
        const status = error?.status || error?.response?.status;
        const message = error?.message || "";
        lastError = error;

        if (
          status === 403 ||
          status === 404 ||
          /does not have access/i.test(message) ||
          /model/i.test(message)
        ) {
          continue;
        }

        throw error;
      }
    }

    if (!image) {
      throw lastError || new Error("Image generation failed.");
    }

    const b64 = image.data?.[0]?.b64_json;
    const imageUrl = image.data?.[0]?.url;

    if (!b64 && !imageUrl) {
      return res
        .status(502)
        .json({ error: "Image API returned no image data." });
    }

    return res.json({
      model: usedModel,
      imageDataUrl: b64 ? `data:image/png;base64,${b64}` : null,
      imageUrl: imageUrl || null,
    });
  } catch (error) {
    return res.status(500).json({
      error: "Image generation failed.",
      details: error?.message || "Unknown server error",
    });
  }
});

app.post("/tts", async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(500).json({
        error: "Missing OPENAI_API_KEY. Add it to your .env file.",
      });
    }

    const text = String(req.body?.text || "").trim();
    if (!text) {
      return res.status(400).json({ error: "text is required." });
    }

    const model = String(req.body?.model || "gpt-4o-mini-tts");
    const voice = String(req.body?.voice || "alloy");

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const speech = await openai.audio.speech.create({
      model,
      voice,
      input: text,
      format: "mp3",
    });

    const buffer = Buffer.from(await speech.arrayBuffer());

    return res.json({
      model,
      voice,
      audioDataUrl: `data:audio/mpeg;base64,${buffer.toString("base64")}`,
    });
  } catch (error) {
    return res.status(500).json({
      error: "TTS failed.",
      details: error?.message || "Unknown server error",
    });
  }
});

app.post("/stt", upload.single("audio"), async (req, res) => {
  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(500).json({
        error: "Missing OPENAI_API_KEY. Add it to your .env file.",
      });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: "audio file is required." });
    }

    const model = String(req.body?.model || "gpt-4o-mini-transcribe");

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const blob = new Blob([req.file.buffer], {
      type: req.file.mimetype || "audio/mpeg",
    });

    const transcript = await openai.audio.transcriptions.create({
      model,
      file: blob,
      filename: req.file.originalname || "audio.mp3",
    });

    return res.json({
      model,
      text: transcript?.text || "",
    });
  } catch (error) {
    return res.status(500).json({
      error: "STT failed.",
      details: error?.message || "Unknown server error",
    });
  }
});

app.post("/browser-analyze", async (req, res) => {
  let browser;

  try {
    const normalizedUrl = normalizeUrl(req.body?.url);
    if (!normalizedUrl) {
      return res.status(400).json({ error: "Please provide a valid URL." });
    }

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    await page.goto(normalizedUrl, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });

    await acceptCookieBanners(page);
    await page
      .waitForLoadState("networkidle", { timeout: 10000 })
      .catch(() => null);

    const safeTimestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const screenshotFileName = `screenshot-${safeTimestamp}.png`;
    const screenshotPath = path.join(SCREENSHOTS_DIR, screenshotFileName);

    await page.screenshot({ path: screenshotPath, fullPage: true });

    const menu = await page.evaluate(() => {
      const selectors = [
        "header nav a",
        "nav a",
        "header a",
        "[role='navigation'] a",
        "header li",
      ];

      const links = new Set();

      for (const selector of selectors) {
        document.querySelectorAll(selector).forEach((el) => {
          const text = (el.textContent || "").trim().replace(/\s+/g, " ");
          if (text && text.length <= 60) links.add(text);
        });

        if (links.size >= 12) break;
      }

      return Array.from(links).slice(0, 12);
    });

    const sections = await page.evaluate(() => {
      const sectionLike = Array.from(
        document.querySelectorAll(
          "main section, section, article, [role='region'], header, footer",
        ),
      );

      const isVisible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          style.opacity !== "0"
        );
      };

      const labelFromEl = (el) => {
        const ariaLabel = el.getAttribute("aria-label");
        if (ariaLabel) return ariaLabel.trim();

        const heading = el.querySelector("h1, h2, h3, h4");
        if (heading && heading.textContent) {
          return heading.textContent.trim().replace(/\s+/g, " ");
        }

        const id = el.getAttribute("id");
        if (id) return id.replace(/[-_]+/g, " ").trim();

        const className = (el.getAttribute("class") || "")
          .split(/\s+/)
          .filter(Boolean)
          .find((name) => !/^container|row|col|section$/i.test(name));

        if (className) return className.replace(/[-_]+/g, " ").trim();

        return el.tagName.toLowerCase();
      };

      const labels = [];
      for (const el of sectionLike) {
        if (!isVisible(el)) continue;
        const label = labelFromEl(el);
        if (!label) continue;
        labels.push(label.charAt(0).toUpperCase() + label.slice(1));
        if (labels.length >= 12) break;
      }

      return Array.from(new Set(labels));
    });

    await context.close();

    return res.json({
      url: normalizedUrl,
      screenshot: `/screenshots/${screenshotFileName}`,
      menu,
      sections,
    });
  } catch (error) {
    return res.status(500).json({
      error: "Browser analysis failed.",
      details: error?.message || "Unknown server error",
    });
  } finally {
    if (browser) await browser.close().catch(() => null);
  }
});

app.use("/screenshots", express.static(SCREENSHOTS_DIR));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Server is running at http://localhost:${PORT}`);
});
