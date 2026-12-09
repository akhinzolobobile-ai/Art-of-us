import path from 'node:path';
import { createApp } from './src/app.js';

// Options: --data=<folder> keeps the database and media somewhere else (used for the test preview).
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const dataDir = path.resolve(arg('data') || process.env.DATA_DIR || 'data');
const PORT = Number(arg('port') || process.env.PORT) || 4321;
// Only this computer can reach the site unless HOST is set (e.g. HOST=0.0.0.0 behind HTTPS).
const HOST = process.env.HOST || '127.0.0.1';

const app = createApp({ dbFile: path.join(dataDir, 'art-of-us.db'), mediaDir: path.join(dataDir, 'media') });
app.listen(PORT, HOST, () => {
  console.log(`The Art of Us is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
