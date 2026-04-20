# ChatGPT Clone - Node.js + HTML/CSS + LocalStorage

A complete student lab project with:

- Node.js + Express backend
- Vanilla HTML/CSS/JS frontend (no framework)
- LocalStorage conversation history (no database)
- Playwright browser analysis
- Multi-provider model selection
- Vision + file attachments
- Image generation
- TTS + STT
- Streaming responses

## Project Structure

```text
project/
  public/
    index.html
    style.css
    script.js
  server/
    server.js
  screenshots/
  package.json
  .env.example
  README.md
```

## Core Features

1. Chat interface with sidebar history and message bubbles.
2. `POST /chat` for chat completions.
3. LocalStorage conversation storage and restore.
4. Sidebar history (latest first).
5. `POST /browser-analyze` using Playwright:
   - cookie accept click attempts
   - screenshot save in `/screenshots`
   - menu extraction
   - visible section detection

## Bonus Features Implemented

1. Provider + Model dropdown

- Providers added: OpenAI, Google, Anthropic, DeepSeek, Llama (via OpenRouter), Mock
- `GET /models` returns model catalog + capability tags

2. Capability support added

- Vision image attachments
- File input attachments (text files appended to prompt)
- Image generation (`POST /generate-image`)
- Text to speech (`POST /tts`)
- Speech to text (`POST /stt`)

3. Streaming added

- `POST /chat-stream`
- Real token streaming for OpenAI
- Fallback single chunk for other providers

## Setup

1. Install dependencies:

```bash
npm install
```

2. Install Playwright Chromium:

```bash
npx playwright install chromium
```

3. Create `.env`:

```bash
cp .env.example .env
```

PowerShell:

```powershell
Copy-Item .env.example .env
```

4. Choose provider in `.env`:

```env
CHAT_PROVIDER=mock
```

- `mock` is fully free local test mode.
- for assignment final requirement use OpenAI:

```env
CHAT_PROVIDER=openai
OPENAI_API_KEY=your_real_key
```

## Run

```bash
npm start
```

Open:

- `http://localhost:3000`

## API Endpoints

- `GET /models`
- `POST /chat`
- `POST /chat-stream`
- `POST /generate-image`
- `POST /tts`
- `POST /stt` (multipart form with `audio` file)
- `POST /browser-analyze`

## Notes

- No database is used.
- Chat history is in browser localStorage.
- Screenshots are saved to `screenshots/`.
- For grading, keep OpenAI `gpt-4o-mini` selected.

## Model Capability References (Official Docs)

- OpenAI models and modalities: https://platform.openai.com/docs/models
- OpenAI image generation: https://platform.openai.com/docs/guides/image-generation
- OpenAI text-to-speech: https://platform.openai.com/docs/guides/text-to-speech
- OpenAI speech-to-text: https://platform.openai.com/docs/guides/speech-to-text
- Gemini Files API: https://ai.google.dev/api/files
- Anthropic PDF/file + vision support: https://docs.anthropic.com/en/docs/build-with-claude/pdf-support
- DeepSeek API docs: https://api-docs.deepseek.com/
