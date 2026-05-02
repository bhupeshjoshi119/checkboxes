#!/bin/bash

echo "🎯 Million Checkboxes - Starting Development Environment"
echo ""

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker is not running. Please start Docker first."
    exit 1
fi

# Check if pnpm is installed
if ! command -v pnpm &> /dev/null; then
    echo "❌ pnpm is not installed. Please install pnpm first:"
    echo "   npm install -g pnpm"
    exit 1
fi

echo "✅ Docker is running"
echo "✅ pnpm is available"
echo ""

# Build shared types first
echo "📦 Building shared types..."
pnpm --filter shared build

if [ $? -ne 0 ]; then
    echo "❌ Failed to build shared types"
    exit 1
fi

echo "✅ Shared types built successfully"
echo ""

# Start Redis first
echo "🚀 Starting Redis..."
docker-compose up -d redis

# Wait for Redis to be ready
echo "⏳ Waiting for Redis to be ready..."
sleep 5

# Check Redis connection
if docker-compose exec -T redis redis-cli ping > /dev/null 2>&1; then
    echo "✅ Redis is ready"
else
    echo "❌ Redis failed to start"
    exit 1
fi

echo ""
echo "🎉 Development environment is ready!"
echo ""
echo "📋 Next steps:"
echo "   1. Start the state service: cd services/state-service && pnpm dev"
echo "   2. Visit the API docs: http://localhost:3002/health"
echo "   3. Check Redis: docker-compose exec redis redis-cli"
echo ""
echo "🔧 Available services:"
echo "   • Redis: localhost:6379"
echo "   • State Service: localhost:3002 (when started)"
echo "   • API Gateway: localhost:3000 (when implemented)"
echo "   • WebSocket Service: localhost:3003 (when implemented)"
echo "   • Frontend: localhost:5173 (when implemented)"
echo ""