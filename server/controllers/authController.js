const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const supabaseAdmin = require('../config/supabaseAdmin');
const { generateToken } = require('../utils/tokenUtils');

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Check if a stored hash is a legacy 64-char hex SHA-256 hash (for transparent migration)
 */
function isLegacySha256Hash(hash) {
    return typeof hash === 'string' && /^[a-f0-9]{64}$/i.test(hash);
}

/**
 * Constant-time verification for legacy SHA-256 hashes during one-time migration to bcrypt
 */
function verifyLegacySha256(password, storedHex) {
    const computedHex = crypto.createHash('sha256').update(String(password)).digest('hex');
    const a = Buffer.from(computedHex, 'hex');
    const b = Buffer.from(String(storedHex).toLowerCase(), 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/**
 * @desc    Register a new user in Supabase public.users table
 * @route   POST /api/auth/register
 * @access  Public
 */
const register = async (req, res, next) => {
    try {
        const username = String(req.body.username || '').trim();
        const password = String(req.body.password || '');
        const name = String(req.body.name || req.body.full_name || username).trim();
        const email = String(req.body.email || '').trim().toLowerCase();

        // Check if username already exists in Supabase public.users table
        const { data: existingByUsername, error: checkUnameErr } = await supabaseAdmin
            .from('users')
            .select('username')
            .eq('username', username);

        if (checkUnameErr) {
            console.error('[authController] Check existing username error:', checkUnameErr.message);
        }

        if (existingByUsername && existingByUsername.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'Username is already taken. Please choose a different username.'
            });
        }

        // Check if email already exists
        if (email) {
            const { data: existingByEmail, error: checkEmailErr } = await supabaseAdmin
                .from('users')
                .select('username')
                .eq('email', email);

            if (checkEmailErr) {
                console.error('[authController] Check existing email error:', checkEmailErr.message);
            }

            if (existingByEmail && existingByEmail.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: 'Email address is already registered. Please log in instead.'
                });
            }
        }

        const password_hash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

        // Insert new user record into public.users (always non-admin)
        const { data: insertedUsers, error: insertErr } = await supabaseAdmin
            .from('users')
            .insert([{
                username: username,
                password_hash: password_hash,
                full_name: name,
                email: email,
                is_admin: false,
                login_count: 1,
                last_login_at: new Date().toISOString()
            }])
            .select('username, email, full_name, is_admin');

        if (insertErr) {
            console.error('[authController] User registration insert error:', insertErr.message);
            if (insertErr.code === '23505') {
                return res.status(409).json({
                    success: false,
                    message: 'Username or email is already registered.'
                });
            }
            return res.status(500).json({
                success: false,
                message: 'Failed to register user account.'
            });
        }

        const newUser = insertedUsers[0];
        const sessionUser = {
            id: newUser.username,
            username: newUser.username,
            email: newUser.email || '',
            name: newUser.full_name || newUser.username,
            is_admin: false,
            role: 'user'
        };

        const token = generateToken(sessionUser);

        res.status(201).json({
            success: true,
            message: 'User registered successfully',
            token,
            user: sessionUser
        });
    } catch (err) {
        next(err);
    }
};

/**
 * @desc    Authenticate user & get token using server-side bcrypt verification
 * @route   POST /api/auth/login
 * @access  Public
 */
const login = async (req, res, next) => {
    try {
        const cleanId = String(req.body.username || req.body.email || '').trim();
        const password = String(req.body.password || '');

        if (!cleanId || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please enter your username/email and password.'
            });
        }

        // Reject client-prehashed payloads if any unexpected hash field is passed
        if (req.body.password_hash || req.body.passwordHash) {
            return res.status(400).json({
                success: false,
                message: 'Invalid authentication payload.'
            });
        }

        // Look up user by username first, then by email (safe parameterized .eq queries)
        let u = null;
        const { data: byUsername, error: unameErr } = await supabaseAdmin
            .from('users')
            .select('username, email, full_name, is_admin, password_hash')
            .eq('username', cleanId)
            .limit(1);

        if (unameErr) {
            console.error('[authController] Login username lookup error:', unameErr.message);
            return res.status(500).json({ success: false, message: 'Authentication service error.' });
        }

        if (byUsername && byUsername.length > 0) {
            u = byUsername[0];
        } else {
            const { data: byEmail, error: emailErr } = await supabaseAdmin
                .from('users')
                .select('username, email, full_name, is_admin, password_hash')
                .eq('email', cleanId.toLowerCase())
                .limit(1);

            if (emailErr) {
                console.error('[authController] Login email lookup error:', emailErr.message);
                return res.status(500).json({ success: false, message: 'Authentication service error.' });
            }
            if (byEmail && byEmail.length > 0) {
                u = byEmail[0];
            }
        }

        if (!u || !u.password_hash) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username or password.'
            });
        }

        let passwordValid = false;
        let needsBcryptUpgrade = false;

        if (u.password_hash.startsWith('$2a$') || u.password_hash.startsWith('$2b$') || u.password_hash.startsWith('$2y$')) {
            passwordValid = await bcrypt.compare(password, u.password_hash);
        } else if (isLegacySha256Hash(u.password_hash)) {
            passwordValid = verifyLegacySha256(password, u.password_hash);
            needsBcryptUpgrade = passwordValid;
        }

        if (!passwordValid) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username or password.'
            });
        }

        // Transparently upgrade legacy SHA-256 password hash to salted bcrypt on successful login
        const updateFields = { last_login_at: new Date().toISOString() };
        if (needsBcryptUpgrade) {
            updateFields.password_hash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
        }
        supabaseAdmin.from('users').update(updateFields).eq('username', u.username).then(() => {}).catch(() => {});

        const isAdmin = u.is_admin === true || u.is_admin === 'true';

        const sessionUser = {
            id: u.username,
            username: u.username,
            email: u.email || '',
            name: u.full_name || u.username,
            is_admin: isAdmin,
            role: isAdmin ? 'admin' : 'user'
        };

        const token = generateToken(sessionUser);

        res.status(200).json({
            success: true,
            message: 'Login successful',
            token,
            user: sessionUser
        });
    } catch (err) {
        next(err);
    }
};

/**
 * @desc    Logout user (client-side clears token)
 * @route   POST /api/auth/logout
 * @access  Public / Optional Auth
 */
const logout = async (req, res) => {
    res.status(200).json({
        success: true,
        message: 'Logged out successfully'
    });
};

/**
 * @desc    Get currently logged in user profile
 * @route   GET /api/auth/me
 * @access  Private
 */
const getMe = async (req, res) => {
    res.status(200).json({
        success: true,
        user: req.user
    });
};

module.exports = {
    register,
    login,
    logout,
    getMe
};
