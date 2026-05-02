#!/bin/bash

echo "🎯 Million Checkboxes - Starting Complete Project"
echo ""

# Check prerequisites
echo "🔍 Checking prerequisites..."

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "❌ Node.js is not installed. Please install Node.js 18+ first."
    exit 1
fi

# Check pnpm
if ! command -v pnpm &> /dev/null; then
    echo "❌ pnpm is not installed. Installing pnpm..."
    npm install -g pnpm
fi

# Check Docker
if ! command -v docker &> /dev/null; then
    echo "❌ Docker is not installed. Please install Docker first."
    exit 1
fi

echo "✅ All prerequisites met"
echo ""

# Install dependencies
echo "📦 Installing dependencies..."
pnpm install -w express socket.io redis cors ioredis

# Start Redis
echo "🚀 Starting Redis..."
docker-compose up -d redis

# Wait for Redis to be ready
echo "⏳ Waiting for Redis to start..."
sleep 3

# Check Redis connection
if docker-compose exec -T redis redis-cli ping > /dev/null 2>&1; then
    echo "✅ Redis is ready"
else
    echo "❌ Redis failed to start. Please check Docker."
    exit 1
fi

echo ""
echo "🎉 Starting Million Checkboxes Server..."
echo ""
echo "📋 Available URLs:"
echo "   🎮 Advanced UI (1M checkboxes): http://localhost:8000/app.html"
echo "   📊 Simple UI (1K checkboxes):   http://localhost:8000/index.html"
echo "   🔧 Health Check:               http://localhost:8000/health"
echo "   📡 API Test:                   http://localhost:8000/api/checkboxes/range?start=0&end=10"
echo ""
echo "✨ Features:"
echo "   ✅ 1 Million checkboxes with virtual scrolling"
echo "   ✅ Real-time synchronization via WebSocket"
echo "   ✅ Persistent state in Redis"
echo "   ✅ RESTful API for checkbox operations"
echo "   ✅ Professional UI with connection status"
echo ""
echo "🎓 For your class demo:"
echo "   1. Open: http://localhost:8000/app.html"
echo "   2. Open the same URL in another browser window"
echo "   3. Check boxes in one window, see updates in the other"
echo "   4. Jump to checkbox #500000 to show scale"
echo ""
echo "🚀 Starting server..."
echo ""

# Start the main server
node index.js