import express from 'express';
import passport from 'passport';
import { AuthService } from './auth-service.js';

export function createAuthRoutes(redis) {
    const router = express.Router();
    const authService = new AuthService(redis);

    // Signup endpoint
    router.post('/signup', async (req, res) => {
        try {
            const { firstName, lastName, email, password } = req.body;

            // Validate input
            const validationErrors = authService.validateSignupData({ firstName, lastName, email, password });
            if (validationErrors.length > 0) {
                return res.status(400).json({
                    success: false,
                    error: 'Validation failed',
                    details: validationErrors
                });
            }

            // Create user
            const user = await authService.createUser({ firstName, lastName, email, password });

            // Generate JWT token
            const token = authService.generateJWT(user);

            // Create session
            const sessionId = await authService.createSession(user);

            res.status(201).json({
                success: true,
                message: 'User created successfully',
                data: {
                    user: {
                        id: user.id,
                        firstName: user.firstName,
                        lastName: user.lastName,
                        email: user.email,
                        avatar: user.avatar,
                        provider: user.provider,
                        createdAt: user.createdAt
                    },
                    token,
                    sessionId
                }
            });
        } catch (error) {
            console.error('Signup error:', error);
            res.status(400).json({
                success: false,
                error: error.message
            });
        }
    });

    // Login endpoint
    router.post('/login', async (req, res) => {
        try {
            const { email, password } = req.body;

            // Validate input
            const validationErrors = authService.validateLoginData({ email, password });
            if (validationErrors.length > 0) {
                return res.status(400).json({
                    success: false,
                    error: 'Validation failed',
                    details: validationErrors
                });
            }

            // Authenticate user
            const user = await authService.getUserByEmail(email);
            if (!user) {
                return res.status(401).json({
                    success: false,
                    error: 'Invalid email or password'
                });
            }

            // Check password
            const bcrypt = await import('bcryptjs');
            const isValidPassword = await bcrypt.default.compare(password, user.password);
            if (!isValidPassword) {
                return res.status(401).json({
                    success: false,
                    error: 'Invalid email or password'
                });
            }

            // Generate JWT token
            const token = authService.generateJWT(user);

            // Create session
            const sessionId = await authService.createSession(user);

            res.json({
                success: true,
                message: 'Login successful',
                data: {
                    user: {
                        id: user.id,
                        firstName: user.firstName,
                        lastName: user.lastName,
                        email: user.email,
                        avatar: user.avatar,
                        provider: user.provider,
                        lastLogin: user.lastLogin
                    },
                    token,
                    sessionId
                }
            });
        } catch (error) {
            console.error('Login error:', error);
            res.status(500).json({
                success: false,
                error: 'Login failed'
            });
        }
    });

    // Google OAuth initiation
    router.get('/google', 
        passport.authenticate('google', { 
            scope: ['profile', 'email'] 
        })
    );

    // Google OAuth callback
    router.get('/google/callback',
        passport.authenticate('google', { failureRedirect: '/login?error=oauth_failed' }),
        async (req, res) => {
            try {
                const user = req.user;
                
                // Generate JWT token
                const token = authService.generateJWT(user);

                // Create session
                const sessionId = await authService.createSession(user);

                // Redirect to frontend with token and session
                const redirectUrl = `/?token=${token}&sessionId=${sessionId}&user=${encodeURIComponent(user.firstName + ' ' + user.lastName)}`;
                res.redirect(redirectUrl);
            } catch (error) {
                console.error('Google OAuth callback error:', error);
                res.redirect('/login?error=oauth_callback_failed');
            }
        }
    );

    // Logout endpoint
    router.post('/logout', async (req, res) => {
        try {
            const { sessionId } = req.body;
            const token = req.headers.authorization?.replace('Bearer ', '');

            if (sessionId) {
                await authService.destroySession(sessionId);
            }

            // Logout from passport session
            req.logout((err) => {
                if (err) {
                    console.error('Passport logout error:', err);
                }
            });

            res.json({
                success: true,
                message: 'Logged out successfully'
            });
        } catch (error) {
            console.error('Logout error:', error);
            res.status(500).json({
                success: false,
                error: 'Logout failed'
            });
        }
    });

    // Get current user
    router.get('/me', authService.optionalAuth(), async (req, res) => {
        try {
            // Check for session ID in query params
            const sessionId = req.query.sessionId || req.query.session;
            
            let user = req.user;

            // If no user from JWT, try session
            if (!user && sessionId) {
                const session = await authService.getSession(sessionId);
                if (session) {
                    user = await authService.getUserById(session.userId);
                }
            }

            if (!user) {
                return res.json({
                    success: true,
                    authenticated: false,
                    user: null
                });
            }

            res.json({
                success: true,
                authenticated: true,
                user: {
                    id: user.id,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    avatar: user.avatar,
                    provider: user.provider,
                    lastLogin: user.lastLogin
                }
            });
        } catch (error) {
            console.error('Get user error:', error);
            res.status(500).json({
                success: false,
                error: 'Failed to get user information'
            });
        }
    });

    // Update profile
    router.put('/profile', authService.requireAuth(), async (req, res) => {
        try {
            const { firstName, lastName } = req.body;
            const userId = req.user.id;

            const updates = {};
            if (firstName) updates.firstName = firstName.trim();
            if (lastName) updates.lastName = lastName.trim();

            if (Object.keys(updates).length === 0) {
                return res.status(400).json({
                    success: false,
                    error: 'No valid fields to update'
                });
            }

            const updatedUser = await authService.updateUser(userId, updates);

            res.json({
                success: true,
                message: 'Profile updated successfully',
                user: {
                    id: updatedUser.id,
                    firstName: updatedUser.firstName,
                    lastName: updatedUser.lastName,
                    email: updatedUser.email,
                    avatar: updatedUser.avatar,
                    provider: updatedUser.provider
                }
            });
        } catch (error) {
            console.error('Profile update error:', error);
            res.status(500).json({
                success: false,
                error: 'Failed to update profile'
            });
        }
    });

    // Change password
    router.put('/password', authService.requireAuth(), async (req, res) => {
        try {
            const { currentPassword, newPassword } = req.body;
            const user = req.user;

            // Check if user has a password (not OAuth user)
            if (!user.password) {
                return res.status(400).json({
                    success: false,
                    error: 'Cannot change password for OAuth users'
                });
            }

            // Validate current password
            const bcrypt = await import('bcryptjs');
            const isValidPassword = await bcrypt.default.compare(currentPassword, user.password);
            if (!isValidPassword) {
                return res.status(400).json({
                    success: false,
                    error: 'Current password is incorrect'
                });
            }

            // Validate new password
            const validationErrors = authService.validateSignupData({ 
                firstName: 'temp', 
                lastName: 'temp', 
                email: 'temp@temp.com', 
                password: newPassword 
            }).filter(error => error.includes('Password'));

            if (validationErrors.length > 0) {
                return res.status(400).json({
                    success: false,
                    error: 'Password validation failed',
                    details: validationErrors
                });
            }

            // Hash new password
            const hashedPassword = await bcrypt.default.hash(newPassword, 12);

            // Update password
            await authService.updateUser(user.id, { password: hashedPassword });

            res.json({
                success: true,
                message: 'Password changed successfully'
            });
        } catch (error) {
            console.error('Password change error:', error);
            res.status(500).json({
                success: false,
                error: 'Failed to change password'
            });
        }
    });

    // Get user stats (for admin or user dashboard)
    router.get('/stats', authService.requireAuth(), async (req, res) => {
        try {
            const user = req.user;
            
            // Get user's checkbox interactions (if any)
            // This would integrate with your checkbox system
            
            res.json({
                success: true,
                stats: {
                    userId: user.id,
                    joinDate: user.createdAt,
                    lastLogin: user.lastLogin,
                    provider: user.provider,
                    // Add more stats as needed
                    checkboxInteractions: 0, // Placeholder
                    totalSessions: 1 // Placeholder
                }
            });
        } catch (error) {
            console.error('Stats error:', error);
            res.status(500).json({
                success: false,
                error: 'Failed to get user stats'
            });
        }
    });

    return { router, authService };
}