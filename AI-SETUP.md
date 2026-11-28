# إعداد شرح النقلات بالذكاء الاصطناعي في KASHAFF

## البنية
- الواجهة الثابتة تبقى على GitHub Pages.
- خادم Cloudflare Worker يستقبل الوضعية وبيانات Stockfish فقط.
- الخادم يستدعي OpenAI Responses API باستخدام النموذج `gpt-6-luna`.
- مفتاح OpenAI لا يوضع أبدًا في `index.html` أو أي ملف عام.
- لا يرسل الموقع PGN كاملًا أو أسماء اللاعبين إلى خدمة الذكاء الاصطناعي.

## النشر لأول مرة

1. أنشئ حسابًا في Cloudflare وافتح Workers & Pages.
2. نزّل هذا المستودع، أو ارفع ملف `cloudflare-worker.js` إلى Worker جديد اسمه `kashaff-ai`.
3. في إعدادات Worker أضف Rate Limiting binding:
   - Variable name: `AI_LIMITER`
   - Namespace ID: عدد صحيح موجب وفريد داخل حسابك. إذا استخدمت Wrangler فغيّر `99001128` في `wrangler.toml` إلى رقم غير مستخدم.
   - Limit: 5 requests
   - Period: 60 seconds
4. أضف مفتاح OpenAI كـ Secret باسم `OPENAI_API_KEY`، وليس كـ Plain Text variable. عبر Wrangler:
   `npx wrangler secret put OPENAI_API_KEY`
   ثم أدخل المفتاح في الطرفية عندما يطلبه Wrangler. لا ترسله في المحادثات ولا تحفظه في GitHub.
5. انشر Worker. عبر Wrangler: `npx wrangler deploy`.
6. انسخ عنوان Worker، مثل `https://kashaff-ai.<your-subdomain>.workers.dev`.
7. افتح KASHAFF، والصق عنوان Worker في خانة «عنوان خادم KASHAFF الآمن»، ثم اضغط «حفظ عنوان الخادم».
8. اضغط «اختبار اتصال الخادم» للتأكد من إعداد Worker والمفتاح وحد الاستخدام.
9. حمّل مباراة، شغّل تحليل Stockfish، اختر نقلة، ثم اضغط «اشرح لي النقلة الحالية». اختبار الصحة لا يستهلك طلبًا من النموذج؛ طلب الشرح الفعلي هو الذي يختبر صلاحية استدعاء GPT-6 Luna.

## الحماية والخصوصية
- يقبل الخادم الطلبات من أصل GitHub Pages الخاص بالموقع فقط.
- يرفض الطلبات الكبيرة والحقول غير الصالحة.
- حد الاستخدام المبدئي 5 طلبات لكل عنوان IP في الدقيقة. حدود Cloudflare التقريبية تختلف بحسب مركز البيانات، وليست حدًا عالميًا صارمًا.
- يرسل الخادم إلى OpenAI FEN قبل النقلة وبعدها وبيانات تقييم Stockfish فقط؛ لا يرسل PGN كاملًا أو أسماء اللاعبين.
- يستخدم Responses API مع `store: false` ومخرجات محدودة.
- فعّل أيضًا حدود الإنفاق والتنبيهات في حساب OpenAI، وراجع الاستخدام دوريًا.

## ملاحظات
- ميزة الشرح لن تعمل حتى تنشر Worker وتضيف Secret وRate Limiting binding وتحفظ عنوانه في الموقع.
- اشتراك ChatGPT لا يتضمن رصيد API؛ استخدام API يحاسب منفصلًا وفق أسعار OpenAI.
- إذا غيرت نطاق GitHub Pages مستقبلًا، عدّل `ALLOWED_ORIGIN` في `cloudflare-worker.js` إلى الأصل الجديد.
