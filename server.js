require("dotenv").config();
const express = require("express");
const path = require("path");
const app = express();
app.set("trust proxy", 1); // Render อยู่หลังพร็อกซี ทำให้ req.ip เป็น IP ผู้ใช้จริง
app.disable("x-powered-by");
app.use((_, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});
app.use(express.json({ limit: "200kb" }));
app.use(express.static(path.join(__dirname, "public")));

// Lightweight per-process rate limit for public deployments.
const requestCounts = new Map();
app.use("/api", (req, res, next) => {
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const record = requestCounts.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now > record.resetAt) { record.count = 0; record.resetAt = now + 60_000; }
  record.count += 1;
  requestCounts.set(key, record);
  if (record.count > 30) return res.status(429).json({ error: "RATE_LIMIT", message: "ส่งคำขอถี่เกินไป กรุณารอประมาณ 1 นาทีแล้วลองใหม่" });
  // Periodically remove expired entries to keep memory bounded.
  if (requestCounts.size > 2000) {
    for (const [ip, item] of requestCounts) if (now > item.resetAt) requestCounts.delete(ip);
  }
  next();
});

const KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";

const RULES = `คุณคือครูสอนภาษาจีนผู้เชี่ยวชาญ HSK 3.0 ตอบเป็นภาษาไทย (คำศัพท์วิชาการเป็นจีน) ตัวอย่างและคำแก้เป็นภาษาจีน
กฎเหล็ก:
- วิเคราะห์จากข้อความที่ส่งมาเท่านั้น ห้ามแต่งข้อผิดพลาดที่ไม่มีจริง
- 语法正确的句子绝不能放入 errors；仅仅不够自然、语体不佳或可以更地道的表达放 suggestions
- 不确定时 certain=false；不要把语义奇怪、内容荒诞或不合常理直接判为语法错误
- ห้ามเดาระดับ HSK ของคำ ถ้าไม่มั่นใจให้ level="ไม่ยืนยัน"
- คะแนนเป็นเกณฑ์ฝึกเขียนของเว็บไซต์ ไม่ใช่คะแนนสอบ/CTI จริง
- 不得擅自改变原文意思、人物关系、时间、地点或事件；修改版尽量少改，优秀表达版也必须保留原意并符合所选等级
- ตอบเป็น JSON ล้วน ไม่มี markdown`;

const ANALYZE_SCHEMA = `{
"grammar":[{"original":"","corrected":"","position":"","type":"主语/谓语/语序/介词/助词/把字句/标点/中式中文表达 ฯลฯ","explanation_th":"","rule":"","example_zh":"","example_th":"","certain":true}],
"suggestions":[{"original":"","better":"","explanation_th":""}],
"vocab":[{"word":"","pinyin":"","meaning_th":"","note_th":"ความเหมาะสม/ใช้ผิดบริบท/ซ้ำซ้อน/ทางเลือก/ความต่างกับคำใกล้เคียง","level":""}],
"structure":{"开头":{"ok":true,"comment_th":""},"主体":{},"结尾":{},"逻辑":{},"衔接":{},"过渡词":{},"内容完整度":{}},
"scores":{"content":0-15,"grammar":0-20,"vocab":0-15,"structure":0-10},
"scoreNotes_th":"",
"versions":{"revised":"修改版 ภาษาจีน","excellent":"优秀表达版 ภาษาจีน","changes_th":["อธิบายจุดที่ปรับ"]},
"report":{"strengths":[],"weaknesses":[],"top_errors":[""],"review_grammar":[],"new_vocab":[{"word":"","pinyin":"","meaning_th":""}],"plan7":["วันที่ 1: ..."],"next_goal":""}}`;

async function claude(system, user) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: 8000, system, messages: [{ role: "user", content: user }] }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d?.error?.message || "Claude API error " + r.status);
  const t = d.content.map((c) => c.text || "").join("");
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  if (s < 0) throw new Error("AI ตอบกลับในรูปแบบที่อ่านไม่ได้");
  return JSON.parse(t.slice(s, e + 1));
}

