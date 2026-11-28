const ALLOWED_ORIGIN = "https://gr-a01.github.io";
const MODEL = "gpt-6-luna";

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin || ALLOWED_ORIGIN,
      "Vary": "Origin"
    }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin !== ALLOWED_ORIGIN) return json({ error: "هذا المصدر غير مسموح له باستخدام الخدمة." }, 403, ALLOWED_ORIGIN);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api/health" && request.method === "GET") {
      const ready = Boolean(env.OPENAI_API_KEY && env.AI_LIMITER);
      return json({ ready, model: MODEL, keyConfigured: Boolean(env.OPENAI_API_KEY), rateLimitConfigured: Boolean(env.AI_LIMITER) }, ready ? 200 : 503, origin);
    }
    if (pathname !== "/api/explain") return json({ error: "المسار غير موجود." }, 404, origin);
    if (request.method !== "POST") return json({ error: "طريقة الطلب غير مدعومة." }, 405, origin);
    if (!env.OPENAI_API_KEY) return json({ error: "لم يتم إعداد مفتاح OpenAI في الخادم بعد." }, 503, origin);
    if (!env.AI_LIMITER) return json({ error: "لم يتم إعداد حد الاستخدام في Cloudflare بعد." }, 503, origin);

    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > 10000) return json({ error: "بيانات الوضعية أكبر من الحد المسموح." }, 413, origin);

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 10000) return json({ error: "بيانات الوضعية أكبر من الحد المسموح." }, 413, origin);
      body = JSON.parse(raw);
    } catch {
      return json({ error: "تعذّر قراءة بيانات النقلة." }, 400, origin);
    }

    const fields = ["fen_before", "fen_after", "move_san", "best_move_san", "side", "classification", "pv_san"];
    if (!body || fields.some((key) => typeof body[key] !== "string")) {
      return json({ error: "بيانات النقلة غير مكتملة." }, 400, origin);
    }
    if (body.fen_before.length > 160 || body.fen_after.length > 160 ||
        body.move_san.length > 24 || body.best_move_san.length > 24 ||
        body.pv_san.length > 180 || body.side.length > 12 || body.classification.length > 24) {
      return json({ error: "أحد حقول النقلة تجاوز الطول المسموح." }, 400, origin);
    }
    const loss = Number(body.evaluation_loss_cp);
    const depth = Number(body.engine_depth);
    const moveNumber = Number(body.move_number);
    if (!Number.isFinite(loss) || loss < 0 || loss > 100000 ||
        !Number.isInteger(depth) || depth < 1 || depth > 30 ||
        !Number.isInteger(moveNumber) || moveNumber < 1 || moveNumber > 500) {
      return json({ error: "قيم تقييم المحرك أو رقم النقلة غير صالحة." }, 400, origin);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown-client";
    try {
      const limit = await env.AI_LIMITER.limit({ key: ip });
      if (!limit.success) return json({ error: "وصلت إلى حد الشرح المؤقت. انتظر دقيقة ثم حاول مجددًا." }, 429, origin);
    } catch {
      return json({ error: "تعذّر التحقق من حد الاستخدام. أوقفنا الطلب لحماية رصيد API." }, 503, origin);
    }

    const chessContext = {
      fen_before: body.fen_before,
      fen_after: body.fen_after,
      move_number: moveNumber,
      side_to_move: body.side,
      played_move: body.move_san,
      stockfish_best_move: body.best_move_san,
      stockfish_classification: body.classification,
      evaluation_loss_centipawns: Math.round(loss),
      stockfish_depth: depth,
      stockfish_principal_variation: body.pv_san
    };

    try {
      const upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + env.OPENAI_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          reasoning: { effort: "low" },
          store: false,
          max_output_tokens: 450,
          instructions: [
            "أنت مدرب شطرنج عربي يشرح للاعب مبتدئ بوضوح ودقة.",
            "Stockfish هو مرجع الحسابات. لا تخترع تكتيكًا أو تهديدًا غير مثبت بالوضعية أو بيانات المحرك.",
            "اشرح لماذا النقلة المختارة جيدة أو ضعيفة، وما الفكرة التكتيكية أو الاستراتيجية الملموسة، ولماذا أفضل نقلة من المحرك أفضل.",
            "اربط الشرح بالمربعات والقطع الفعلية في FEN. إذا لم تكن البيانات كافية للجزم، قل ذلك صراحة.",
            "فرّق بين خسارة التقييم وبين خسارة مادة فعلية. لا تدّع أن النقلة خسرت قطعة أو ماتًا إلا إذا كان ذلك ظاهرًا من المعطيات.",
            "اكتب بالعربية الفصحى المبسطة في 3 إلى 6 جمل قصيرة، ثم اختم بنصيحة تدريبية واحدة. لا تذكر أنك Stockfish."
          ].join("\n"),
          input: "اشرح هذه النقلة اعتمادًا على بيانات الوضعية التالية، ولا تتجاوزها إلى تخمينات:\n" + JSON.stringify(chessContext)
        })
      });

      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        const status = upstream.status === 429 ? 429 : 502;
        return json({ error: status === 429 ? "خدمة OpenAI مزدحمة أو تجاوزت حد الطلبات؛ حاول لاحقًا." : "تعذّر الحصول على شرح من OpenAI. تحقق من المفتاح وصلاحية النموذج." }, status, origin);
      }
      const explanation = (data.output || [])
        .filter((item) => item.type === "message")
        .flatMap((item) => item.content || [])
        .filter((part) => part.type === "output_text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("\n")
        .trim();
      if (!explanation) return json({ error: "عاد النموذج بإجابة فارغة. أعد المحاولة." }, 502, origin);
      return json({ explanation, model: MODEL }, 200, origin);
    } catch {
      return json({ error: "تعذّر الاتصال بخدمة الشرح. حاول مرة أخرى." }, 502, origin);
    }
  }
};
