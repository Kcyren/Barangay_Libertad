// Vercel serverless entry: the whole Express API runs as one function at /api/*.
// `npm run build` compiles server/src to server/dist before Vercel bundles this file.
import { createApp } from '../server/dist/app.js';

export default createApp();
