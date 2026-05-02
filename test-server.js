// Simple test to check if server is working
import fetch from 'node-fetch';

async function testServer() {
  try {
    console.log('🧪 Testing server...');
    
    // Test health endpoint
    const healthResponse = await fetch('http://localhost:8000/health');
    const healthData = await healthResponse.json();
    console.log('✅ Health check:', healthData);
    
    // Test API endpoint
    const apiResponse = await fetch('http://localhost:8000/api/checkboxes/range?start=0&end=5');
    const apiData = await apiResponse.json();
    console.log('✅ API test:', apiData);
    
    console.log('🎉 All tests passed!');
  } catch (error) {
    console.error('❌ Test failed:', error.message);
  }
}

testServer();