import { env, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2';

const MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct';
env.allowLocalModels = false;
env.useBrowserCache = true;

let generator = null;
let activeDevice = 'unknown';
let loading = false;
let generating = false;
let requestedMode = 'auto';

function post(type, data = {}) { self.postMessage({ type, ...data }); }

async function loadModel(mode = 'auto') {
  requestedMode = ['auto', 'gpu', 'cpu'].includes(mode) ? mode : 'auto';
  if (generator) return;
  if (loading) return;
  loading = true;
  try {
    post('status', { text: 'جارٍ تحميل مكتبة تشغيل النموذج...' });
    try {
      if (requestedMode !== 'cpu' && self.navigator && self.navigator.gpu) {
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
      if (requestedMode === 'gpu') throw new Error('تعذّر تشغيل GPU. جرّب الوضع التلقائي أو CPU. '+(gpuError && gpuError.message ? gpuError.message : ''));
      post('status', { text: 'تعذّر تشغيل GPU على هذا الجهاز؛ ننتقل تلقائيًا إلى CPU...' });
    }
    if (!generator && requestedMode === 'gpu') throw new Error('هذا المتصفح أو الهاتف لا يوفّر WebGPU صالحًا لهذا النموذج.');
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

function extractText(output) {
  if (!Array.isArray(output) || !output[0]) return '';
  const generated = output[0].generated_text;
  if (typeof generated === 'string') return generated;
  if (Array.isArray(generated)) return generated.map(part => part && part.content ? part.content : '').join('\n');
  return '';
}

function clean(value, max = 180) {
  return String(value == null ? '' : value).slice(0, max);
}

async function explain(payload) {
  if (generating) return;
  if (!generator) { post('error', { text: 'النموذج لم يصبح جاهزًا بعد.' }); return; }
  generating = true;
  let prompt = '';
  let level = 'intermediate';
  let task = 'explain';
  try {
    level = ['beginner', 'intermediate', 'advanced'].includes(payload.level) ? payload.level : 'intermediate';
    const levelGuide = {
      beginner: 'مستوى التفكير 1 — تفكير أساسي: اشرح بلغة سهلة جدًا ما النقلة التي اختارها اللاعب، وما أول رد يستطيع الخصم لعبه، وأي قطعة تتحرك من أي مربع إلى أي مربع. اشرح تهديدًا واحدًا واضحًا فقط، ثم أعط نصيحة عملية قصيرة. لا تستخدم مصطلحات دون تفسير.',
      intermediate: 'مستوى التفكير 2 — تفكير تحليلي: احسب الخط المتاح بعد النقلة بالتناوب بين الطرفين، واشرح لماذا هذا الرد هو الأهم، وما القطعة أو المربع أو الملك الذي يتعرض للضغط. قارن الخط بردّ بديل معقول عند توفر بيانات كافية، وبيّن الفكرة التكتيكية أو الاستراتيجية.',
      advanced: 'مستوى التفكير 3 — تفكير عميق: حلّل الخط الرئيسي والبدائل المهمة، ترتيب النقلات، التهديدات المتبادلة، القطع غير المحمية، المربعات الضعيفة، سلامة الملك، والتغير الاستراتيجي الناتج. وضّح لماذا لا تنجح الردود البديلة إن كان ذلك مثبتًا في بيانات المحرك. افصل بدقة بين نتيجة خط Stockfish والاستنتاج التفسيري.'
    }[level];
    const facts = {
      fen_before: clean(payload.fen_before, 120),
      fen_after: clean(payload.fen_after, 120),
      move_number: Number(payload.move_number) || 0,
      selected_move_number: Number(payload.selected_move_number) || 0,
      side: clean(payload.side, 12),
      played_move: clean(payload.played_move, 20),
      stockfish_best_move: clean(payload.best_move, 20),
      stockfish_loss_cp: Math.max(0, Math.min(100000, Number(payload.loss_cp) || 0)),
      stockfish_classification: clean(payload.label, 24),
      stockfish_depth: Math.max(1, Math.min(30, Number(payload.depth) || 12)),
      stockfish_score_cp: Math.max(-100000, Math.min(100000, Number(payload.score_cp) || 0)),
      best_line_before_move: clean(payload.pv_san, 160),
      opponent_reply_line_after_played_move: clean(payload.opponent_reply_pv_san, 220)
    };
    task = ['coach','hint','strategy'].includes(payload.task) ? payload.task : 'explain';
    const sharedFacts = 'بيانات الوضعية والمحرك: '+JSON.stringify(facts);
    if (task === 'coach') {
      prompt = [
        'أنت مدرب شطرنج عربي تفاعلي. اللاعب حاول حل تمرين في الوضعية المعطاة.',
        'قيّم النقلة التي أدخلها اللاعب قانونيًا وتكتيكيًا باستخدام نتيجة Stockfish وخطه الرئيسي. لا تعتبر أن النقلة خاطئة لمجرد أنها ليست النقلة الأولى؛ إذا كانت خسارة التقييم 40 سنتيبيدون أو أقل فاعتبرها مقبولة عمليًا حتى لو لم تكن اختيار المحرك الأول.',
        'هذه جلسة تدريب متعددة المحاولات. إذا كانت المحاولة جيدة أو مقبولة (خسارة 40 سنتيبيدون أو أقل)، هنّئ اللاعب واشرح الفكرة والخطة والردود المهمة.',
        'إذا كانت المحاولة غير دقيقة أو أسوأ وكانت هذه المحاولة الأولى (coach_attempt_count يساوي 1)، فلا تذكر أفضل نقلة ولا أي نقلات من أفضل خط ولا تكشف الحل بصيغة SAN أو UCI. وضّح سبب ضعف المحاولة بإيجاز، ثم أعط تلميحًا واحدًا محددًا يساعد اللاعب على إعادة المحاولة، واختم بطلب تجربة نقلة أخرى.',
        'إذا كانت المحاولة غير دقيقة أو أسوأ وكانت المحاولة الثانية أو أكثر، اعرض أفضل نقلة وخطًا قصيرًا واشرح لماذا تنجح الخطة الأفضل وما الذي كان سيحدث بعد محاولة اللاعب. لا تكشف الحل في المحاولة الأولى مهما كان الخط واضحًا.',
        'اشرح تهديدات الطرفين وما القطع والمربعات المعنية، ولا تخترع تهديدات أو تكتيكات. إذا لم تدعم بيانات المحرك ادعاءً تكتيكيًا فقل ذلك. اكتب بالعربية الفصحى.',
        sharedFacts,
        'محاولة اللاعب: '+clean(payload.candidate_move,20),
        'خسارة التقييم بعد محاولة اللاعب بالسنتيبيدون: '+Math.max(0,Math.min(100000,Number(payload.candidate_loss_cp)||0)),
        'عدد محاولات اللاعب في هذا التمرين: '+Math.max(1,Math.min(10,Number(payload.coach_attempt_count)||1)),
        'أفضل نقلة من المحرك: '+clean(payload.best_move,20),
        'أفضل خط من الوضعية: '+clean(payload.best_line,240),
        'مستوى الشرح: '+levelGuide
      ].join('\n\n');
    } else if (task === 'hint') {
      prompt = [
        'أنت مدرب شطرنج عربي يعطي تلميحًا تدريجيًا للاعب أثناء حل تمرين.',
        'لا تكشف النقلة الأفضل ولا تكتب SAN أو UCI للنقلة المطلوبة. لا تعرض الحل كاملًا.',
        'قدّم تلميحًا واحدًا مفيدًا فقط: وجّه انتباه اللاعب إلى تهديد الخصم أو قطعة غير محمية أو مربع حاسم أو فكرة تكتيكية مدعومة بخط Stockfish. اجعل التلميح سؤالًا أو توجيهًا قصيرًا يساعده على اكتشاف النقلة بنفسه.',
        'إذا لم تكف بيانات الوضعية لإثبات فكرة تكتيكية، قدّم تلميحًا عامًا عن فحص الكشوف والأخذ والتهديدات دون اختراع تكتيك.',
        sharedFacts,
        'أفضل خط متاح: '+clean(payload.best_line,240),
        'أفضل نقلة (استخدمها لفهم الحل فقط ولا تكشفها): '+clean(payload.best_move,20),
        'اكتب بالعربية الفصحى، في جملتين كحد أقصى.'
      ].join('\\n\\n');
    } else if (task === 'strategy') {
      prompt = [
        'أنت مدرب شطرنج استراتيجي عربي. حلل الوضعية المحددة وقدم خطة عملية لكل طرف.',
        'نظم الإجابة إلى: 1) تقييم هادئ ومتوازن للوضعية 2) خطة الأبيض 3) خطة الأسود 4) نشاط القطع والقطعة الأقل فاعلية وكيفية تحسينها 5) السيطرة على المركز وبنية البيادق والمربعات الضعيفة 6) سلامة الملك والضغط على نقاط الضعف والتهديدات 7) المبادلات المناسبة ومن يستفيد منها 8) فرص التضحية أو التكتيك فقط إذا دعمها خط المحرك 9) خطة عملية من خطوتين أو ثلاث لكل طرف عندما تسمح الوضعية.',
        'اربط كل استنتاج بمعلومة مرئية من FEN أو بخط المحرك. اشرح لماذا تخدم الخطة الوضعية، وما القطعة التي ينبغي تحسينها، وأي مربع أو بيدق يمكن استهدافه. لا تقترح تضحية أو هجومًا أو ضعفًا غير مثبت، ولا تصف أفضلية مؤكدة من دون تقييم. إذا لم تكف البيانات، وضح حدود الاستنتاج، وفرّق بوضوح بين المعلومة المؤكدة والاحتمال.',
        sharedFacts,
        'الوضعية الحالية FEN: '+clean(payload.position_fen,140),
        'الطرف صاحب الدور: '+clean(payload.side_to_move,12),
        'النقلة التي تم اختيارها إن وجدت: '+clean(payload.played_move,20),
        'خط Stockfish: '+clean(payload.best_line,260),
        'مستوى التفصيل: '+levelGuide,
        'اكتب بالعربية الفصحى، مع أمثلة نقلات قصيرة عند توفرها.'
      ].join('\n\n');
    } else {
      prompt = [
      'أنت مدرب شطرنج عربي يشرح ما سيحدث فعليًا على الرقعة، لا محلل أرقام.',
      levelGuide,
      'الأولوية القصوى: اشرح ماذا يستطيع الخصم أن يفعل مباشرة بعد النقلة التي لعبها المستخدم. opponent_reply_line_after_played_move هو خط Stockfish الذي يبدأ من الوضعية بعد نقلة المستخدم، ولذلك أول نقلة فيه للخصم. اذكرها أولًا، ثم تابع النقلات بالتناوب واشرح القطع والمربعات والتهديدات أو الأخذ فقط إذا كانت واضحة من الخط والوضعية.',
      'نظّم الشرح هكذا: 1) «إذا لعبت [النقلة]، يستطيع الخصم الرد بـ [النقلة]». 2) اشرح ما القطعة التي تحركت ومن أين إلى أين، وما الذي تهدده أو تأخذه إن كان ذلك ظاهرًا فعلًا. 3) تابع أهم 2 إلى 4 أنصاف نقلات من الخط لشرح ما سيحدث بعدها. 4) اعرض البديل الأفضل ثم اشرح كيف يختلف الرد عليه إذا كانت بياناته كافية.',
      'لا تجعل خسارة centipawn أو تصنيف النقلة محور الشرح، ولا تذكرهما إلا إذا احتجت توضيحًا ثانويًا. اللاعب يريد رؤية الخطة والرد والقطعة المستهدفة، وليس رقمًا.',
      'لا تخترع نقلة أو تهديدًا أو أخذ قطعة. لا تدّعِ أن قطعة ستُؤخذ ما لم يثبت ذلك من خط النقلات والوضعية. إذا لم يثبت الخط تكتيكًا مباشرًا، قل بوضوح إن المحرك يتوقع ردًا موضعيًا ولا توجد خسارة قطعة مؤكدة في الخط المعروض.',
      'انتبه إلى أن خط opponent_reply_line_after_played_move يبدأ من الوضعية بعد نقلة اللاعب، بينما best_line_before_move يبدأ قبلها. لا تخلط بين الخطين أو بين دور الأبيض والأسود. اكتب SAN كما هو ثم اشرح معناه بالعربية.',
      'بيانات الوضعية والمحرك: '+JSON.stringify(facts),
      'اكتب بالعربية الفصحى الواضحة فقط، وبمستوى التفصيل المحدد أعلاه.'
      ].join('\n\n');
    }
    post('status', { text: 'النموذج يعمل على '+(activeDevice === 'webgpu' ? 'GPU' : 'CPU')+' ويحلل بيانات Stockfish...' });
    const output = await generator(prompt, {
      max_new_tokens: task === 'strategy' ? 420 : task === 'coach' ? 300 : task === 'hint' ? 110 : level === 'advanced' ? 280 : level === 'intermediate' ? 220 : 160,
      do_sample: false,
      return_full_text: false,
      repetition_penalty: 1.08
    });
    const text = extractText(output).trim();
    if (!text) throw new Error('لم ينتج النموذج شرحًا نصيًا.');
    post('result', { text, device: activeDevice });
  } catch (error) {
    if (activeDevice === 'webgpu' && requestedMode !== 'gpu') {
      try {
        post('status', { text: 'تعذّر تنفيذ التوليد على GPU؛ نعيد تحميل النموذج على CPU...' });
        generator = null;
        generator = await pipeline('text-generation', MODEL, { dtype: 'q4' });
        activeDevice = 'wasm';
        const retry = await generator(prompt, {
          max_new_tokens: task === 'strategy' ? 420 : task === 'coach' ? 300 : task === 'hint' ? 110 : level === 'advanced' ? 280 : level === 'intermediate' ? 220 : 160,
          do_sample: false,
          return_full_text: false,
          repetition_penalty: 1.08
        });
        const retryText = extractText(retry).trim();
        if (!retryText) throw new Error('لم ينتج CPU شرحًا نصيًا.');
        post('result', { text: retryText, device: activeDevice });
      } catch (fallbackError) {
        generator = null;
        post('error', { fatal: true, text: 'فشل GPU وCPU معًا: '+(fallbackError && fallbackError.message ? fallbackError.message : String(fallbackError)) });
      }
    } else if (activeDevice === 'webgpu' && requestedMode === 'gpu') {
      generator = null;
      post('error', { fatal: true, text: 'فشل التوليد على GPU في وضع GPU فقط؛ لم يتم الانتقال إلى CPU. جرّب الوضع التلقائي أو CPU. '+(error && error.message ? error.message : String(error)) });
    } else {
      post('error', { text: 'تعذّر توليد الشرح: '+(error && error.message ? error.message : String(error)) });
    }
  } finally {
    generating = false;
  }
}

self.onmessage = async (event) => {
  const message = event.data || {};
  if (message.type === 'load') await loadModel(message.mode || 'auto');
  if (message.type === 'explain') {
    if (!generator) await loadModel(message.mode || 'auto');
    if (generator) await explain(message.payload || {});
  }
};
