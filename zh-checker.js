/* zh-checker.js — ตัวตรวจไวยากรณ์จีนแบบ "กฎตายตัว" (ไม่ใช้ AI) ใช้ได้ทั้งในเบราว์เซอร์และ Node
   ใช้: analyzeChinese(text, level) -> { sentences, errors, suggestions, stats, score }
   ข้อจำกัด: จับได้เฉพาะรูปแบบผิดที่เขียนกฎไว้ ประโยคที่ไม่ตรงกฎจะ "ไม่ถูกแจ้ง" ซึ่งไม่ได้แปลว่าถูกต้อง */

const MEASURE = { 书: "本", 车: "辆", 衣服: "件", 电影: "部", 歌: "首", 桌子: "张", 椅子: "把", 工作: "份", 问题: "个", 朋友: "个" };
const MEAS_RE = new RegExp("一个(书|车|衣服|电影|歌|桌子|椅子)", "g");

// type: "error" = ผิดแน่ชัด | "likely" = น่าจะผิด (certain:false) | "suggest" = ผิดไม่ได้แต่ธรรมชาติกว่า
const RULES = [
  { id: "le-after-go", type: "error", cat: "补语/了的位置", re: /去([\u4e00-\u9fff]{1,4}?)了(学习|看|买|吃|玩|工作|见|办|上)/g,
    fix: (m) => `去${m[1]}${m[2]}`, th: "「了」วางผิดที่ ในประโยค 去+สถานที่+กริยา ไม่ใส่ 了 คั่นกลาง ใส่ท้ายประโยคถ้าต้องการบอกว่าเกิดขึ้นแล้ว", rule: "去 + สถานที่ + กริยา (+了 ท้ายประโยค)", ex: ["昨天我去学校学习中文了。", "เมื่อวานฉันไปโรงเรียนเรียนภาษาจีน"] },
  { id: "like-order", type: "error", cat: "语序", re: /喜欢(?!学习)([\u4e00-\u9fff]{1,3})学习/g,
    fix: (m) => `喜欢学习${m[1]}`, th: "ลำดับคำผิด กริยา 学习 ต้องมาก่อนกรรม", rule: "喜欢 + กริยา + กรรม", ex: ["我喜欢学习中文。", "ฉันชอบเรียนภาษาจีน"] },
  { id: "eat-meal", type: "error", cat: "词语搭配", re: /吃饭(早餐|午餐|晚餐|早饭|午饭|晚饭)/g,
    fix: (m) => `吃${m[1]}`, th: "「吃饭」กับชื่อมื้ออาหารใช้ซ้อนกันไม่ได้ ใช้ 吃+มื้ออาหาร", rule: "吃 + ชื่ออาหาร/มื้อ", ex: ["我每天吃早餐。", "ฉันกินอาหารเช้าทุกวัน"] },
  { id: "shi-hen", type: "error", cat: "谓语", re: /是很(困难|难|好|高|大|小|多|少|贵|便宜|漂亮|重要|有意思|容易|简单|累|忙)(?!的)/g,
    fix: (m) => `很${m[1]}`, th: "คำคุณศัพท์เป็นภาคแสดงได้โดยตรง ไม่ต้องใช้ 是 (ถ้าต้องการเน้นให้ใช้ 是…的)", rule: "S + 很 + Adj (ไม่ใช้ 是)", ex: ["学习中文很困难。", "การเรียนภาษาจีนยาก"] },
  { id: "ask-yixia", type: "error", cat: "语序", re: /问(老师|他|她|你|朋友|医生)问题一下/g,
    fix: (m) => `问${m[1]}一个问题 / 问一下${m[1]}`, th: "「一下」ต้องตามหลังกริยาทันที และกรรมสองตัวเรียงเป็น 问+คน+คำถาม", rule: "问 + คน + 一个问题 / 问一下 + คน", ex: ["我问老师一个问题。", "ฉันถามครูหนึ่งคำถาม"] },
  { id: "bi-hen", type: "error", cat: "比字句", re: /比([^，。,！？；]{1,10}?)(很|非常|十分|太)(好|高|大|多|快|漂亮|贵|强)/g,
    fix: (m) => `比${m[1]}${m[3]}`, th: "ประโยค 比 ห้ามมี 很/非常/十分 ข้างหน้าคำคุณศัพท์ ใช้ 更/还 หรือใส่ส่วนต่างได้ (多了/一点)", rule: "A + 比 + B + Adj (+ ส่วนต่าง)", ex: ["他学得比我好。", "เขาเรียนได้ดีกว่าฉัน"] },
  { id: "de-complement", type: "error", cat: "补语", re: /(说|写|唱|学|看|听|做|讲)(中文|汉语|英语|汉字|歌|话|日语)得/g,
    fix: (m) => `${m[1]}${m[2]}${m[1]}得`, th: "ส่วนเสริมระดับ (得) ต้องวางหลังกริยาที่ซ้ำ: กริยา+กรรม+กริยา+得+คุณศัพท์", rule: "V + O + V + 得 + Adj", ex: ["我中文说得很流利。", "ฉันพูดภาษาจีนได้คล่อง"] },
  { id: "job-place", type: "error", cat: "语序/量词", re: /(找到|找)一个工作在([\u4e00-\u9fff]{1,6})/g,
    fix: (m) => `在${m[2]}${m[1]}一份工作`, th: "คำบอกสถานที่ (在+สถานที่) ต้องมาก่อนกริยาและใช้ลักษณนาม 份 กับงาน", rule: "S + 在 + สถานที่ + กริยา + กรรม", ex: ["我想在中国找到一份工作。", "ฉันอยากหางานในจีน"] },
  { id: "habit-le", type: "likely", cat: "时态与体", re: /(每天|每周|每年|每月|经常|总是|常常|一般)([^，。！？；]{0,10}?)了(?=[，。！？；]|$|然后|但是|所以)/g,
    fix: (m) => `${m[1]}${m[2]}`, th: "การกระทำที่ทำเป็นประจำปกติไม่ใช้ 了 (ใช้ 了 กับเหตุการณ์ที่เกิดจบแล้วครั้งเดียว) อาจมีกรณียกเว้น", rule: "กิจวัตร ≠ 了", ex: ["我每天早上六点起床。", "ฉันตื่นหกโมงเช้าทุกวัน"] },
  { id: "double-degree", type: "error", cat: "状语", re: /(很|非常|特别|十分)(很|非常|特别|十分)/g,
    fix: (m) => m[1], th: "ใช้คำบอกระดับซ้อนกัน เลือกใช้คำเดียว", rule: "ระดับ 1 คำต่อ 1 คุณศัพท์", ex: ["我非常喜欢中文。", "ฉันชอบภาษาจีนมาก"] },
  { id: "dup-char", type: "error", cat: "句子重复", re: /(的|了|是|在|有|和)\1/g,
    fix: (m) => m[1], th: "พิมพ์ซ้ำตัวเดิมติดกัน", rule: "ตรวจการพิมพ์ซ้ำ", ex: ["", ""] },
  { id: "meiyou-le", type: "error", cat: "时态与体", re: /没(?:有)?(去|吃|看|买|来|做|学|写|说|喝)([^，。！？；]{0,6}?)了/g,
    fix: (m) => `没有${m[1]}${m[2]}`, th: "ปฏิเสธการกระทำในอดีตใช้ 没(有) โดยไม่มี 了 ท้ายประโยค", rule: "没(有) + V (ไม่มี 了)", ex: ["我昨天没有去学校。", "เมื่อวานฉันไม่ได้ไปโรงเรียน"] },
  { id: "measure", type: "error", cat: "量词", re: MEAS_RE,
    fix: (m) => `一${MEASURE[m[1]]}${m[1]}`, th: "ใช้ลักษณนามไม่ตรงกับคำนาม", rule: "ตัวเลข + ลักษณนาม + นาม", ex: ["我买了一本书。", "ฉันซื้อหนังสือหนึ่งเล่ม"] },
  { id: "half-punct", type: "error", cat: "标点符号", re: /[\u4e00-\u9fff][,;?!:]/g,
    fix: (m) => m[0][0] + { ",": "，", ";": "；", "?": "？", "!": "！", ":": "：" }[m[0][1]], th: "ในข้อความจีนควรใช้เครื่องหมายวรรคตอนแบบเต็มความกว้าง", rule: "，。？！；：", ex: ["", ""] },
  { id: "nomatch-end", type: "suggest", cat: "标点符号", re: /[\u4e00-\u9fff]$/g,
    fix: (m) => m[0] + "。", th: "ประโยคจบควรมีเครื่องหมาย 。", rule: "จบประโยคด้วย 。", ex: ["", ""] },
];

