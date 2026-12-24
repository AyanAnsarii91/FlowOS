# FlowOS — Proactive, Screenless Voice-First AI Companion

> **Read First (For AI Agents & Developers):** Before writing, modifying, or generating any code in this repository, read and strictly follow the **Engineering & Modularity Rules** below.

FlowOS is a next-generation, proactive AI operating layer for Android smartphones. Instead of a traditional chat-screen assistant that waits for manual prompts, FlowOS operates through **opt-in 30-minute Ambient Sessions**, Bluetooth earbud audio input, speaker discrimination (Owner vs. Background/Friend), contextual memory (**MongoDB Atlas Vector Search + Gemini Embeddings**), and proactive conflict interruptions.

---

## 1. Engineering & Modularity Rules (STRICT)

All code in this repository—whether written manually or by an AI coding agent—must adhere to senior-level production standards:

1. **Maximum File Length (450–500 LOC Cap):**
   - No single file should exceed **450 lines of code** (hard ceiling: **500 lines**).
   - If a file starts approaching ~400 lines, refactor and split it into focused sub-modules (e.g., extract custom hooks, utility functions, sub-components, or service handlers).
2. **Single Responsibility Principle (SRP):**
   - One file = one clear job.
   - Keep **UI rendering** (components/screens) completely separate from **business logic** (services/hooks) and **global state** (stores).
3. **Strict Naming Conventions:**
   - **Components / Screens:** `PascalCase` (e.g., `OrbVisualizer.jsx`, `FlowScreen.jsx`)
   - **Hooks:** `camelCase` starting with `use` (e.g., `useAudioSession.js`, `useResponsive.js`)
   - **Services / Utils / Helpers:** `camelCase` with clear action/domain name (e.g., `embeddingService.js`, `ragService.js`, `apiClient.js`)
   - **Constants / Config:** `UPPER_SNAKE_CASE` for values, `camelCase` for filenames.
4. **Scalable Folder Hierarchy:**
   - Never dump multiple unrelated files into the root or a single `utils/` folder. Group files by feature or architectural layer.
5. **No Silent Errors / Clean Code:**
   - Always handle async failures gracefully with clear `try/catch` blocks, typed/structured responses, and meaningful logs.
   - Avoid dead code, unused imports, and bloated inline styles or hardcoded API URLs.
6. **Token & Cost Discipline (AI Layer):**
   - Never send full 30-minute transcripts to the LLM.
   - Use local rule-based filtering first; send only the **latest utterance + top relevant RAG memory chunks** to the backend.
   - Enforce short, natural, voice-friendly responses (1–2 sentences max) or exact `"SILENT"` when no proactive intervention is needed.

---

## 2. Core Product Philosophy

- **No Chat Screen (Zero-UI):** FlowOS replaces scrolling chat bubbles with a minimal **Live Orb**, a **session timer** (`15m` / `30m` / `45m`), subtle glassmorphic status pills, and an **Event/Activity Timeline & Memories Feed** (`@shopify/flash-list`).
- **Dark & Light Responsive UI:** Adapts cleanly across Dark (`#050811`) and Light themes and scales across small and large mobile devices.
- **30-Minute Opt-In Sessions:** Audio listening and proactive checks run only when explicitly enabled by the user—protecting battery life, privacy, and API cost.
- **Audio & Speaker Awareness:** Designed to route input/output cleanly via Bluetooth earbuds, duck background media playback during AI responses, and differentiate between the **Owner** and **background/friend conversations**.
- **Proactive Conflict Interruption:** Passively buffers conversation context and checks it against the user's calendar and RAG memory to deliver timely, short whisper alerts (e.g., *“You have cricket at 4 PM, and you're agreeing to a movie.”*).

---

## 3. Current RAG Architecture (No Pinecone)

```text
Mobile App (apiClient.js)
   │
   ▼
Express API (/api/*) ── rateLimiter + devUser ("dev-user-01")
   │
   ├── POST /api/memory
   │     └── embeddingService (Gemini text-embedding-004)
   │           └── Save MemoryChunk + vector to MongoDB Atlas (db: flowos)
   │
   └── POST /api/assistant
         ├── 1. embeddingService → embed latest utterance
         ├── 2. ragService → MongoDB Atlas $vectorSearch (index: "vector_index", filtered by userId)
         │        └── Fallback: in-memory cosine similarity if index is not yet created
         └── 3. geminiService (gemini-2.5-flash-lite, strict maxOutputTokens)
                  └── Returns concise 1–2 sentence whisper alert OR exact "SILENT"
```

---

## 4. API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Dark-themed HTML server status page (environment badge, live UTC clock, `/health` check) |
| `GET` | `/health` | JSON health check (`status`, `service`, `environment`, `uptimeSeconds`, `timestamp`) |
| `GET` | `/api/memory` | List stored `MemoryChunk` items for `req.user.id` (supports `?type=` and `?limit=`) |
| `POST` | `/api/memory` | Generate embedding via Gemini and store a new `MemoryChunk` (`text`, `speaker`, `type`, `sessionId`) |
| `DELETE` | `/api/memory/:id` | Delete a specific `MemoryChunk` owned by `req.user.id` |
| `POST` | `/api/assistant` | Run RAG pipeline (`text`, optional `calendarContext`, `speaker`) → `{ success, silent, reply, meta }` |

