# LocalGravity

IDE agentico 100% locale in stile Google Antigravity.  
Nessuna API key, nessun servizio cloud, nessun account. Tutto gira sul tuo Mac.

## Requisiti

- **macOS** Apple Silicon (M1/M2/M3/M4)
- **16 GB** di memoria unificata (minimo)
- **Node.js** ≥ 20 LTS
- **Magnitude** (o altro server di inferenza OpenAI-compatible)

## Setup rapido

```bash
# Installa dipendenze
npm install

# Avvia in modalità sviluppo
npm run dev

# Build per produzione
npm run build

# Package macOS arm64 (DMG + ZIP)
npm run build:mac
```

## Configurazione Engine LLM

LocalGravity si connette a un server di inferenza locale OpenAI-compatible.  
Default: **Magnitude** su `http://127.0.0.1:8080/v1`.

### Installare Magnitude

1. Scarica Magnitude da [https://github.com/magnitude-dev/magnitude](https://github.com/magnitude-dev/magnitude)
2. Avvia il server:
   ```bash
   magnitude serve --model <percorso-modello> --port 8080
   ```
3. Apri LocalGravity → Settings → verifica connessione

### Modelli consigliati per 16 GB

| Modello | Formato | RAM | Uso |
|---------|---------|-----|-----|
| Qwen 2.5 Coder 7B | Q4_K_M | ~5 GB | Coding, tool calling |
| Llama 3.2 8B | Q4_K_M | ~5.5 GB | Uso generale |
| Qwen 2.5 VL 7B | Q4_K_M | ~5.5 GB | Vision + testo |
| Mistral 7B v0.3 | Q4_K_M | ~5 GB | Bilanciato |

> ⚠️ Con 16 GB totali, il sistema operativo usa ~4-5 GB. L'app Electron ~700 MB.  
> Il modello + KV cache deve stare nei restanti ~10 GB.  
> Contesto 16k token è il default sicuro. Aumentare con cautela.

### Server alternativi supportati

LocalGravity funziona con qualsiasi endpoint OpenAI-compatible:
- **vllm-metal** — `http://127.0.0.1:8000/v1`
- **Ollama** — `http://127.0.0.1:11434/v1`
- **Strata** — endpoint personalizzato
- **llama.cpp server** — `http://127.0.0.1:8080/v1`

Configura base URL, porta e nome modello da **Settings** nell'app.

## Architettura

```
src/
├── main/           # Processo principale Electron (Node.js)
│   ├── index.ts    # Entry point, creazione finestra
│   ├── database.ts # SQLite (better-sqlite3)
│   └── ipc/        # Handler IPC con validazione zod
├── preload/        # Bridge sicuro (contextBridge)
│   ├── index.ts    # API esposte al renderer
│   └── index.d.ts  # Tipi TypeScript
└── renderer/       # UI React
    ├── index.html
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── index.css
        ├── components/
        │   ├── Layout.tsx      # 3 pannelli ridimensionabili
        │   ├── TitleBar.tsx    # Barra titolo macOS
        │   └── panels/
        │       ├── PanelLeft.tsx   # File tree + editor
        │       ├── PanelCenter.tsx # Chat + artefatti
        │       └── PanelRight.tsx  # Terminale + browser
        ├── hooks/
        │   └── useResizable.ts # Resize pannelli
        └── store/
            └── index.ts        # Zustand state
```

## Sicurezza

- `contextIsolation: true` — isolamento completo
- `nodeIntegration: false` — nessun accesso Node dal renderer
- `sandbox: true` — sandboxing processo renderer
- **Preload** con `contextBridge` — API minimale e tipizzata
- **Zod** — validazione di ogni messaggio IPC
- **Content Security Policy** — restrict script/style/font sources
- Ogni comando shell e scrittura file richiede **approvazione esplicita** dell'utente

## Milestone

| M | Contenuto | Stato |
|---|-----------|-------|
| 0 | Scaffold, layout 3 pannelli, sicurezza, build arm64 | ✅ |
| 1 | Engine-manager, Settings, chat streaming, SQLite | 🔜 |
| 2 | Allegati file, screenshot, vision | 🔜 |
| 3 | Coding: file tree, Monaco, terminale, tools, diff review | 🔜 |
| 4 | Browser: Playwright, DuckDuckGo, screenshot in chat | 🔜 |
| 5 | Scrittura: capitoli, bibbia, export MD/DOCX | 🔜 |
| 6 | Multi-sessione, permessi progetto, rifiniture UI | 🔜 |

## Funzionamento offline

Dopo aver scaricato il modello, LocalGravity funziona **completamente offline**.  
La ricerca web non usa API: l'agente guida DuckDuckGo dentro il browser locale (Playwright).

## Licenza

MIT