function guard(req, res) {
  if (!KEY) {
    res.status(503).json({ error: "NO_KEY", message: "ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY — คัดลอก .env.example เป็น .env ใส่ API Key แล้วรีสตาร์ตเซิร์ฟเวอร์" });
    return false;
  }
  return true;
}

app.get("/healthz", (_, res) => res.status(200).json({ ok: true }));
app.get("/api/status", (_, res) => res.json({ ready: !!KEY, model: MODEL }));

const { getRubric } = require("./rubrics");
const { build } = require("./scoring");
const { analyzeChinese } = require("./zh-checker");

const AI_SCHEMA = `{
"sentences":[{"no":1,"ok":true,"comment_zh":"逐句简评","comment_th":"สรุปสั้นๆ"}],
"errors":[{"sentenceNo":1,"original":"原句","span":"错误片段(必须是原句中的原文)","corrected":"改后的整句","position":"错误位置说明","type":"语法/语序/词语搭配/标点/逻辑…","bucket":"grammar|vocab|punct|structure","severity":"major|minor","explanation_zh":"错误原因(中文)","explanation_th":"คำอธิบายภาษาไทย","rule":"相关语法规则","example_zh":"","example_th":"","certain":true}],
"suggestions":[{"original":"","better":"","explanation_th":""}],
"vocab":[{"word":"","pinyin":"","meaning_th":"","note_th":"是否符合本级/搭配分析","level":"官方等级或 不确定"}],
"outOfLevel":[{"word":"","pinyin":"","meaning_th":"","levelNote":"高于/低于本级的说明"}],
"structure":{"开头":{"ok":true,"comment_th":""},"主体":{},"结尾":{},"逻辑":{},"衔接":{},"过渡词":{},"内容完整度":{}},
"ratings":{"content":0.0,"vocabFit":0.0,"structure":0.0,"notes_th":"说明为何给这些评级"},
"versions":{"revised":"修改版","excellent":"优秀表达版","changes_th":[""]},
"report":{"strengths":[],"weaknesses":[],"top_errors":[""],"review_grammar":[],"new_vocab":[{"word":"","pinyin":"","meaning_th":""}],"plan7":[""],"next_goal":""}}`;

function splitSentences(t) { return (t.match(/[^。！？!?\n]+[。！？!?]?/g) || []).map((x) => x.trim()).filter(Boolean); }

function validateAIResult(ai, sentences) {
  // 防止模型输出不存在的原句/错误片段，避免前端显示“凭空捏造”的错误。
  if (!ai || typeof ai !== "object") throw new Error("AI 返回的数据格式不正确");
  const validErrors = (Array.isArray(ai.errors) ? ai.errors : []).filter((e) => {
    const n = Number(e.sentenceNo);
    if (!Number.isInteger(n) || n < 1 || n > sentences.length) return false;
    const source = sentences[n - 1];
    return typeof e.original === "string" && e.original.trim() === source &&
      typeof e.span === "string" && e.span.length > 0 && source.includes(e.span) &&
      typeof e.corrected === "string" && e.corrected.trim().length > 0;
  });
  ai.errors = validErrors;
  ai.suggestions = (Array.isArray(ai.suggestions) ? ai.suggestions : []).filter((x) =>
    typeof x.original === "string" && sentences.includes(x.original.trim()) &&
    typeof x.better === "string" && x.better.trim().length > 0
  );
  ai.sentences = Array.isArray(ai.sentences) ? ai.sentences.filter((x) =>
    Number.isInteger(Number(x.no)) && Number(x.no) >= 1 && Number(x.no) <= sentences.length
  ) : [];
  return ai;
}