> **Pre-Auth Note:** All `/api/*` routes currently run `src/middleware/devUser.js`, which attaches `req.user = { id: "dev-user-01" }`. Replace with real JWT/auth verification before production release.

---

## 5. Folder Structure

```text
Flow OS/
├── backend/                        # Node.js + Express (ES Modules) API & RAG backend
│   ├── src/
│   │   ├── app.js                  # Express middleware, security headers, routes, error handlers
│   │   ├── config/
│   │   │   └── db.js               # Mongoose connection to MongoDB Atlas (dbName: "flowos")
│   │   ├── controllers/
│   │   │   ├── assistantController.js  # POST /api/assistant handler
│   │   │   └── memoryController.js     # GET / POST / DELETE /api/memory handlers
│   │   ├── middleware/
│   │   │   ├── devUser.js          # Pre-auth placeholder user ("dev-user-01")
│   │   │   ├── errorHandler.js     # 404 & global JSON error handler
│   │   │   └── rateLimiter.js      # express-rate-limit for /api routes
│   │   ├── models/
│   │   │   └── MemoryChunk.js      # MongoDB schema (userId, text, embedding, speaker, type, sessionId)
│   │   ├── routes/
│   │   │   ├── assistantRoutes.js  # /api/assistant router
│   │   │   ├── memoryRoutes.js     # /api/memory router
│   │   │   └── rootRoute.js        # HTML status page on /
│   │   ├── services/
│   │   │   ├── embeddingService.js # Gemini text-embedding-004 vector generator
│   │   │   ├── geminiService.js    # Gemini proactive whisper / SILENT generator
│   │   │   └── ragService.js       # Atlas $vectorSearch + cosine similarity fallback
│   │   └── utils/
│   │       └── startupBanner.js    # Zero-dependency ANSI startup banner (IST timestamp)
│   ├── .env.example                # Environment variable template
│   ├── package.json                # Scripts: npm run dev / npm start
│   └── server.js                   # Entry point (dotenv, connectDB, listen, startup banner)
├── FlowOS/                         # React Native (Expo) Mobile App
│   ├── src/
│   │   ├── components/
│   │   │   ├── common/
│   │   │   │   └── StatusPill.jsx      # Glassmorphic status pill (expo-blur)
│   │   │   ├── memory/
│   │   │   │   ├── AddMemoryModal.jsx  # Modal to create plan/habit/note memories via API
│   │   │   │   ├── CoreContextCard.jsx # Pinned personal context card + edit modal (X / 300 words)
│   │   │   │   └── MemoryCard.jsx      # Compact RAG memory chunk card with delete action
│   │   │   ├── navigation/
│   │   │   │   └── FloatingTabBar.jsx  # Floating glass 3-tab bar (Flow, Memory, Control)
│   │   │   ├── orb/
│   │   │   │   └── OrbVisualizer.jsx   # 60fps Reanimated orb (idle/listening/speaking/alert)
│   │   │   └── timeline/
│   │   │       └── EventCard.jsx       # Compact activity event card
│   │   ├── config/
│   │   │   └── theme.js            # DARK_THEME & LIGHT_THEME palettes
│   │   ├── navigation/
│   │   │   └── AppNavigator.jsx    # Onboarding gate + 3-tab navigator (Dark/Light)
│   │   ├── screens/
│   │   │   ├── ControlScreen.jsx   # Voiceprint, duration (15/30/45m), ducking, theme, permissions
│   │   │   ├── FlowScreen.jsx      # Keep-awake live session, mic recording, orb, Test Voice Check
│   │   │   ├── HomeOrbScreen.jsx   # Phase-1 standalone orb screen (superseded by FlowScreen)
│   │   │   ├── MemoryScreen.jsx    # Live API Memories + CoreContextCard + pull-to-refresh + add/delete
│   │   │   └── OnboardingScreen.jsx# 2-step first-time Companion Setup (name + 200–300 word context)
│   │   ├── services/
│   │   │   ├── ai/
│   │   │   │   └── apiClient.js    # Axios API client (fetchMemories, saveMemory, deleteMemory, askAssistant)
│   │   │   └── audio/
│   │   │       ├── audioService.js # expo-audio permissions, audio mode, chunk recording helpers
│   │   │       └── speechService.js# expo-speech TTS whisper playback & safe stop cleanup
│   │   ├── store/
│   │   │   ├── useSessionStore.js  # Persisted setup, live RAG actions, timer & handleAssistantCheck
│   │   │   └── useThemeStore.js    # Zustand Dark/Light theme store
│   │   └── utils/
│   │       └── responsive.js       # Responsive layout sizing hook
│   ├── App.js                      # GestureHandlerRootView + SafeAreaProvider + AppNavigator
│   ├── app.json                    # Expo config & permissions
│   └── package.json
└── README.md                       # Project guide, RAG architecture & AI agent rules
```

---

## 6. Quick Start

```powershell
# 1. Start the Backend API
cd backend
npm run dev

# 2. Start the Expo Mobile App
cd ..\FlowOS
npx expo start
```

Configure `EXPO_PUBLIC_API_URL` in `FlowOS/.env` when testing on a physical device or Android emulator (e.g., `http://10.0.2.2:5000` for Android emulator or `http://<YOUR_LAN_IP>:5000` for a physical phone).
