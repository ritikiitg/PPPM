import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';

// Import routes
import authRoutes from './routes/auth.routes.js';
import capsuleRoutes from './routes/capsule.routes.js';
import userRoutes from './routes/user.routes.js';
import supportRoutes from './routes/support.routes.js';
import reminderRoutes from './routes/reminder.routes.js';
import { startScheduler } from './services/reminder.scheduler.js';

export const prisma = new PrismaClient();

const app = express();
const PORT = process.env.PORT || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// ---- Security Middleware ----
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
    },
  },
}));

app.use(cors({
  origin: FRONTEND_URL,
  credentials: true,
}));

// Global rate limit: 100 requests per minute per IP
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later.' },
});
app.use(globalLimiter);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

import path from 'path';

// ---- Serve Static Uploads (Local Fallback) ----
const uploadDir = path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
app.use('/uploads', express.static(uploadDir));

// ---- Health Check ----
app.get('/api/v1/health', (_req, res) => {
  res.json({ success: true, message: 'PPPM API is running', timestamp: new Date().toISOString() });
});

// ---- API Routes ----
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/capsules', capsuleRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/support', supportRoutes);
app.use('/api/v1/reminders', reminderRoutes);

// ---- Global Error Handler ----
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[ERROR]', err.message);
  const statusCode = (err as any).statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: statusCode === 500 ? 'Internal server error' : err.message,
  });
});

// ---- Start Server ----
async function main() {
  try {
    await prisma.$connect();
    console.log('[DB] Connected to database');

    app.listen(PORT, () => {
      console.log(`[SERVER] PPPM API running on http://localhost:${PORT}`);
      console.log(`[SERVER] Frontend expected at ${FRONTEND_URL}`);
    });
  } catch (error) {
    console.error('[FATAL] Failed to start server:', error);
    process.exit(1);
  }
}

main();

// Graceful shutdown
process.on('SIGTERM', async () => {
  await prisma.$disconnect();
  process.exit(0);
});
