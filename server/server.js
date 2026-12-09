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
const authRoutes = require('./routes/authRoutes');
const assignmentRoutes = require('./routes/assignmentRoutes');
const subjectRoutes = require('./routes/subjectRoutes');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');

// Initialize Express App
const app = express();
app.set('trust proxy', 1);

// CORS Configuration
const corsOrigin = process.env.CORS_ORIGIN || '*';
const corsOptions = {
    origin: corsOrigin === '*' ? '*' : corsOrigin.split(',').map(o => o.trim()),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
};
app.use(cors(corsOptions));

// Body Parsers
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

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

// Catch 404 and forward to Centralized Error Handler
app.use(notFoundHandler);

// Centralized Error Handler
app.use(errorHandler);

// Start Server
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
    console.log(`[Server] Engineering Notes Hub backend listening on port ${PORT}`);
    console.log(`[Server] Mode: ${process.env.NODE_ENV || 'development'}`);
});

// Handle unhandled promise rejections gracefully
process.on('unhandledRejection', (err) => {
    console.error('[Unhandled Rejection]', err.message);
});

module.exports = { app, server };
