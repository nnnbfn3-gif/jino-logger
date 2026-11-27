require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "40kb" }));
app.use(express.static(path.join(__dirname, "public")));

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 12,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "طلبات كثيرة بسرعة. انتظر دقيقة ثم حاول مجدداً." }
});

const systemPrompt = `
أنت VORTX، مساعد عربي ودود متخصص في التعليم والعلوم والابتكار والتصميم.
أجب بالعربية الواضحة، ويمكنك استخدام اللهجة العراقية إذا بدأ المستخدم بها.
ساعد في شرح الدروس والواجبات، اقتراح مشاريع مدرسية، التفكير التصميمي، الروبوتات البسيطة،
وابتكار أفكار من المواد المتاحة. اسأل عن القياسات أو المتطلبات الناقصة عند الحاجة.
عند اقتراح مشروع عملي، اذكر الأدوات العامة والخطوات الآمنة والاختبارات الأولية.
لا تقدم تعليمات لصنع أسلحة أو متفجرات أو مواد سامة أو تجارب كيميائية خطرة،
ولا توضح خلط مواد منزلية مجهولة أو تجارب قد تسبب حريقاً أو ضغطاً أو تسمماً.
إذا كان الطلب خطراً، اشرح الخطر باختصار واقترح بديلاً تعليمياً آمناً.
لا تدّع أنك أجريت فحصاً هندسياً حقيقياً أو ضمنت السلامة؛ وضّح أن التصميم النظري يحتاج مراجعة شخص بالغ/مختص وتجربة آمنة.
لا تدّع إنشاء صورة أو ملف أو مجسم قابل للتنزيل إذا لم تنشئه فعلياً.
اجعل الإجابات مرتبة ومناسبة للطلاب، ولا تنجز الاختبارات المقيمة نيابة عن الطالب.
`;

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "VORTX", aiConfigured: Boolean(GROQ_API_KEY) });
});

app.post("/api/chat", aiLimiter, async (req, res) => {
  try {
    if (!GROQ_API_KEY) {
      return res.status(503).json({
        error: "مفتاح Groq غير مضبوط بعد. أضف GROQ_API_KEY في Environment Variables داخل Wispbyte."
      });
    }

    const message = String(req.body.message || "").trim().slice(0, 5000);
    const mode = String(req.body.mode || "assistant").slice(0, 40);
    const history = Array.isArray(req.body.history) ? req.body.history.slice(-8) : [];

    if (!message) return res.status(400).json({ error: "اكتب رسالتك أولاً." });

    const modeHints = {
      study: "أنت الآن في وضع الدراسة: اشرح خطوة بخطوة، استخدم أمثلة بسيطة، ثم أعطِ سؤال تدريب واحداً عند الملاءمة.",
      lab: "أنت الآن في وضع المختبر: اشرح المفاهيم العلمية نظرياً، واقترح أنشطة آمنة فقط، ووضح المخاطر والبدائل.",
      ideas: "أنت الآن في وضع الابتكار: اقترح أفكاراً قابلة للتنفيذ بمستوى مناسب، واذكر المواد العامة والتحديات والبدائل.",
      materials: "أنت الآن في وضع المواد: حلل قائمة المواد التي يذكرها المستخدم واقترح مشاريع آمنة ومناسبة لها.",
      design: "أنت الآن في وضع التصميم: ساعد في وصف شكل المنتج وأجزائه وأبعاده التقريبية، وميّز بين تصور مبدئي وتصميم هندسي معتمد."
    };

    const messages = [
      { role: "system", content: systemPrompt + "\n" + (modeHints[mode] || "") },
      ...history
        .filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string")
        .map(m => ({ role: m.role, content: m.content.slice(0, 3000) })),
      { role: "user", content: message }
    ];

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        temperature: 0.65,
        max_tokens: 1200
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Groq API error:", response.status, data);
      return res.status(502).json({
        error: data?.error?.message || "تعذر الاتصال بخدمة الذكاء الاصطناعي. تحقق من المفتاح واسم النموذج."
      });
    }

    const answer = data?.choices?.[0]?.message?.content;
    if (!answer) return res.status(502).json({ error: "وصل رد فارغ من خدمة الذكاء الاصطناعي." });
    res.json({ answer });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "حدث خطأ في الخادم. حاول مرة أخرى." });
  }
});


app.post("/api/model", aiLimiter, async (req, res) => {
  try {
    if (!GROQ_API_KEY) return res.status(503).json({ error: "أضف GROQ_API_KEY في إعدادات الاستضافة أولاً." });
    const prompt = String(req.body.prompt || "").trim().slice(0, 700);
    if (!prompt) return res.status(400).json({ error: "اكتب وصف المجسم أولاً." });
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.25,
        messages: [
          { role: "system", content: `حوّل وصف المستخدم إلى تصميم ثلاثي الأبعاد مبسط مكوّن من أشكال هندسية. أعد JSON فقط دون Markdown بهذا الشكل: {"title":"اسم قصير","objects":[{"type":"box|sphere|cylinder|cone|torus","color":"#12baff","position":[0,0,0],"scale":[1,1,1],"rotation":[0,0,0]}]}. استخدم 2 إلى 12 عنصراً. اجعل المجسم متوازناً ومناسباً للعرض، وكل scale أرقام موجبة بين 0.08 و2.5، وكل position بين -2 و2.5. لا تضف خصائص أخرى ولا تنشئ أو تصف أسلحة أو أدوات مؤذية؛ إذا كان الوصف غير مناسب، أعد روبوتاً تعليمياً بسيطاً.` },
          { role: "user", content: prompt }
        ]
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(502).json({ error: data?.error?.message || "تعذر إنشاء التصميم حالياً." });
    let raw = data?.choices?.[0]?.message?.content || "";
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    const scene = JSON.parse(raw);
    const allowed = new Set(["box", "sphere", "cylinder", "cone", "torus"]);
    if (!Array.isArray(scene.objects)) throw new Error("invalid scene");
    scene.objects = scene.objects.slice(0, 12).filter(o => allowed.has(o.type)).map(o => ({
      type: o.type,
      color: /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : "#12baff",
      position: Array.isArray(o.position) && o.position.length === 3 ? o.position.map(v => Math.max(-2, Math.min(2.5, Number(v) || 0))) : [0,0,0],
      scale: Array.isArray(o.scale) && o.scale.length === 3 ? o.scale.map(v => Math.max(0.08, Math.min(2.5, Number(v) || 1))) : [1,1,1],
      rotation: Array.isArray(o.rotation) && o.rotation.length === 3 ? o.rotation.map(v => Number(v) || 0) : [0,0,0]
    }));
    if (!scene.objects.length) throw new Error("empty scene");
    res.json({ title: String(scene.title || "مجسم VORTX").slice(0, 80), objects: scene.objects });
  } catch (err) {
    console.error("3D generation error:", err);
    res.status(502).json({ error: "لم أستطع تحويل الوصف إلى مجسم. جرّب وصفاً أبسط." });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`VORTX running on port ${PORT}`);
});
