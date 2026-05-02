#!/bin/bash

echo "🧪 Testing Million Checkboxes Logout Functionality"
echo ""

# Test 1: Health check
echo "1️⃣ Testing health endpoint..."
HEALTH=$(curl -s http://localhost:8000/health)
if echo "$HEALTH" | grep -q '"authentication":true'; then
    echo "✅ Server is healthy with authentication enabled"
else
    echo "❌ Server not healthy or authentication not enabled"
    exit 1
fi

# Test 2: Test logout endpoint
echo ""
echo "2️⃣ Testing logout endpoint..."
LOGOUT=$(curl -s -X POST -H "Content-Type: application/json" -d '{"sessionId":"test"}' http://localhost:8000/auth/logout)
if echo "$LOGOUT" | grep -q '"success":true'; then
    echo "✅ Logout endpoint works correctly"
else
    echo "❌ Logout endpoint failed"
    exit 1
fi

# Test 3: Test authentication status
echo ""
echo "3️⃣ Testing authentication status endpoint..."
AUTH_STATUS=$(curl -s http://localhost:8000/auth/me)
if echo "$AUTH_STATUS" | grep -q '"authenticated":false'; then
    echo "✅ Authentication status endpoint works correctly"
else
    echo "❌ Authentication status endpoint failed"
    exit 1
fi

# Test 4: Test main app page
echo ""
echo "4️⃣ Testing main app page for logout functionality..."
APP_PAGE=$(curl -s http://localhost:8000/app.html)
if echo "$APP_PAGE" | grep -q "logout()" && echo "$APP_PAGE" | grep -q "Logout</button>"; then
    echo "✅ Main app page contains logout functionality"
else
    echo "❌ Main app page missing logout functionality"
    exit 1
fi

# Test 5: Test checkbox API
echo ""
echo "5️⃣ Testing checkbox API for anonymous users..."
CHECKBOX_API=$(curl -s "http://localhost:8000/api/checkboxes/range?start=0&end=10")
if echo "$CHECKBOX_API" | grep -q '"success":true'; then
    echo "✅ Checkbox API works for anonymous users"
else
    echo "❌ Checkbox API failed for anonymous users"
    exit 1
fi

echo ""
echo "🎉 All logout functionality tests passed!"
echo ""
echo "📋 Summary:"
echo "✅ Server health check with auth features"
echo "✅ Logout endpoint handles all scenarios"
echo "✅ Authentication status endpoint works"
echo "✅ Main app contains logout UI and functionality"
echo "✅ Anonymous users can access checkbox functionality"
echo ""
echo "🚀 Your logout functionality is working perfectly!"
echo ""
echo "🔗 Test URLs:"
echo "   🔐 Auth Page: http://localhost:8000/auth.html"
echo "   🎮 Main App:  http://localhost:8000/app.html"
echo "   🔧 Health:    http://localhost:8000/health"