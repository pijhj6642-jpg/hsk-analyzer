// 各版本、各等级独立评分标准。k = 严格系数（越高，同样的错误扣分越多）
// vocab = 累计词汇量（约数，仅供参考，请以官方标准为准）；minChars = 期望最少汉字数
const mk = (vocab, minChars, k, expect) => ({ vocab, minChars, k, expect });
const X = {
  1: "只要求简单短句和最基础的词汇，不要求复杂句",
  2: "能写连贯的几句话，会用 了/过/着、比、因为…所以 等基础结构",
  3: "能写短文，句子基本通顺，会用 把、被、虽然…但是 等",
  4: "结构完整，关联词使用较准确，词语搭配基本正确",
  5: "要求逻辑清晰、衔接自然，能用较书面的表达和复杂句式",
  6: "要求语体恰当、用词精准、层次分明，仅允许少量失误",
  7: "要求接近母语者的准确、得体、有论证深度的表达",
};
const mkv = (label, vocab, min, k, levels) => ({
  label,
  levels: Object.fromEntries(levels.map((l, i) => [l, mk(vocab[i], min[i], k[i], X[i + 1])])),
});
const RUBRICS = {
  "3.0": mkv("HSK 3.0（三等九级，2021《国际中文教育中文水平等级标准》）",
    [500, 1272, 2245, 3245, 4316, 5456, 11092], [30, 50, 80, 120, 200, 300, 400], [.6, .8, 1, 1.2, 1.4, 1.6, 1.8],
    ["1", "2", "3", "4", "5", "6", "7-9"]),
  "2.0": mkv("HSK 2.0（六级）",
    [150, 300, 600, 1200, 2500, 5000], [30, 50, 80, 120, 200, 300], [.6, .8, 1, 1.2, 1.5, 1.8],
    ["1", "2", "3", "4", "5", "6"]),
};
function getRubric(version, level) {
  const v = RUBRICS[version]; const l = v && v.levels[String(level)];
  return l ? { ...l, label: v.label } : null;
}
module.exports = { RUBRICS, getRubric };
