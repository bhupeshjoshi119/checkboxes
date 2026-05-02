#!/bin/bash

echo "🔍 Million Checkboxes - System Status Check"
echo ""

# Check if Redis is running
echo "📊 Checking Redis..."
if docker-compose ps | grep -q "redis.*Up"; then
    echo "✅ Redis: Running"
else
    echo "❌ Redis: Not running"
    echo "   Run: docker-compose up -d redis"
fi

# Check if server is running
echo ""
echo "🌐 Checking Server..."
if curl -s http://localhost:8000/health > /dev/null 2>&1; then
    echo "✅ Server: Running on port 8000"
    
    # Get health status
    HEALTH=$(curl -s http://localhost:8000/health | jq -r '.healthy' 2>/dev/null || echo "unknown")
    echo "   Health: $HEALTH"
    
    # Test API
    API_TEST=$(curl -s "http://localhost:8000/api/checkboxes/range?start=0&end=1" | jq -r '.success' 2>/dev/null || echo "unknown")
    echo "   API: $API_TEST"
    
else
    echo "❌ Server: Not running on port 8000"
    echo "   Run: node index.js"
fi

echo ""
echo "🔗 Available URLs:"
echo "   🎮 Advanced UI: http://localhost:8000/app.html"
echo "   📊 Simple UI:   http://localhost:8000/index.html"
echo "   🔧 Health:      http://localhost:8000/health"
echo "   📡 API Test:    http://localhost:8000/api/checkboxes/range?start=0&end=5"

echo ""
echo "🎯 Quick Test Commands:"
echo "   curl http://localhost:8000/health"
echo "   curl \"http://localhost:8000/api/checkboxes/range?start=0&end=5\""
echo "   curl -X PATCH -H \"Content-Type: application/json\" -d '{\"value\": true}' http://localhost:8000/api/checkboxes/42"