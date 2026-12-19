import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { env } from './env.js';
import { HttpError } from './lib/errors.js';
import { publicRouter } from './routes/public.js';
import { meRouter } from './routes/me.js';
import { adminRouter } from './routes/admin.js';
import { officialsRouter } from './routes/officials.js';
import { postsRouter } from './routes/posts.js';
import { chatsRouter } from './routes/chats.js';
import { reportsRouter } from './routes/reports.js';
import { alertsRouter } from './routes/alerts.js';
import { searchRouter } from './routes/search.js';
import { requestsRouter } from './routes/requests.js';
import { residentReportsRouter } from './routes/residentReports.js';
import { programsRouter } from './routes/programs.js';
import { contactRouter } from './routes/contact.js';
import { protectionRouter } from './routes/protection.js';
import { operationsRouter } from './routes/operations.js';
import { communityRouter } from './routes/community.js';
import { photosRouter } from './routes/photos.js';
import { messagesRouter } from './routes/messages.js';
import { stockRouter } from './routes/stock.js';
import { badgesRouter } from './routes/badges.js';
import { extrasRouter } from './routes/extras.js';
import { fundsRouter } from './routes/funds.js';
import { residentIdsRouter } from './routes/residentIds.js';
import { populationRouter } from './routes/population.js';
import { toolsRouter } from './routes/tools.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Render and similar hosts sit behind one proxy; needed for real client IPs in rate limits and audit logs.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.clientOrigins, credentials: false }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api', publicRouter, meRouter, adminRouter, officialsRouter, postsRouter, chatsRouter, reportsRouter, alertsRouter, searchRouter, requestsRouter, residentReportsRouter, programsRouter, contactRouter, protectionRouter, operationsRouter, communityRouter, extrasRouter, fundsRouter, residentIdsRouter, populationRouter, toolsRouter, photosRouter, messagesRouter, stockRouter, badgesRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      if (err.status >= 500) console.error(err, (err as { cause?: unknown }).cause);
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof multer.MulterError) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large.' : 'The upload could not be read.';
      res.status(400).json({ error: message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return app;
}
