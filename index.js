import http from 'node:http'
import express from 'express'
import path from 'node:path';
import { Server } from 'socket.io'
import { publisher, subscriber, redis } from './redis-connection.js';
import { createAuthRoutes } from './auth-routes.js';
import passport from 'passport';
import session from 'express-session';

const CHECKBOXE_SIZE = 1000000; // Increased to 1 million
const CHECKBOX_STATE_KEY = 'checkboxes-state';

async function main() {
    const PORT = process.env.PORT || 8000;
    
    const app = express()
    const server = http.createServer(app);
    const io = new Server(server, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"]
        }
    });

    // Middleware
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    
    // Session configuration
    app.use(session({
        secret: process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-in-production',
        resave: false,
        saveUninitialized: false,
        cookie: {
            secure: process.env.NODE_ENV === 'production',
            httpOnly: true,
            maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
        }
    }));

    // Passport middleware
    app.use(passport.initialize());
    app.use(passport.session());

    // Static files
    app.use(express.static(path.resolve('./public')));

    // Authentication routes
    const { router: authRouter, authService } = createAuthRoutes(redis);
    app.use('/auth', authRouter);

    await subscriber.subscribe('internal-server:checkbox:change')

    subscriber.on('message', (channel, message) => {
        if (channel === 'internal-server:checkbox:change') {
            const { index, checked, userId, timestamp } = JSON.parse(message);
            console.log(`📡 Broadcasting update: checkbox ${index} = ${checked} by user ${userId}`);
            io.emit(`server:checkbox:change`, { index, checked, userId, timestamp })
        }
    })

    // Socket.IO handlers with authentication
    io.on('connection', async (socket) => {
        console.log(`✅ Socket connected: ${socket.id}`)
        
        // Handle authentication
        socket.on('authenticate', async (data) => {
            try {
                const { token, sessionId } = data;
                let user = null;

                if (token) {
                    try {
                        const decoded = authService.verifyJWT(token);
                        user = await authService.getUserById(decoded.id);
                    } catch (error) {
                        console.log('Invalid JWT token');
                    }
                }

                if (!user && sessionId) {
                    const session = await authService.getSession(sessionId);
                    if (session) {
                        user = await authService.getUserById(session.userId);
                    }
                }

                if (user) {
                    socket.userId = user.id;
                    socket.userEmail = user.email;
                    socket.userName = `${user.firstName} ${user.lastName}`;
                    socket.isAuthenticated = true;
                    console.log(`🔐 Socket ${socket.id} authenticated as ${socket.userName}`);
                } else {
                    socket.userId = socket.handshake.address;
                    socket.isAuthenticated = false;
                    console.log(`👤 Socket ${socket.id} connected as anonymous`);
                }

                socket.emit('authentication_status', {
                    authenticated: socket.isAuthenticated,
                    user: socket.isAuthenticated ? {
                        id: socket.userId,
                        name: socket.userName,
                        email: socket.userEmail
                    } : null
                });
            } catch (error) {
                console.error('Authentication error:', error);
                socket.emit('authentication_error', { error: 'Authentication failed' });
            }
        });
        
        socket.on('client:checkbox:change', async (data) => {
            try {
                console.log(`📝 Checkbox change from ${socket.id} (${socket.userName || 'anonymous'}):`, data)
                
                const { index, checked } = data;
                const userId = socket.userId || socket.handshake.address;
                const timestamp = Date.now();

                // Check for movie booking state (first interaction)
                const userBookingKey = `user_booking:${userId}`;
                const hasInteracted = await redis.get(userBookingKey);
                
                if (!hasInteracted && checked) {
                    // First interaction - set movie booking state
                    await redis.setex(userBookingKey, 86400, 'true'); // 24 hours
                    socket.emit('movie_booked', {
                        message: '🎬 Movie is booked! You can only check more boxes, not uncheck them.',
                        canUncheck: false
                    });
                } else if (hasInteracted && !checked) {
                    // Prevent unchecking if movie is booked
                    socket.emit('action_blocked', {
                        message: 'Cannot uncheck - movie is already booked!',
                        checkboxId: index,
                        originalValue: true
                    });
                    return;
                }

                // Update checkbox state
                const existingState = await redis.get(CHECKBOX_STATE_KEY)

                if (existingState) {
                    const remoteData = JSON.parse(existingState)
                    remoteData[data.index] = data.checked
                    await redis.set(CHECKBOX_STATE_KEY, JSON.stringify(remoteData))
                } else {
                    const newState = new Array(CHECKBOXE_SIZE).fill(false)
                    newState[data.index] = data.checked
                    await redis.set(CHECKBOX_STATE_KEY, JSON.stringify(newState))
                }

                // Publish update with user info
                const updateData = {
                    ...data,
                    userId,
                    userName: socket.userName || 'Anonymous',
                    isAuthenticated: socket.isAuthenticated || false,
                    timestamp
                };

                await publisher.publish('internal-server:checkbox:change',
                    JSON.stringify(updateData)
                )
            } catch (error) {
                console.error('❌ Error updating checkbox:', error);
                socket.emit('error', { message: 'Failed to update checkbox' });
            }
        })

        socket.on('disconnect', () => {
            console.log(`❌ Socket disconnected: ${socket.id} (${socket.userName || 'anonymous'})`);
        });
    })

    // API Routes
    app.get('/health', (req, res) => {
        console.log("🔧 Health check requested")
        return res.json({ 
            healthy: true, 
            timestamp: Date.now(),
            checkboxes: CHECKBOXE_SIZE,
            version: "3.0.0",
            features: {
                authentication: true,
                googleOAuth: true,
                movieBooking: true,
                realTimeSync: true
            }
        })
    })

    // Enhanced checkboxes endpoint with range support
    app.get('/checkboxes', async (req, res) => {
        try {
            const existingState = await redis.get(CHECKBOX_STATE_KEY)
            if (existingState) {
                const remoteData = JSON.parse(existingState)
                return res.json({ checkboxes: remoteData })
            }
            return res.json({ checkboxes: new Array(CHECKBOXE_SIZE).fill(false) })
        } catch (e) {
            console.log('❌ Error getting checkboxes:', e)
            return res.json({ checkboxes: new Array(CHECKBOXE_SIZE).fill(false) })
        }
    });

    // New API endpoint for range queries with authentication
    app.get('/api/checkboxes/range', authService.optionalAuth(), async (req, res) => {
        try {
            const start = parseInt(req.query.start) || 0;
            const end = parseInt(req.query.end) || 999;
            
            if (start < 0 || end >= CHECKBOXE_SIZE || start > end) {
                return res.status(400).json({ 
                    success: false, 
                    error: 'Invalid range' 
                });
            }

            const existingState = await redis.get(CHECKBOX_STATE_KEY)
            let checkboxes;
            
            if (existingState) {
                const allCheckboxes = JSON.parse(existingState);
                checkboxes = allCheckboxes.slice(start, end + 1);
            } else {
                checkboxes = new Array(end - start + 1).fill(false);
            }

            res.json({
                success: true,
                data: {
                    start,
                    end,
                    checkboxes,
                    timestamp: Date.now(),
                    user: req.user ? {
                        id: req.user.id,
                        name: `${req.user.firstName} ${req.user.lastName}`
                    } : null
                }
            });
        } catch (error) {
            console.error('❌ Range query error:', error);
            res.status(500).json({ 
                success: false, 
                error: 'Internal server error' 
            });
        }
    });

    // Update single checkbox with authentication and movie booking logic
    app.patch('/api/checkboxes/:id', authService.optionalAuth(), async (req, res) => {
        try {
            const checkboxId = parseInt(req.params.id);
            const { value } = req.body;

            if (isNaN(checkboxId) || checkboxId < 0 || checkboxId >= CHECKBOXE_SIZE) {
                return res.status(400).json({ 
                    success: false, 
                    error: 'Invalid checkbox ID' 
                });
            }

            if (typeof value !== 'boolean') {
                return res.status(400).json({ 
                    success: false, 
                    error: 'Value must be boolean' 
                });
            }

            const userId = req.user?.id || req.ip;
            const userName = req.user ? `${req.user.firstName} ${req.user.lastName}` : 'Anonymous';

            // Check for movie booking state
            const userBookingKey = `user_booking:${userId}`;
            const hasInteracted = await redis.get(userBookingKey);
            
            if (!hasInteracted && value) {
                // First interaction - set movie booking state
                await redis.setex(userBookingKey, 86400, 'true'); // 24 hours
            } else if (hasInteracted && !value) {
                // Prevent unchecking if movie is booked
                return res.status(403).json({
                    success: false,
                    error: 'Cannot uncheck - movie is already booked!',
                    movieBooked: true
                });
            }

            // Update state
            const existingState = await redis.get(CHECKBOX_STATE_KEY);
            let checkboxes;
            
            if (existingState) {
                checkboxes = JSON.parse(existingState);
            } else {
                checkboxes = new Array(CHECKBOXE_SIZE).fill(false);
            }
            
            checkboxes[checkboxId] = value;
            await redis.set(CHECKBOX_STATE_KEY, JSON.stringify(checkboxes));

            // Broadcast update
            const update = {
                index: checkboxId,
                checked: value,
                userId,
                userName,
                isAuthenticated: !!req.user,
                timestamp: Date.now()
            };

            await publisher.publish('internal-server:checkbox:change', JSON.stringify(update));

            res.json({
                success: true,
                data: {
                    checkboxId,
                    value,
                    userId,
                    userName,
                    timestamp: Date.now(),
                    movieBooked: !!hasInteracted
                }
            });
        } catch (error) {
            console.error('❌ Update error:', error);
            res.status(500).json({ 
                success: false, 
                error: 'Internal server error' 
            });
        }
    });

    // Get user's movie booking status
    app.get('/api/user/booking-status', authService.optionalAuth(), async (req, res) => {
        try {
            const userId = req.user?.id || req.ip;
            const userBookingKey = `user_booking:${userId}`;
            const hasInteracted = await redis.get(userBookingKey);

            res.json({
                success: true,
                data: {
                    movieBooked: !!hasInteracted,
                    canUncheck: !hasInteracted,
                    userId: req.user?.id || null,
                    isAuthenticated: !!req.user
                }
            });
        } catch (error) {
            console.error('❌ Booking status error:', error);
            res.status(500).json({
                success: false,
                error: 'Failed to get booking status'
            });
        }
    });

    // Redirect root to auth page
    app.get('/', (req, res) => {
        res.redirect('/auth.html');
    });

    server.listen(PORT, () => {
        console.log('🎯 Million Checkboxes Server Started!');
        console.log('');
        console.log(`🌐 Frontend: http://localhost:${PORT}`);
        console.log(`🔐 Authentication: http://localhost:${PORT}/auth.html`);
        console.log(`🎮 Advanced UI: http://localhost:${PORT}/app.html`);
        console.log(`📊 Simple UI: http://localhost:${PORT}/index.html`);
        console.log(`🔧 Health Check: http://localhost:${PORT}/health`);
        console.log(`📡 API Test: http://localhost:${PORT}/api/checkboxes/range?start=0&end=10`);
        console.log('');
        console.log(`✅ Supporting ${CHECKBOXE_SIZE.toLocaleString()} checkboxes`);
        console.log('✅ Real-time WebSocket ready');
        console.log('✅ Redis connected');
        console.log('✅ Authentication system active');
        console.log('✅ Google OAuth configured');
        console.log('✅ Movie booking logic enabled');
        console.log('');
        console.log('🚀 Ready for your class demo!');
        console.log('');
        console.log('📋 Demo URLs:');
        console.log('   🔐 Start here: http://localhost:8000/auth.html');
        console.log('   🎮 Main app:   http://localhost:8000/app.html');
        console.log('   📊 Simple:     http://localhost:8000/index.html');
    })
}

main().catch(console.error);