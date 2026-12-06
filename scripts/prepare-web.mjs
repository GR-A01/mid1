import { cp, mkdir, rm } from 'node:fs/promises';

const files = ['index.html', 'ai-worker.js', 'sw.js', 'manifest.json'];
await rm('www', { recursive: true, force: true });
await mkdir('www', { recursive: true });
for (const file of files) await cp(file, 'www/' + file);
await cp('pieces', 'www/pieces', { recursive: true });
await cp('engines', 'www/engines', { recursive: true });
console.log('Prepared KASHAFF web assets in www/.');
