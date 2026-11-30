# CRAM Local Browser Agent (Chrome MV3 Extension)

Lightweight Manifest V3 sidebar browser agent designed for local OpenAI-compatible LLM servers (`http://127.0.0.1:8082/v1/chat/completions`), including **CRAM-LLM (`graft_server.py`)** and **Bonsai / `llama-server`**.

## Features
- **Ask Mode:** Extracts clean text from the active tab and answers questions concisely using your local model (cross-referencing your local `BookLibrary` when connected to `graft_server.py`).
- **Act Mode (Permissioned Form & Workflow Assistant):** Scans visible interactive controls into a compact numbered list (`[0] input`, `[1] radio`, `[2] select`, `[3] button`), asks the local model for a JSON action plan, and lets you **Preview & Approve** before running `click`, `type`, `select`, or `scroll` actions.
- **Save to Second Brain:** 1-click ingest of the active page to `POST /api/ingest_page` (`BookLibrary` + Llama-Bridge Second Brain).
- **Zero external dependencies:** Pure MV3 vanilla HTML/CSS/JS with automatic light/dark theming.

## Install (Unpacked)
1. Open Chrome (or Brave/Edge) and navigate to `chrome://extensions`.
2. Toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this directory.
4. Click the **CRAM Local Browser Agent** toolbar icon to open the side panel.
