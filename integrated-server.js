import http from 'node:http'
import express from 'express'
import path from 'node:path'
import { Server } from 'socket.io'
import { createClient } from 'redis'
import cors from 'cors'

// Configuration
const PORT = process.env.PORT || 8000;
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const STATE_SERVICE_URL = process.env.STATE_SERVICE_URL || 'http://localhost:3002';
const MAX_CHECKBOXES = 1000000;
const CHUNK_SIZE = 1000;

// Initialize Redis clients
const redis = createClient({ url: REDIS_URL });
const publisher = createClient({ url: REDIS_URL });
const subscriber = createClient({ url: REDIS_URL });

// Authentication configuration
const AUTH_CONFIG = {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || 'your-google-client-id',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'your-google-client-secret',
    redirectUri: `http://localhost:${PORT}/auth/google/callback`
  }
};

async function main() {
  try {
    // Connect to Redis
    await redis.connect();
    await publisher.connect();
    await subscriber.connect();
    
    console.log('✅ Connected to Redis');

    const app = express();
    const server = http.createServer(app);
    const io = new Server(server, {
      cors: {
        origin: "*",
        methods: ["GET", "POST"]
      }
    });

    // Middleware
    app.use(cors());
    app.use(express.json());
    app.use(express.static(path.resolve('./public')));

    // Subscribe to checkbox changes
    await subscriber.subscribe('checkbox_updates');
    
    subscriber.on('message', (channel, message) => {
      if (channel === 'checkbox_updates') {
        try {
          const data = JSON.parse(message);
          console.log('Broadcasting update:', data);
          io.emit('server:checkbox:change', data);
        } catch (error) {
          console.error('Error parsing message:', error);
        }
      }
    });

    // Authentication Routes
    app.get('/auth/google', (req, res) => {
      const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?` +
        `client_id=${AUTH_CONFIG.google.clientId}&` +
        `redirect_uri=${encodeURIComponent(AUTH_CONFIG.google.redirectUri)}&` +
        `response_type=code&` +
        `scope=openid email profile&` +
        `access_type=offline`;
      
      res.redirect(authUrl);
    });

    app.get('/auth/google/callback', async (req, res) => {
      const { code } = req.query;
      
      if (!code) {
        return res.redirect('/?error=auth_failed');
      }

      try {
        // Exchange code for tokens (simplified for demo)
        const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: AUTH_CONFIG.google.clientId,
            client_secret: AUTH_CONFIG.google.clientSecret,
            code,
            grant_type: 'authorization_code',
            redirect_uri: AUTH_CONFIG.google.redirectUri
          })
        });

        const tokens = await tokenResponse.json();
        
        if (tokens.access_token) {
          // Get user info
          const userResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${tokens.access_token}` }
          });
          
          const user = await userResponse.json();
          
          // Store user session (simplified)
          const sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
          await redis.setEx(`session:${sessionId}`, 3600, JSON.stringify({
            id: user.id,
            email: user.email,
            name: user.name,
            picture: user.picture,
            authenticated: true
          }));

          res.redirect(`/?session=${sessionId}&user=${encodeURIComponent(user.name)}`);
        } else {
          res.redirect('/?error=token_failed');
        }
      } catch (error) {
        console.error('Auth error:', error);
        res.redirect('/?error=auth_error');
      }
    });

    app.post('/auth/logout', async (req, res) => {
      const { sessionId } = req.body;
      if (sessionId) {
        await redis.del(`session:${sessionId}`);
      }
      res.json({ success: true });
    });

    app.get('/auth/user', async (req, res) => {
      const sessionId = req.query.session;
      if (!sessionId) {
        return res.json({ authenticated: false });
      }

      try {
        const userData = await redis.get(`session:${sessionId}`);
        if (userData) {
          const user = JSON.parse(userData);
          res.json({ authenticated: true, user });
        } else {
          res.json({ authenticated: false });
        }
      } catch (error) {
        res.json({ authenticated: false });
      }
    });

    // Checkbox API Routes (proxy to state service or direct implementation)
    app.get('/api/checkboxes/range', async (req, res) => {
      try {
        const { start = 0, end = 999 } = req.query;
        const startNum = parseInt(start);
        const endNum = parseInt(end);

        if (isNaN(startNum) || isNaN(endNum) || startNum < 0 || endNum >= MAX_CHECKBOXES) {
          return res.status(400).json({ error: 'Invalid range' });
        }

        // Try to use state service first, fallback to direct Redis
        try {
          const response = await fetch(`${STATE_SERVICE_URL}/api/checkboxes/range?start=${startNum}&end=${endNum}`);
          if (response.ok) {
            const data = await response.json();
            return res.json(data);
          }
        } catch (error) {
          console.log('State service unavailable, using direct Redis access');
        }

        // Direct Redis implementation as fallback
        const checkboxes = [];
        const startChunk = Math.floor(startNum / CHUNK_SIZE);
        const endChunk = Math.floor(endNum / CHUNK_SIZE);

        for (let chunkId = startChunk; chunkId <= endChunk; chunkId++) {
          const chunkKey = `checkboxes:${chunkId}`;
          
          let startBit = 0;
          let endBit = CHUNK_SIZE - 1;
          
          if (chunkId === startChunk) startBit = startNum % CHUNK_SIZE;
          if (chunkId === endChunk) endBit = endNum % CHUNK_SIZE;

          for (let bit = startBit; bit <= endBit; bit++) {
            try {
              const value = await redis.getBit(chunkKey, bit);
              checkboxes.push(value === 1);
            } catch (error) {
              checkboxes.push(false); // Default to unchecked
            }
          }
        }

        res.json({
          success: true,
          data: {
            start: startNum,
            end: endNum,
            checkboxes,
            timestamp: Date.now()
          }
        });
      } catch (error) {
        console.error('Range query error:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    app.patch('/api/checkboxes/:id', async (req, res) => {
      try {
        const checkboxId = parseInt(req.params.id);
        const { value } = req.body;
        const sessionId = req.headers['x-session-id'];

        if (isNaN(checkboxId) || checkboxId < 0 || checkboxId >= MAX_CHECKBOXES) {
          return res.status(400).json({ error: 'Invalid checkbox ID' });
        }

        if (typeof value !== 'boolean') {
          return res.status(400).json({ error: 'Value must be boolean' });
        }

        // Get user info
        let userId = req.ip;
        let isAuthenticated = false;
        
        if (sessionId) {
          try {
            const userData = await redis.get(`session:${sessionId}`);
            if (userData) {
              const user = JSON.parse(userData);
              userId = user.id;
              isAuthenticated = true;
            }
          } catch (error) {
            console.log('Session lookup failed');
          }
        }

        // Try state service first
        try {
          const response = await fetch(`${STATE_SERVICE_URL}/api/checkboxes/${checkboxId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ value })
          });
          
          if (response.ok) {
            const data = await response.json();
            
            // Publish update for real-time sync
            await publisher.publish('checkbox_updates', JSON.stringify({
              checkboxId,
              value,
              userId,
              timestamp: Date.now(),
              isAuthenticated
            }));
            
            return res.json(data);
          }
        } catch (error) {
          console.log('State service unavailable, using direct Redis');
        }

        // Direct Redis implementation as fallback
        const chunkId = Math.floor(checkboxId / CHUNK_SIZE);
        const bitPosition = checkboxId % CHUNK_SIZE;
        const chunkKey = `checkboxes:${chunkId}`;

        await redis.setBit(chunkKey, bitPosition, value ? 1 : 0);

        const update = {
          checkboxId,
          value,
          userId,
          timestamp: Date.now(),
          isAuthenticated
        };

        // Publish for real-time sync
        await publisher.publish('checkbox_updates', JSON.stringify(update));

        res.json({
          success: true,
          data: update
        });
      } catch (error) {
        console.error('Update error:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Legacy endpoint for compatibility
    app.get('/checkboxes', async (req, res) => {
      try {
        // Return first 1000 checkboxes for compatibility
        const response = await fetch(`http://localhost:${PORT}/api/checkboxes/range?start=0&end=999`);
        const data = await response.json();
        
        if (data.success) {
          res.json({ checkboxes: data.data.checkboxes });
        } else {
          res.json({ checkboxes: new Array(1000).fill(false) });
        }
      } catch (error) {
        res.json({ checkboxes: new Array(1000).fill(false) });
      }
    });

    app.get('/health', (req, res) => {
      res.json({ 
        healthy: true, 
        timestamp: Date.now(),
        services: {
          redis: redis.isReady,
          stateService: 'checking...'
        }
      });
    });

    // Socket.IO handlers
    io.on('connection', (socket) => {
      console.log(`✅ Socket connected: ${socket.id}`);
      
      socket.on('client:checkbox:change', async (data) => {
        try {
          console.log(`📝 Checkbox change from ${socket.id}:`, data);
          
          const { index, checked } = data;
          
          // Update via API
          const response = await fetch(`http://localhost:${PORT}/api/checkboxes/${index}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ value: checked })
          });

          if (!response.ok) {
            console.error('Failed to update checkbox:', await response.text());
          }
        } catch (error) {
          console.error('Socket update error:', error);
        }
      });

      socket.on('disconnect', () => {
        console.log(`❌ Socket disconnected: ${socket.id}`);
      });
    });

    // Start server
    server.listen(PORT, () => {
      console.log('🎯 Million Checkboxes Server Started!');
      console.log('');
      console.log(`🌐 Frontend: http://localhost:${PORT}`);
      console.log(`🔧 Health Check: http://localhost:${PORT}/health`);
      console.log(`📊 API: http://localhost:${PORT}/api/checkboxes/range?start=0&end=10`);
      console.log(`🔐 Google Auth: http://localhost:${PORT}/auth/google`);
      console.log('');
      console.log('✅ Redis connected');
      console.log('✅ Socket.IO ready');
      console.log('✅ Authentication configured');
      console.log('');
      console.log('🚀 Ready for 1 million checkboxes!');
    });

    // Graceful shutdown
    process.on('SIGTERM', async () => {
      console.log('Shutting down gracefully...');
      await redis.quit();
      await publisher.quit();
      await subscriber.quit();
      process.exit(0);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

main();