app.post("/api/analyze", async (req, res) => {
  if (!guard(req, res)) return;
  const { text, level } = req.body || {};
  const version = String(req.body?.version || "3.0");
  const rb = getRubric(version, level);
  if (!rb) return res.status(400).json({ error: "BAD", message: `HSK ${version} 没有「${level}」级 / ไม่มีระดับนี้ในเวอร์ชันที่เลือก` });
  if (typeof text !== "string" || text.trim().length < 5) return res.status(400).json({ error: "BAD", message: "กรุณาใส่บทความภาษาจีนอย่างน้อย 5 ตัวอักษร" });
  if (text.length > 8000) return res.status(400).json({ error: "BAD", message: "บทความยาวเกิน 8000 ตัวอักษร" });
  const sentences = splitSentences(text);
  const hints = analyzeChinese(text, level).errors.map((e) => ({ sentenceNo: e.sentenceNo, span: e.position, rule: e.rule, certain: e.certain }));
  const prompt = `标准: ${rb.label}；当前等级: ${level}（累计词汇量约 ${rb.vocab} 词，仅供参考；无法确认某词的官方等级时 level 写"不确定"，禁止猜测）。
本级要求: ${rb.expect}。请严格按"本级标准"评价：同一篇作文在不同等级下 ratings 应不同（低于本级应有水平、或明显超纲，都要体现在 vocabFit/structure/content 中）。
逐句检查下面编号的每一句（sentences 必须覆盖每一句），检查：语法、词汇(是否符合本级)、词语搭配、语义、逻辑、标点。特别注意：
- “喝了一个苹果”属于动词与宾语搭配问题，可建议改为“吃了一个苹果”；必须引用原文。
- 内容荒诞/故意搞笑（如“不要吃书”“跳进教室的窗户”）不等于语法错误；若句法成立，只能在语义/逻辑建议中温和指出，不能编造语法规则。
- “昨天他睡觉了”等句子本身可以成立，不能仅因上下文奇怪就判语法错。
- 不要把正确句子改成另一种意思；若原句可以成立，保留原句。
- errors[].original 必须与输入中的完整原句完全一致；errors[].span 必须是该原句中连续出现的原文片段，不能写解释或改后文字。
规则：1) 每个真实错误只报告一次，只归入一个 bucket；2) 正确但不够自然的放 suggestions，不放 errors；3) 不确定时 certain=false；4) 不得编造不存在的错误；5) explanation_zh 用中文，explanation_th 用泰语。
规则检查器提示（可能误报，需自行判断）: ${JSON.stringify(hints)}
只返回如下结构的 JSON:
${AI_SCHEMA}

句子:
${sentences.map((x, i) => `${i + 1}. ${x}`).join("\n")}`;
  try {
    const ai = validateAIResult(await claude(RULES, prompt), sentences);
    res.json(build(ai, { text, sentences, version, level, rb }));
  } catch (e) {
    console.error("Analyze failed:", e.message);
    res.status(502).json({ error: "AI", message: "ระบบ AI ไม่สามารถวิเคราะห์ได้ในขณะนี้ กรุณาตรวจสอบ API Key/รุ่นโมเดล หรือทดลองอีกครั้ง" });
  }
});

app.post("/api/exercises", async (req, res) => {
  if (!guard(req, res)) return;
  const { errors, level } = req.body || {};
  if (!Array.isArray(errors) || errors.length === 0 || typeof level !== "string") return res.status(400).json({ error: "BAD", message: "ไม่พบข้อมูลข้อผิดพลาดสำหรับสร้างแบบฝึกหัด" });
  try {
    const out = await claude(RULES, `สร้างแบบฝึกหัด 8 ข้อ HSK ${req.body.version || "3.0"} ระดับ ${level} จากข้อผิดพลาดจริงของนักเรียนนี้ (ผสมประเภท: 填空, 排序, 改错, 造句, 选择) :\n${JSON.stringify(errors).slice(0, 6000)}\nตอบ JSON: {"items":[{"type":"","question":"","options":[],"answer":"","explain_th":""}]}`);
    res.json(out);
  } catch (e) {
    console.error("Exercise generation failed:", e.message);
    res.status(502).json({ error: "AI", message: "ระบบ AI สร้างแบบฝึกหัดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log("HSK Analyzer listening on port " + PORT + (KEY ? "" : "  (⚠ no API key)")));
