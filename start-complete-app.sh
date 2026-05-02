#!/bin/bash

echo "🎯 Starting Complete Million Checkboxes Application"
echo ""

# Check if Redis is running
if ! docker ps | grep -q redis; then
    echo "🚀 Starting Redis..."
    docker-compose up -d redis
    sleep 3
fi

# Check Redis connection
if docker-compose exec -T redis redis-cli ping > /dev/null 2>&1; then
    echo "✅ Redis is ready"
else
    echo "❌ Redis failed to start"
    exit 1
fi

# Install dependencies for integrated server
echo "📦 Installing dependencies..."
cp integrated-package.json package-integrated.json
npm install --prefix . express socket.io redis cors

echo ""
echo "🚀 Starting integrated server on port 8000..."
echo ""
echo "📋 Available endpoints:"
echo "   🌐 Frontend: http://localhost:8000/app.html"
echo "   🔐 Google Auth: http://localhost:8000/auth/google"
echo "   📊 API: http://localhost:8000/api/checkboxes/range?start=0&end=10"
echo "   🔧 Health: http://localhost:8000/health"
echo ""
echo "✨ Features:"
echo "   ✅ 1 Million checkboxes with virtual scrolling"
echo "   ✅ Real-time synchronization via WebSocket"
echo "   ✅ Google OAuth authentication"
echo "   ✅ Movie booking behavior"
echo "   ✅ Rate limiting and error handling"
echo ""

# Start the integrated server
node integrated-server.js