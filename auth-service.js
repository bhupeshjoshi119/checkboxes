import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import session from 'express-session';
import { v4 as uuidv4 } from 'uuid';

// Configuration
const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-in-production';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'your-google-client-id';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'your-google-client-secret';
const BASE_URL = process.env.BASE_URL || 'http://localhost:8000';

export class AuthService {
    constructor(redis) {
        this.redis = redis;
        this.setupPassport();
    }

    // Setup Passport strategies
    setupPassport() {
        // Local Strategy for email/password login
        passport.use(new LocalStrategy({
            usernameField: 'email',
            passwordField: 'password'
        }, async (email, password, done) => {
            try {
                const user = await this.getUserByEmail(email);
                if (!user) {
                    return done(null, false, { message: 'Invalid email or password' });
                }

                const isValidPassword = await bcrypt.compare(password, user.password);
                if (!isValidPassword) {
                    return done(null, false, { message: 'Invalid email or password' });
                }

                // Remove password from user object
                const { password: _, ...userWithoutPassword } = user;
                return done(null, userWithoutPassword);
            } catch (error) {
                return done(error);
            }
        }));

        // Google OAuth Strategy
        passport.use(new GoogleStrategy({
            clientID: GOOGLE_CLIENT_ID,
            clientSecret: GOOGLE_CLIENT_SECRET,
            callbackURL: `${BASE_URL}/auth/google/callback`
        }, async (accessToken, refreshToken, profile, done) => {
            try {
                // Check if user exists
                let user = await this.getUserByGoogleId(profile.id);
                
                if (!user) {
                    // Check if user exists by email
                    user = await this.getUserByEmail(profile.emails[0].value);
                    
                    if (user) {
                        // Link Google account to existing user
                        user.googleId = profile.id;
                        user.avatar = profile.photos[0]?.value;
                        await this.updateUser(user.id, user);
                    } else {
                        // Create new user
                        user = await this.createGoogleUser({
                            googleId: profile.id,
                            email: profile.emails[0].value,
                            firstName: profile.name.givenName,
                            lastName: profile.name.familyName,
                            avatar: profile.photos[0]?.value,
                            provider: 'google'
                        });
                    }
                }

                return done(null, user);
            } catch (error) {
                return done(error);
            }
        }));

        // Serialize/Deserialize user for session
        passport.serializeUser((user, done) => {
            done(null, user.id);
        });

        passport.deserializeUser(async (id, done) => {
            try {
                const user = await this.getUserById(id);
                done(null, user);
            } catch (error) {
                done(error);
            }
        });
    }

    // User management methods
    async createUser({ firstName, lastName, email, password }) {
        try {
            // Check if user already exists
            const existingUser = await this.getUserByEmail(email);
            if (existingUser) {
                throw new Error('User already exists with this email');
            }

            // Hash password
            const saltRounds = 12;
            const hashedPassword = await bcrypt.hash(password, saltRounds);

            // Create user object
            const user = {
                id: uuidv4(),
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                email: email.toLowerCase().trim(),
                password: hashedPassword,
                provider: 'local',
                avatar: null,
                googleId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                isActive: true,
                emailVerified: false,
                lastLogin: null
            };

            // Store in Redis
            await this.redis.hset(`user:${user.id}`, user);
            await this.redis.set(`email:${user.email}`, user.id);

            // Remove password from response
            const { password: _, ...userWithoutPassword } = user;
            return userWithoutPassword;
        } catch (error) {
            throw new Error(`Failed to create user: ${error.message}`);
        }
    }

    async createGoogleUser({ googleId, email, firstName, lastName, avatar, provider }) {
        try {
            const user = {
                id: uuidv4(),
                firstName: firstName || '',
                lastName: lastName || '',
                email: email.toLowerCase().trim(),
                password: null, // No password for OAuth users
                provider,
                avatar,
                googleId,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                isActive: true,
                emailVerified: true, // OAuth emails are considered verified
                lastLogin: new Date().toISOString()
            };

            // Store in Redis
            await this.redis.hset(`user:${user.id}`, user);
            await this.redis.set(`email:${user.email}`, user.id);
            if (googleId) {
                await this.redis.set(`google:${googleId}`, user.id);
            }

            return user;
        } catch (error) {
            throw new Error(`Failed to create Google user: ${error.message}`);
        }
    }

    async getUserById(id) {
        try {
            const user = await this.redis.hgetall(`user:${id}`);
            return Object.keys(user).length > 0 ? user : null;
        } catch (error) {
            throw new Error(`Failed to get user by ID: ${error.message}`);
        }
    }

    async getUserByEmail(email) {
        try {
            const userId = await this.redis.get(`email:${email.toLowerCase()}`);
            if (!userId) return null;
            return await this.getUserById(userId);
        } catch (error) {
            throw new Error(`Failed to get user by email: ${error.message}`);
        }
    }

    async getUserByGoogleId(googleId) {
        try {
            const userId = await this.redis.get(`google:${googleId}`);
            if (!userId) return null;
            return await this.getUserById(userId);
        } catch (error) {
            throw new Error(`Failed to get user by Google ID: ${error.message}`);
        }
    }

