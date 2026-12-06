# KASHAFF — محلل الشطرنج

واجهة KASHAFF الحالية هي تطبيق ويب لتحليل مباريات الشطرنج محليًا في المتصفح.

## تحليل وشرح النقلات

- يستخدم الموقع محرك Stockfish 19 Lite عبر WebAssembly على CPU.
- يستخدم شرح النقلات نموذج Qwen2.5-0.5B-Instruct عبر Transformers.js.
- يدعم نموذج الشرح ثلاثة أوضاع: تلقائي (WebGPU ثم WASM/CPU)، GPU فقط، وCPU فقط.
- لا يحتاج شرح Qwen إلى مفتاح API؛ تُنزّل ملفات النموذج من Hugging Face عند أول استخدام.
- لا ترسل ملفات PGN إلى خادم شرح خارجي.

راجع [AI-SETUP.md](AI-SETUP.md) لمعرفة متطلبات النموذج وحدود الأجهزة.

## تطبيق Android

يمكن إنشاء نسخة Android تجريبية (Debug APK) باستخدام Capacitor وGitHub Actions. راجع [ANDROID-APP.md](ANDROID-APP.md) لخطوات البناء والتنزيل والقيود المعروفة.

**ملاحظة:** وضع GPU/CPU الحالي خاص بنموذج Qwen. محرك Stockfish الحالي يعمل على CPU، كما أن التشغيل الكامل دون إنترنت غير مضمون لأن ملفات المحرك والنموذج تُنزّل عند الحاجة.


## Multi-engine analysis and training

- The primary match analyzer remains Stockfish 19 Lite. On Android, the native ARM64 Stockfish service accepts configurable depth, thread count, and hash memory. Automatic settings are conservative and capped for phone thermals and memory.
- The optional Berserk NNUE comparison engine is loaded only when requested. Its official browser WebAssembly binary is approximately 64.5 MB and is fetched from the upstream Berserk-web distribution; it is not bundled into the APK and requires an internet connection on first use.
- The comparison panel evaluates the current board position with Stockfish and/or Berserk and shows each engine's best move, score, and candidate lines. It is an on-demand position comparison, not a second full-game background analysis.
- Qwen now supports three tasks: move explanation, an interactive move-answer coach, and strategic position planning. The coach validates the submitted SAN move and compares it with Stockfish before asking Qwen to explain the result.
- Browser Stockfish remains single-threaded; thread and hash controls are enabled only in the Android native engine. Depth controls work in both modes.
- Berserk is distributed under the Unlicense; its upstream source and license are retained in the engines/berserk directory.


## مقارنة المحركات والتحكم المتقدم

- يمكن مقارنة Stockfish 19 Lite مع Berserk NNUE في الوضعية الحالية، أو تشغيل كل محرك منفردًا.
- تعرض المقارنة أفضل ثلاثة خطوط لكل محرك، وتوحّد التقييم إلى منظور الأبيض، وتوضح اتفاق المحركين أو اختلافهما والفارق العددي بين التقييمين.
- إعدادات العمق الأساسي وعمق تدقيق الأخطاء قابلة للتغيير. في تطبيق Android الأصلي يمكن ضبط عدد أنوية Stockfish وذاكرة Hash؛ تُقيّد الذاكرة تلقائيًا وفق الذاكرة المتاحة.
- نسخة المتصفح الحالية أحادية الخيط؛ لا نعرض إعدادات أنوية أو ذاكرة لا يمكن تطبيقها عليها.
- تحفظ إعدادات المحرك والشرح محليًا في المتصفح/التطبيق.

## مدرب Qwen التفاعلي

- شرح النقلة وفق ثلاثة مستويات: أساسي، تحليلي، وعميق، مع الاستناد إلى خطوط Stockfish.
- تمرين تفاعلي: أدخل نقلة SAN، ويقارن Stockfish تقييمها بأفضل خط، ثم يشرح Qwen جودة المحاولة.
- زر تلميح يطلب من Qwen توجيه اللاعب دون كشف النقلة الأفضل مباشرة.
- تحليل استراتيجي للوضعية يشمل خطط الطرفين، نشاط القطع، بنية البيادق، المربعات الضعيفة، سلامة الملك والتهديدات.
- النموذج محلي عبر Transformers.js، مع أوضاع GPU/CPU/تلقائي. الأداء يعتمد على دعم WebGPU وذاكرة الجهاز.
