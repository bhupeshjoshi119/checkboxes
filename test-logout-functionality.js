#!/usr/bin/env node

/**
 * Test script to verify complete logout functionality
 * Tests both the API endpoints and the integration
 */

import fetch from 'node-fetch';

const BASE_URL = 'http://localhost:8000';

async function testLogoutFunctionality() {
    console.log('🧪 Testing Million Checkboxes Logout Functionality\n');

    try {
        // Test 1: Health check
        console.log('1️⃣ Testing health endpoint...');
        const healthResponse = await fetch(`${BASE_URL}/health`);
        const healthData = await healthResponse.json();
        
        if (healthData.healthy && healthData.features.authentication) {
            console.log('✅ Server is healthy with authentication enabled');
        } else {
            throw new Error('Server not healthy or authentication not enabled');
        }

        // Test 2: Test logout endpoint without session
        console.log('\n2️⃣ Testing logout endpoint without session...');
        const logoutResponse1 = await fetch(`${BASE_URL}/auth/logout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });
        const logoutData1 = await logoutResponse1.json();
        
        if (logoutData1.success) {
            console.log('✅ Logout endpoint works without session');
        } else {
            throw new Error('Logout endpoint failed without session');
        }

        // Test 3: Test logout endpoint with fake session
        console.log('\n3️⃣ Testing logout endpoint with fake session...');
        const logoutResponse2 = await fetch(`${BASE_URL}/auth/logout`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: 'fake-session-id' })
        });
        const logoutData2 = await logoutResponse2.json();
        
        if (logoutData2.success) {
            console.log('✅ Logout endpoint handles fake session gracefully');
        } else {
            throw new Error('Logout endpoint failed with fake session');
        }

        // Test 4: Test authentication status endpoint
        console.log('\n4️⃣ Testing authentication status endpoint...');
        const authResponse = await fetch(`${BASE_URL}/auth/me`);
        const authData = await authResponse.json();
        
        if (authData.success && authData.authenticated === false) {
            console.log('✅ Authentication status endpoint works correctly');
        } else {
            throw new Error('Authentication status endpoint failed');
        }

        // Test 5: Test main app page accessibility
        console.log('\n5️⃣ Testing main app page accessibility...');
        const appResponse = await fetch(`${BASE_URL}/app.html`);
        const appHtml = await appResponse.text();
        
        if (appHtml.includes('logout()') && appHtml.includes('Logout</button>')) {
            console.log('✅ Main app page contains logout functionality');
        } else {
            throw new Error('Main app page missing logout functionality');
        }

        // Test 6: Test auth page accessibility
        console.log('\n6️⃣ Testing auth page accessibility...');
        const authPageResponse = await fetch(`${BASE_URL}/auth.html`);
        const authPageHtml = await authPageResponse.text();
        
        if (authPageResponse.ok && authPageHtml.includes('Million Checkboxes')) {
            console.log('✅ Auth page is accessible');
        } else {
            throw new Error('Auth page not accessible');
        }

        // Test 7: Test checkbox API with anonymous user
        console.log('\n7️⃣ Testing checkbox API with anonymous user...');
        const checkboxResponse = await fetch(`${BASE_URL}/api/checkboxes/range?start=0&end=10`);
        const checkboxData = await checkboxResponse.json();
        
        if (checkboxData.success && Array.isArray(checkboxData.data.checkboxes)) {
            console.log('✅ Checkbox API works for anonymous users');
        } else {
            throw new Error('Checkbox API failed for anonymous users');
        }

        console.log('\n🎉 All logout functionality tests passed!');
        console.log('\n📋 Summary:');
        console.log('✅ Server health check with auth features');
        console.log('✅ Logout endpoint handles all scenarios');
        console.log('✅ Authentication status endpoint works');
        console.log('✅ Main app contains logout UI and functionality');
        console.log('✅ Auth page is accessible');
        console.log('✅ Anonymous users can access checkbox functionality');
        
        console.log('\n🚀 Your logout functionality is working perfectly!');
        console.log('\n🔗 Test URLs:');
        console.log(`   🔐 Auth Page: ${BASE_URL}/auth.html`);
        console.log(`   🎮 Main App:  ${BASE_URL}/app.html`);
        console.log(`   🔧 Health:    ${BASE_URL}/health`);

    } catch (error) {
        console.error('\n❌ Test failed:', error.message);
        process.exit(1);
    }
}

// Run the test
testLogoutFunctionality();