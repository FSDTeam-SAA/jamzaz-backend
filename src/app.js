import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';

import { isDBConnected } from './config/db.js';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middlewares/error.js';
import adminRoutes from './modules/admin/admin.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import billingRoutes from './modules/billing/billing.routes.js';
import { stripeWebhookHandler } from './modules/billing/stripe.webhook.js';
import catalogRoutes from './modules/catalog/catalog.routes.js';
import contactRoutes from './modules/contact/contact.routes.js';
import contentRoutes from './modules/content/content.routes.js';
import pagesRoutes from './modules/pages/pages.routes.js';
import userRoutes from './modules/users/users.routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGINS, credentials: true }));
  // Stripe signs the exact bytes it sends, so this route needs the raw body
  // and must come before express.json().
  app.post('/api/billing/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), stripeWebhookHandler);

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  if (!env.isTest) app.use(morgan(env.isProduction ? 'combined' : 'dev'));

  app.get('/api/health', (_req, res) => {
    res.json({ success: true, message: 'OK', data: { status: 'ok', database: isDBConnected() ? 'up' : 'down' } });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/catalog', catalogRoutes);
  app.use('/api/pages', pagesRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/content', contentRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
