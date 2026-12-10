import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';

const binary = process.argv[2];
const depth = Number(process.env.KASHAFF_BENCH_DEPTH || 18);
const hashMb = Number(process.env.KASHAFF_BENCH_HASH || 128);
if (!binary) throw new Error('Usage: node scripts/benchmark-stockfish.mjs /path/to/stockfish');
const positions = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'],
  ['open-center', 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3'],
  ['middlegame', 'r2q1rk1/pp2bppp/2npbn2/2p1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8'],
  ['tactics', 'r3k2r/ppp2ppp/2n1bn2/3qp3/3P4/2P1PN2/PP3PPP/RNBQK2R w KQkq - 0 9'],
  ['endgame', '8/5pk1/6p1/3Pp3/4P3/5K2/8/8 w - - 0 40'],
  ['queens', 'r2q1rk1/ppp2ppp/2npbn2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 8']
];
const available = Math.max(1, os.availableParallelism?.() || os.cpus().length);
const threadOptions = [...new Set([1, 2, 3, 4].filter(n => n <= Math.max(2, Math.min(4, available))))];
if (!threadOptions.includes(1)) threadOptions.unshift(1);

function runOne(threads, fen, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '', ready = false, started = false, finished = false, last = null, stderr = '';
    const timeout = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Timeout: ${label}, Threads=${threads}`)); }, 180000);
    const send = command => child.stdin.write(command + '\\n');
    const finish = result => {
      if (finished) return;
      finished = true; clearTimeout(timeout); child.kill();
      resolve(result);
    };
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.stdout.on('data', chunk => {
      buffer += chunk.toString();
      const lines = buffer.split(/\\r?\\n/); buffer = lines.pop() || '';
      for (const line of lines) {
        if (line === 'uciok' && !ready) {
          ready = true;
          send(`setoption name Threads value ${threads}`);
          send(`setoption name Hash value ${hashMb}`);
          send('setoption name MultiPV value 1');
          send('isready');
        } else if (line === 'readyok' && ready && !started) {
          started = true;
          send(`position fen ${fen}`);
          send(`go depth ${depth}`);
        } else if (line.startsWith('info depth ')) {
          const d = Number(line.match(/\\bdepth (\\d+)/)?.[1] || 0);
          const nodes = Number(line.match(/\\bnodes (\\d+)/)?.[1] || 0);
          const time = Number(line.match(/\\btime (\\d+)/)?.[1] || 0);
          const nps = Number(line.match(/\\bnps (\\d+)/)?.[1] || 0);
          if (d) last = { depth: d, nodes, timeMs: time, nps };
        } else if (line.startsWith('bestmove ')) {
          finish({ label, threads, ...last, bestmove: line.split(/\\s+/)[1] });
        }
      }
    });
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('exit', code => {
      if (!finished && code !== null && code !== 0) { clearTimeout(timeout); reject(new Error(`Stockfish exited ${code}: ${stderr}`)); }
    });
    send('uci');
  });
}

const results = [];
for (const threads of threadOptions) {
  for (const [label, fen] of positions) {
    const result = await runOne(threads, fen, label);
    if (!result.depth || result.depth < depth) throw new Error(`Incomplete depth for ${label}, Threads=${threads}: ${JSON.stringify(result)}`);
    results.push(result);
    process.stdout.write(`Threads=${threads} ${label}: depth ${result.depth}, ${result.nps} n/s, ${result.timeMs} ms\\n`);
  }
}
const summary = threadOptions.map(threads => {
  const rows = results.filter(r => r.threads === threads);
  const sorted = rows.map(r => r.nps).sort((a,b)=>a-b);
  const medianNps = sorted[Math.floor(sorted.length/2)];
  const totalMs = rows.reduce((sum,r)=>sum+r.timeMs,0);
  return { threads, medianNps, totalMs, positions: rows.length };
});
const best = [...summary].sort((a,b)=>b.medianNps-a.medianNps)[0];
const report = {
  generatedAt: new Date().toISOString(),
  binary,
  depth,
  hashMb,
  runnerLogicalCpus: available,
  testedThreads: threadOptions,
  positions: positions.map(([name])=>name),
  summary,
  fastestByMedianNps: best,
  results
};
await mkdir('benchmark-results', { recursive: true });
await writeFile('benchmark-results/stockfish-benchmark.json', JSON.stringify(report, null, 2));
const markdown = [
  '# KASHAFF / Stockfish benchmark',
  '',
  `- Fixed search depth: **${depth}**`,
  `- Hash: **${hashMb} MB**`,
  `- Runner logical CPUs: **${available}**`,
  '',
  '| Threads | Median NPS | Total time (ms) | Positions |',
  '|---:|---:|---:|---:|',
  ...summary.map(x => `| ${x.threads} | ${x.medianNps.toLocaleString('en-US')} | ${x.totalMs} | ${x.positions} |`),
  '',
  `Fastest runner setting: **${best.threads} Threads** by median NPS.`,
  '',
  '> CI results measure the GitHub runner, not the user’s Android phone. Use this as a reproducible engine/build baseline, not as a claim about handset performance.',
  ''
].join('\\n');
await writeFile('benchmark-results/README.md', markdown);
console.log(markdown);
