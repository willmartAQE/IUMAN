# LocalGravity - Milestones

## Stato Attuale: Tauri + Ollama

### Architettura Corrente
```
LocalGravityTauri/
├── src/                    # Frontend React+TypeScript
│   ├── App.tsx            # UI principale
│   └── components/        # Chat, Editor, Terminal, Git
├── src-tauri/             # Backend Rust
│   ├── src/
│   │   ├── engine.rs      # Ollama HTTP API client
│   │   ├── streaming.rs   # Streaming generation
│   │   ├── commands.rs    # Tauri IPC commands
│   │   └── lib.rs         # App setup
│   └── Cargo.toml         # Dipendenze (reqwest, serde)
└── models/                # Modelli GGUF locali (opzionali)
```

---

## Cronologia Sviluppo

### Fase 1: Electron Originale (Milestones 1-3)
- ✅ Setup Electron + Vite + React
- ✅ Layout 3 pannelli ridimensionabili
- ✅ File tree funzionante
- ✅ Chat con Ollama
- ✅ Editor Monaco integrato
- ✅ Terminal integrato (node-pty)
- ❌ Problemi di prestazioni con Electron

### Fase 2: Migrazione a Tauri
- ✅ Refactor da Electron a Tauri 2.0
- ✅ App bundle .app per macOS
- ✅ Dimensione ridotta (7-11 MB vs 150+ MB Electron)
- ✅ Prestazioni migliorate

### Fase 3: Engine Candle/GGUF (Fallito)
- ❌ Tentativo di usare Candle con GGUF
- ❌ Modulo `quantized_llama` non compatibile con Qwen
- ❌ Modulo `quantized_qwen2` con errori di compilazione
- ❌ Tokenizzazione manuale non funzionante
- ❌ Risposte incomprensibili: `<<[220][220][99689]...`

**Lezioni imparate:**
- Candle richiede architettura specifica per modello
- Tokenizzazione GGUF complessa senza tokenizer dedicato
- Modelli Qwen richiedono `quantized_qwen2` non `quantized_llama`
- Meglio usare backend consolidato (Ollama) per ora

### Fase 4: Engine Ollama CLI (Fallito)
- ❌ Tentativo di usare `ollama run` come subprocess
- ❌ Lento (avvia processo ogni richiesta)
- ❌ Non mantiene modello in memoria
- ❌ Timeout frequenti

### Fase 5: Ollama HTTP API (Corrente)
- ✅ API HTTP diretta a Ollama
- ✅ Streaming nativo
- ✅ Modello mantenuto in memoria
- ✅ Risposte corrette
- ⚠️ Problema: GPU non utilizzata (size_vram: 0)
- ⚠️ Tempi: ~20-25s per risposta semplice

---

## Problemi Noti

### GPU Non Utilizzata
- Ollama non rileva Metal su M2 Pro
- `size_vram: 0` in `/api/ps`
- Modello gira interamente su CPU
- Soluzione: Debug Ollama o usare llama.cpp diretto

### Risposte Lente
- Prima risposta: 20-30s (caricamento modello)
- Risposte successive: 10-20s (senza GPU)
- Con GPU dovrebbe essere <2s

---

## Milestone Aggiornate

## Milestone 1: Core IDE ✅ COMPLETATA
- [x] Setup progetto Tauri 2.0 + Vite + React
- [x] Layout 3 pannelli (Chat, Editor, Terminal)
- [x] File tree funzionante
- [x] Editor base con syntax highlighting
- [x] Terminal integrato
- [x] Git panel base

## Milestone 2: AI Chat ✅ COMPLETATA
- [x] Integrazione Ollama HTTP API
- [x] Lista modelli automatica da `ollama list`
- [x] Caricamento modello on-click
- [x] Chat con streaming
- [x] Copia messaggi

## Milestone 3: Ottimizzazione ✅ COMPLETATA
- [x] Risolvere problema GPU Ollama (aggiornato a 0.40.26)
- [x] Modelli ora usano Metal (size_vram > 0)
- [x] Risposte veloci (~1 secondo)
- [x] Keep-alive 10 minuti per modello in memoria
- [x] Context Length configurabile (4K/8K/16K/32K)
- [x] Salvataggio .md per testi creativi
- [x] Pulsante "Stop" per cancellare generazione
- [x] Streaming UI - token in tempo reale

## Milestone 4: Advanced Features
- [ ] Editor Monaco completo
- [ ] Multi-tab file
- [ ] Auto-save
- [ ] Git commit/push da UI
- [ ] Search & Replace

## Milestone 5: AI Agent Capabilities
- [ ] Tool calling strutturato
- [ ] Esecuzione comandi shell
- [ ] Lettura/scrittura file multipli
- [ ] Ricerca nel codice
- [ ] Refactoring assistito

---

## Modelli Testati

| Modello | Size | Status | Note |
|---------|------|--------|------|
| llama3.2:3b | 2GB | ✅ Funziona | Lento su CPU |
| qwen3.5:4b | 3.3GB | ✅ Funziona | - |
| qwen3.5:9b | 6.6GB | ✅ Funziona | - |
| qwen2.5-coder:3b | 1.9GB | ✅ Funziona | - |
| qwen2.5-coder:7b | 4.7GB | ✅ Funziona | - |
| qwen2.5-1.5b-instruct-q4_k_m.gguf | 1.1GB | ❌ Fallito | Formato GGUF non letto |

---

## TODO Immediato

1. ~~**Debug Ollama GPU**~~ ✅ RISOLTO - Aggiornato Ollama a 0.40.26
2. ~~**Context Length configurabile**~~ ✅ COMPLETATO - 4K/8K/16K/32K
3. ~~**Salvataggio .md per testi creativi**~~ ✅ COMPLETATO
4. ~~**Pulsante "Stop"**~~ ✅ COMPLETATO - Abort controller
5. ~~**Streaming UI reale**~~ ✅ COMPLETATO - Token in tempo reale
6. **Migliorare qualità risposte creative** - Modelli più grandi
7. **Multi-turn conversazioni** - Mantenere contesto tra messaggi

---

## Comandi Utili

```bash
# Build app
cd /Users/lucaperini/Downloads/LocalGravityTauri
npm run build
npx tauri build --bundles app

# Test Ollama
curl http://127.0.0.1:11434/api/tags
curl http://127.0.0.1:11434/api/ps
time curl -s http://127.0.0.1:11434/api/generate \
  -d '{"model":"llama3.2:3b","prompt":"Ciao","stream":false}'

# Check GPU usage
curl -s http://127.0.0.1:11434/api/ps | jq '.models[].size_vram'
# Se 0 = CPU only, se >0 = GPU attiva
```
