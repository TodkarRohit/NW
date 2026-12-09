const { isValidGoogleDriveUrl } = require('../utils/driveValidator');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

/**
 * Validate registration request body
 */
const validateRegister = (req, res, next) => {
    let { username, password, confirmPassword, email, name, full_name } = req.body;

    if (!username || typeof username !== 'string' || !username.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Username is required.'
        });
    }

    username = username.trim();

    if (username.length < 3 || username.length > 20) {
        return res.status(400).json({
            success: false,
            message: 'Username must be between 3 and 20 characters.'
        });
    }

    if (!USERNAME_REGEX.test(username)) {
        return res.status(400).json({
            success: false,
            message: 'Username may only contain letters, numbers, and underscores.'
        });
    }

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
        return res.status(400).json({
            success: false,
            message: 'Please enter a valid email address.'
        });
    }

    const cleanName = typeof (name || full_name) === 'string' ? (name || full_name).trim() : '';
    if (!cleanName) {
        return res.status(400).json({
            success: false,
            message: 'Full name is required.'
        });
    }

    if (!password || typeof password !== 'string') {
        return res.status(400).json({
            success: false,
            message: 'Password is required.'
        });
    }

    if (password.length < 10) {
        return res.status(400).json({
            success: false,
            message: 'Password must be at least 10 characters long.'
        });
    }

    if (typeof confirmPassword !== 'string' || confirmPassword !== password) {
        return res.status(400).json({
            success: false,
            message: 'Passwords do not match.'
        });
    }

    if (req.body.password_hash || req.body.passwordHash) {
        return res.status(400).json({
            success: false,
            message: 'Invalid registration payload.'
        });
    }

    req.body.username = username;
    req.body.email = cleanEmail;
    req.body.name = cleanName;
    next();
};

/**
 * Validate login request body
 */
const validateLogin = (req, res, next) => {
    let { username, password } = req.body;

    if (!username || typeof username !== 'string' || !username.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Username is required'
        });
    }

    if (!password || typeof password !== 'string') {
        return res.status(400).json({
            success: false,
            message: 'Password is required'
        });
    }

    req.body.username = username.trim();
    next();
};

/**
 * Validate Resource creation request body & Google Drive link
 */
const validateResource = (req, res, next) => {
    const { title, subject, googleDriveUrl } = req.body;

    if (!title || typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Resource title is required'
        });
    }

    if (!subject || typeof subject !== 'string' || !subject.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Subject is required'
        });
    }

    if (!googleDriveUrl || typeof googleDriveUrl !== 'string' || !googleDriveUrl.trim()) {
        return res.status(400).json({
            success: false,
            message: 'Google Drive URL is required'
        });
    }

    if (!isValidGoogleDriveUrl(googleDriveUrl)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid Google Drive URL. Only standard Google Drive or Google Docs sharing links are permitted.'
        });
    }

    next();
};

module.exports = {
    validateRegister,
    validateLogin,
    validateResource
};
