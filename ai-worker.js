import { env, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2';

const MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct';
env.allowLocalModels = false;
env.useBrowserCache = true;

let generator = null;
let activeDevice = 'unknown';
let loading = false;
let generating = false;

function post(type, data = {}) { self.postMessage({ type, ...data }); }

async function loadModel() {
  if (generator) return;
  if (loading) return;
  loading = true;
  try {
    post('status', { text: 'جارٍ تحميل مكتبة تشغيل النموذج...' });
    try {
      if (self.navigator && self.navigator.gpu) {
        post('status', { text: 'تم العثور على WebGPU؛ نجرب تسريع GPU...' });
        generator = await pipeline('text-generation', MODEL, {
          device: 'webgpu',
          dtype: 'q4',
          progress_callback: (p) => {
            if (p && p.status === 'progress') post('progress', { file: p.file, progress: p.progress });
            else if (p && p.status === 'initiate') post('status', { text: 'جارٍ تنزيل '+(p.file || 'ملفات النموذج')+'...' });
          }
        });
        activeDevice = 'webgpu';
      }
    } catch (gpuError) {
      generator = null;
      post('status', { text: 'تعذّر تشغيل GPU على هذا الجهاز؛ ننتقل تلقائيًا إلى CPU...' });
    }
    if (!generator) {
      generator = await pipeline('text-generation', MODEL, {
        dtype: 'q4',
        progress_callback: (p) => {
          if (p && p.status === 'progress') post('progress', { file: p.file, progress: p.progress });
          else if (p && p.status === 'initiate') post('status', { text: 'جارٍ تنزيل '+(p.file || 'ملفات النموذج')+'...' });
        }
      });
      activeDevice = 'wasm';
    }
    post('ready', { device: activeDevice });
  } catch (error) {
    generator = null;
    post('error', { fatal: true, text: 'فشل تحميل نموذج Qwen: '+(error && error.message ? error.message : String(error))+' — تأكد من اتصال الإنترنت ومساحة الذاكرة.' });
  } finally {
    loading = false;
  }
}

function clean(value, max = 180) {
  return String(value == null ? '' : value).slice(0, max);
}

async function explain(payload) {
  if (generating) return;
  if (!generator) { post('error', { text: 'النموذج لم يصبح جاهزًا بعد.' }); return; }
  generating = true;
  let prompt = '';
  try {
    const facts = {
      fen_before: clean(payload.fen_before, 120),
      fen_after: clean(payload.fen_after, 120),
      move_number: Number(payload.move_number) || 0,
      side: clean(payload.side, 12),
      played_move: clean(payload.played_move, 20),
      stockfish_best_move: clean(payload.best_move, 20),
      stockfish_loss_cp: Math.max(0, Math.min(100000, Number(payload.loss_cp) || 0)),
      stockfish_classification: clean(payload.label, 24),
      stockfish_depth: Math.max(1, Math.min(30, Number(payload.depth) || 12)),
      principal_variation: clean(payload.pv_san, 160)
    };
    prompt = [
      'أنت مدرب شطرنج عربي. اشرح للاعب مبتدئ النقلة التالية بلغة عربية واضحة ومختصرة.',
      'بيانات Stockfish هي مرجع التقييم. لا تخترع تهديدات أو نقلات أو قطعًا غير موجودة.',
      'اشرح الفكرة الملموسة في 3 إلى 5 جمل: ما أثر النقلة، لماذا أفضل نقلة أفضل، وما الدرس العملي.',
      'خسارة التقييم بالسنتيبيدادق لا تعني بالضرورة خسارة قطعة. إذا لم تكف البيانات لتفسير تكتيكي محدد، صرّح بذلك ولا تخمّن.',
      'بيانات الوضعية والمحرك: '+JSON.stringify(facts),
      'اكتب الشرح بالعربية فقط.'
    ].join('\n\n');
    post('status', { text: 'النموذج يعمل على '+(activeDevice === 'webgpu' ? 'GPU' : 'CPU')+' ويحلل بيانات Stockfish...' });
    const output = await generator(prompt, {
      max_new_tokens: 150,
      do_sample: false,
      return_full_text: false,
      repetition_penalty: 1.08
    });
    let text = '';
    if (Array.isArray(output) && output[0]) {
      const generated = output[0].generated_text;
      text = typeof generated === 'string' ? generated : Array.isArray(generated) ? generated.map(x => x.content || '').join('\n') : '';
    }
    text = String(text || '').trim();
    if (!text) throw new Error('لم ينتج النموذج شرحًا نصيًا.');
    post('result', { text, device: activeDevice });
  } catch (error) {
    if (activeDevice === 'webgpu') {
      try {
        post('status', { text: 'تعذّر تنفيذ التوليد على GPU؛ نعيد تحميل النموذج على CPU...' });
        generator = null;
        generator = await pipeline('text-generation', MODEL, { dtype: 'q4' });
        activeDevice = 'wasm';
        const retry = await generator(prompt, {
          max_new_tokens: 150,
          do_sample: false,
          return_full_text: false,
          repetition_penalty: 1.08
        });
        const retryText = Array.isArray(retry) && retry[0] ? retry[0].generated_text : '';
        if (typeof retryText !== 'string' || !retryText.trim()) throw new Error('لم ينتج CPU شرحًا نصيًا.');
        post('result', { text: retryText.trim(), device: activeDevice });
      } catch (fallbackError) {
        generator = null;
        post('error', { fatal: true, text: 'فشل GPU وCPU معًا: '+(fallbackError && fallbackError.message ? fallbackError.message : String(fallbackError)) });
      }
    } else {
      post('error', { text: 'تعذّر توليد الشرح: '+(error && error.message ? error.message : String(error)) });
    }
  } finally {
    generating = false;
  }
}

self.onmessage = async (event) => {
  const message = event.data || {};
  if (message.type === 'load') await loadModel();
  if (message.type === 'explain') {
    if (!generator) await loadModel();
    if (generator) await explain(message.payload || {});
  }
};