    async updateUser(id, updates) {
        try {
            const user = await this.getUserById(id);
            if (!user) {
                throw new Error('User not found');
            }

            const updatedUser = {
                ...user,
                ...updates,
                updatedAt: new Date().toISOString()
            };

            await this.redis.hset(`user:${id}`, updatedUser);
            return updatedUser;
        } catch (error) {
            throw new Error(`Failed to update user: ${error.message}`);
        }
    }

    async updateLastLogin(userId) {
        try {
            await this.updateUser(userId, { lastLogin: new Date().toISOString() });
        } catch (error) {
            console.error('Failed to update last login:', error);
        }
    }

    // JWT token methods
    generateJWT(user) {
        const payload = {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            provider: user.provider
        };

        return jwt.sign(payload, JWT_SECRET, { 
            expiresIn: '7d',
            issuer: 'million-checkboxes',
            audience: 'million-checkboxes-users'
        });
    }

    verifyJWT(token) {
        try {
            return jwt.verify(token, JWT_SECRET);
        } catch (error) {
            throw new Error('Invalid or expired token');
        }
    }

    // Session management
    async createSession(user) {
        try {
            const sessionId = uuidv4();
            const sessionData = {
                userId: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                avatar: user.avatar,
                provider: user.provider,
                createdAt: new Date().toISOString(),
                lastAccess: new Date().toISOString()
            };

            // Store session in Redis with 7 day expiration
            await this.redis.setex(`session:${sessionId}`, 7 * 24 * 60 * 60, JSON.stringify(sessionData));
            
            // Update last login
            await this.updateLastLogin(user.id);

            return sessionId;
        } catch (error) {
            throw new Error(`Failed to create session: ${error.message}`);
        }
    }

    async getSession(sessionId) {
        try {
            const sessionData = await this.redis.get(`session:${sessionId}`);
            if (!sessionData) return null;

            const session = JSON.parse(sessionData);
            
            // Update last access
            session.lastAccess = new Date().toISOString();
            await this.redis.setex(`session:${sessionId}`, 7 * 24 * 60 * 60, JSON.stringify(session));

            return session;
        } catch (error) {
            throw new Error(`Failed to get session: ${error.message}`);
        }
    }

    async destroySession(sessionId) {
        try {
            await this.redis.del(`session:${sessionId}`);
            return true;
        } catch (error) {
            throw new Error(`Failed to destroy session: ${error.message}`);
        }
    }

    // Validation methods
    validateSignupData({ firstName, lastName, email, password }) {
        const errors = [];

        // First name validation
        if (!firstName || firstName.trim().length < 2) {
            errors.push('First name must be at least 2 characters long');
        }

        // Last name validation
        if (!lastName || lastName.trim().length < 2) {
            errors.push('Last name must be at least 2 characters long');
        }

        // Email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email || !emailRegex.test(email)) {
            errors.push('Please provide a valid email address');
        }

        // Password validation
        if (!password || password.length < 8) {
            errors.push('Password must be at least 8 characters long');
        }

        if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password)) {
            errors.push('Password must contain at least one uppercase letter, one lowercase letter, and one number');
        }

        return errors;
    }

    validateLoginData({ email, password }) {
        const errors = [];

        if (!email) {
            errors.push('Email is required');
        }

        if (!password) {
            errors.push('Password is required');
        }

        return errors;
    }

    // Middleware
    requireAuth() {
        return async (req, res, next) => {
            try {
                const token = req.headers.authorization?.replace('Bearer ', '') || 
                             req.query.token || 
                             req.cookies?.token;

                if (!token) {
                    return res.status(401).json({ 
                        success: false, 
                        error: 'Authentication required' 
                    });
                }

                const decoded = this.verifyJWT(token);
                const user = await this.getUserById(decoded.id);

                if (!user || !user.isActive) {
                    return res.status(401).json({ 
                        success: false, 
                        error: 'Invalid or inactive user' 
                    });
                }

                req.user = user;
                next();
            } catch (error) {
                return res.status(401).json({ 
                    success: false, 
                    error: 'Invalid authentication token' 
                });
            }
        };
    }

    optionalAuth() {
        return async (req, res, next) => {
            try {
                const token = req.headers.authorization?.replace('Bearer ', '') || 
                             req.query.token || 
                             req.cookies?.token;

                if (token) {
                    const decoded = this.verifyJWT(token);
                    const user = await this.getUserById(decoded.id);
                    
                    if (user && user.isActive) {
                        req.user = user;
                    }
                }
                
                next();
            } catch (error) {
                // Continue without authentication
                next();
            }
        };
    }

    // Express session configuration
    getSessionConfig() {
        return session({
            secret: JWT_SECRET,
            resave: false,
            saveUninitialized: false,
            cookie: {
                secure: process.env.NODE_ENV === 'production',
                httpOnly: true,
                maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
            }
        });
    }
}