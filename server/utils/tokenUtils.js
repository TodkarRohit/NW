const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || !String(JWT_SECRET).trim()) {
    throw new Error('[FATAL] JWT_SECRET environment variable is required. Set a strong JWT_SECRET in your server environment before starting the server.');
}

/**
 * Generate a signed JWT token for a user
 * @param {object} user - User document or payload object with username
 * @returns {string} - JWT Token
 */
function generateToken(user) {
    const username = (typeof user === 'object' && user) ? (user.username || user.id) : String(user);
    return jwt.sign(
        {
            id: username,
            username: username
        },
        JWT_SECRET,
        {
            expiresIn: '24h'
        }
    );
}

/**
 * Verify a JWT token
 * @param {string} token - JWT Token
 * @returns {object} - Decoded payload
 */
function verifyToken(token) {
    return jwt.verify(token, JWT_SECRET);
}

module.exports = {
    generateToken,
    verifyToken
};
