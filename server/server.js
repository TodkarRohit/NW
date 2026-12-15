const path = require('path');
const dotenv = require('dotenv');

// Load environment variables from .env file
dotenv.config({ path: path.join(__dirname, '.env') });

if (!process.env.JWT_SECRET || !String(process.env.JWT_SECRET).trim()) {
    console.error('[FATAL] Missing JWT_SECRET environment variable. Please configure JWT_SECRET in your server environment (.env / Render).');
    process.exit(1);
}

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const authRoutes = require('./routes/authRoutes');
const assignmentRoutes = require('./routes/assignmentRoutes');
const subjectRoutes = require('./routes/subjectRoutes');
const catalogRoutes = require('./routes/catalogRoutes');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');

// Initialize Express App
const app = express();
app.set('trust proxy', 1);

// Security Headers
app.use(helmet());

// CORS Configuration (Cloudflare Workers + GitHub Pages + local development + explicit env allowlist)
const defaultAllowedOrigins = [
    'https://notes.nmietworks.workers.dev',
    'https://todkarrohit.github.io',
    'http://localhost:3000',
    'http://localhost:5000',
    'http://localhost:5500',
    'http://localhost:8080',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:5000',
    'http://127.0.0.1:5500',
    'http://127.0.0.1:8080'
];
const envOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map(o => o.trim().replace(/\/+$/, ''))
    .filter(o => o && o !== '*');
const allowedOrigins = new Set([...defaultAllowedOrigins, ...envOrigins]);

const corsOptions = {
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cache-Control', 'Pragma', 'If-None-Match', 'X-Client-Session'],
    credentials: true
};
app.use(cors(corsOptions));

// Body Parsers (headroom for multi-subject edits; catalog sanitizer prevents base64 bloat)
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Root / Health Check API
app.get('/api/health', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'Engineering Notes Hub API is online and running securely.',
        timestamp: new Date().toISOString()
    });
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/catalog', catalogRoutes);

// Catch 404 and forward to Centralized Error Handler
app.use(notFoundHandler);

// Centralized Error Handler
app.use(errorHandler);

// Start Server only when invoked directly (allows importing { app } in tests)
if (require.main === module) {
    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => {
        console.log(`[Server] Engineering Notes Hub backend listening on port ${PORT}`);
        console.log(`[Server] Mode: ${process.env.NODE_ENV || 'development'}`);
    });
}

// Handle unhandled promise rejections gracefully
process.on('unhandledRejection', (err) => {
    console.error('[Unhandled Rejection]', err.message);
});

module.exports = { app };
