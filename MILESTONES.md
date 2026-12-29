# LocalGravity - Milestones

## Progetto
IDE locale con AI integrata usando Tauri 2.0 + React + Ollama

---

## Milestone Completate

### Milestone 1: Setup Iniziale
- [x] Creazione progetto Tauri 2.0 + React
- [x] Configurazione Ollama HTTP API
- [x] Integrazione GPU Metal su Mac M2 Pro

### Milestone 2: Core Features
- [x] Chat con streaming in tempo reale
- [x] Context length configurabile (4K/8K/16K/32K)
- [x] Pulsante Stop (Abort Controller)
- [x] System prompt italiano
- [x] Salvataggio file .md per testi creativi

### Milestone 3: Deployment
- [x] Git repository inizializzato
- [x] Push su GitHub: https://github.com/willmartAQE/LocalGravity
- [x] Branch main sincronizzato

---

## Milestone Future

### Milestone 4: Multi-turn Conversations
- [x] Mantenere contesto tra messaggi
- [x] Sidebar con cronologia conversazioni
- [x] Creare/eliminare conversazioni
- [x] Titolo automatico dalla conversazione
- [x] Persistenza conversazioni (database)

### Milestone 5: Editor Integration
- [x] Aprire file di codice nell'editor
- [x] Syntax highlighting (Monaco Editor)
- [x] Integrazione AI per modifiche codice
- [x] Pulsanti quick actions (Analizza, Spiega, Rifattorizza)
- [x] Salvataggio file dall'editor
- [x] Apertura automatica file creati dall'AI

### Milestone 6: Features Avanzate
- [x] Selezione modello da UI
- [x] Temperature e parametri configurabili
- [x] Template prompt personalizzati
- [x] System prompt personalizzabile
- [x] Lista modelli disponibili da Ollama

---

## Note Tecniche

### Modelli Testati
- `llama3.2:3b` - Veloce ma qualità limitata per testi lunghi
- `qwen2.5-coder:7b` - Migliore qualità per coding e scrittura

### Context Window
- llama3.2:3b: 131K token
- qwen2.5-coder:7b: 32K token
- Per capitoli 3000 parole: 8K-16K token sufficienti

### GPU Check
```bash
curl -s http://127.0.0.1:11434/api/ps | jq '.models[].size_vram'
```
- Se 0 = CPU only
- Se >0 = GPU attiva

---

## Changelog

### 2025-01-XX
- Completato Milestone 6: Features Avanzate
- Settings modal con tab: Generale, Modello, Avanzate
- Selezione modello da lista Ollama o manuale
- Slider per Temperature (0-2) e Top P (0-1)
- System prompt personalizzabile
- Template prompt: Italiano, English, Coding, Scrittura
- Completato Milestone 5: Editor Integration
- Pulsanti quick actions: Analizza file, Spiega codice, Rifattorizza
- Salvataggio file con pulsante Salva
- Apertura automatica file creati dall'AI
- Supporto comandi: apri file, modifica file, crea file
- Completato Milestone 4: Multi-turn Conversations
- Sidebar per gestire conversazioni multiple
- Contesto mantenuto tra messaggi
- Titolo automatico dal primo messaggio
- Persistenza su database JSON locale
- Conversazioni salvate automaticamente
