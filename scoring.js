// 服务器端算分：AI 只负责找错和给 0-1 评级，分数由本文件按"当前等级标准"计算
const W = { major: 1.5, minor: 0.75 };          // 严重程度权重
const CAP = { grammar: 20, vocab: 15, structure: 10 };
const part = (b) => (b === "punct" ? "grammar" : b); // 标点计入语法与语言表达
const clamp = (x, d) => Math.min(1, Math.max(0, typeof x === "number" ? x : d));

// 同一句中，错误片段相同或互相包含 => 视为同一个错误，只保留严重程度更高的一条
function dedupe(errs) {
  const out = []; let removed = 0;
  for (const e of errs) {
    const i = out.findIndex((o) => o.sentenceNo === e.sentenceNo && o.span && e.span && (o.span.includes(e.span) || e.span.includes(o.span)));
    if (i < 0) out.push(e);
    else { removed++; if (W[e.severity] > W[out[i].severity]) out[i] = e; }
  }
  return { out, removed };
}

function build(ai, { text, sentences, version, level, rb }) {
  const chars = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const per100 = Math.max(chars, 30) / 100;
  const errs = (ai.errors || []).map((e) => ({
    ...e, sentenceNo: +e.sentenceNo || 0, span: e.span || "",
    severity: W[e.severity] ? e.severity : "minor",
    bucket: ["grammar", "vocab", "punct", "structure"].includes(e.bucket) ? e.bucket : "grammar",
  }));
  const { out, removed } = dedupe(errs);
  const R = ai.ratings || {};
  const lenF = Math.min(1, Math.max(0.4, chars / rb.minChars));
  const base = { grammar: CAP.grammar, vocab: CAP.vocab * clamp(R.vocabFit, 0.7), structure: CAP.structure * clamp(R.structure, 0.7) };
  const raw = { grammar: 0, vocab: 0, structure: 0 };
  out.forEach((e) => { e._raw = (W[e.severity] * rb.k / 12) * CAP[part(e.bucket)] / per100; raw[part(e.bucket)] += e._raw; });
  const scores = { content: +(15 * clamp(R.content, 0.7) * lenF).toFixed(1) };
  for (const p of ["grammar", "vocab", "structure"]) {
    const applied = Math.min(raw[p], base[p]), f = raw[p] ? applied / raw[p] : 0;
    out.forEach((e) => { if (part(e.bucket) === p) e.deduct = +(e._raw * f).toFixed(1); });
    scores[p] = +(base[p] - applied).toFixed(1);
  }
  out.forEach((e) => delete e._raw);
  const sm = ai.sentences || [];
  return {
    grammar: out, suggestions: ai.suggestions || [], vocab: ai.vocab || [], outOfLevel: ai.outOfLevel || [],
    structure: ai.structure || {}, versions: ai.versions || {}, report: ai.report || {},
    scores, scoreNotes_th: R.notes_th || "",
    sentences: sentences.map((t, i) => {
      const s = sm.find((x) => +x.no === i + 1) || {}, n = out.filter((e) => e.sentenceNo === i + 1).length;
      return { no: i + 1, text: t, ok: n ? false : s.ok !== false, errors: n, comment_zh: s.comment_zh || "", comment_th: s.comment_th || "" };
    }),
    meta: { version, level, label: rb.label, expect: rb.expect, vocabSize: rb.vocab, minChars: rb.minChars, chars, strictness: rb.k, duplicatesRemoved: removed, tooShort: chars < rb.minChars },
  };
}
module.exports = { build, dedupe };