function splitSentences(text) {
  return (text.match(/[^。！？!?\n]+[。！？!?]?/g) || []).map((s) => s.trim()).filter(Boolean);
}

// ตารางระดับคำศัพท์ HSK 3.0: เติมจาก "รายการคำศัพท์ทางการของ CTI" เองเท่านั้น รูปแบบ { "学习": 1, "困难": 4 }
// ถ้าไม่พบคำในตาราง จะตอบ "ไม่ยืนยัน" ห้ามเดา
const HSK_VOCAB = {};
function hskLevelOf(word) {
  return HSK_VOCAB[word] ?? "ไม่ยืนยัน";
}

function analyzeChinese(text, level = "4") {
  const errors = [], suggestions = [];
  const sentences = splitSentences(text);
  sentences.forEach((s, i) => {
    RULES.forEach((r) => {
      r.re.lastIndex = 0;
      let m;
      while ((m = r.re.exec(s))) {
        const corrected = s.replace(m[0], r.fix(m));
        const item = { sentenceNo: i + 1, original: s, corrected, position: `"${m[0]}"`, type: r.cat, explanation_th: r.th, rule: r.rule, example_zh: r.ex[0], example_th: r.ex[1], certain: r.type === "error", ruleId: r.id };
        (r.type === "suggest" ? suggestions : errors).push(item);
        if (m[0].length === 0) r.re.lastIndex++;
      }
    });
  });
  const zh = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const hard = errors.filter((e) => e.certain).length, soft = errors.length - hard;
  const penalty = Math.min(20, Math.round(hard * 1.5 + soft * 0.5));
  return {
    sentences, errors, suggestions,
    stats: { chars: zh, sentenceCount: sentences.length, level },
    score: { grammar: Math.max(0, 20 - penalty), note: "ประมาณจากกฎตายตัวเท่านั้น ไม่ใช่การประเมินเต็มรูปแบบ" },
    disclaimer: "ผลนี้มาจากกฎที่เขียนไว้ล่วงหน้า ประโยคที่ไม่ถูกแจ้ง ไม่ได้แปลว่าถูกต้อง 100%",
  };
}

if (typeof module !== "undefined") module.exports = { analyzeChinese, RULES, hskLevelOf, HSK_VOCAB };
