#!/bin/bash
# ── Hackathon-CC Full Startup Script ──────────────────────────────────────────
# Starts all local LLMs and services needed for the project.

set -e

echo "🚀 Starting Hackathon-CC..."

# ── 1. Start Ollama (embeddings: qwen3-embedding:4b) ─────────────────────────
echo "📦 Starting Ollama..."
if ! pgrep -x "ollama" > /dev/null 2>&1; then
    ollama serve &
    sleep 2
    echo "   ✅ Ollama started"
else
    echo "   ✅ Ollama already running"
fi

# Pre-pull embedding model
echo "   📥 Ensuring embedding model is available..."
ollama pull qwen3-embedding:4b 2>/dev/null || true

# ── 2. Start LM Studio server (LLM: lfm2-24b-a2b) ───────────────────────────
echo "🧠 Starting LM Studio server on port 1234..."
if ! curl -s http://localhost:1234/v1/models > /dev/null 2>&1; then
    lms server start --port 1234 &
    sleep 3
    echo "   ✅ LM Studio server started"
else
    echo "   ✅ LM Studio server already running"
fi

# Load the LFM model with high context and GPU offloading
echo "   📥 Loading lfm2-24b-a2b model (context: 32768, GPU: max)..."
lms load liquid/lfm2-24b-a2b --gpu max -c 32768 2>/dev/null || echo "   ⚠️  Load model manually in LM Studio if lms CLI unavailable"

# ── 3. Start Backend ─────────────────────────────────────────────────────────
echo "🔧 Starting Backend (port 8000)..."
cd "$(dirname "$0")/backend"
source venv/bin/activate
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!
cd ..

# ── 4. Start Frontend ────────────────────────────────────────────────────────
echo "🎨 Starting Frontend (port 5173)..."
cd "$(dirname "$0")/frontend"
npm run dev &
FRONTEND_PID=$!
cd ..

echo ""
echo "═══════════════════════════════════════════════════════"
echo "  ✅ All services started!"
echo ""
echo "  🧠 Ollama (embeddings)  → http://localhost:11434"
echo "  🧠 LM Studio (LLM)     → http://localhost:1234"
echo "  🔧 Backend API          → http://localhost:8000"
echo "  🎨 Frontend UI          → http://localhost:5173"
echo "═══════════════════════════════════════════════════════"
echo ""
echo "Press Ctrl+C to stop all services."

# ── Trap Ctrl+C to cleanup ───────────────────────────────────────────────────
cleanup() {
    echo ""
    echo "🛑 Stopping services..."
    kill $BACKEND_PID 2>/dev/null || true
    kill $FRONTEND_PID 2>/dev/null || true
    lms server stop 2>/dev/null || true
    echo "   ✅ All services stopped."
    exit 0
}
trap cleanup SIGINT SIGTERM

# Wait for background processes
wait
