'use strict';
// Scoring rules, copied from imbento/engine.js (readiness section). test/test.js checks they still match.
(function (root) {
  const READINESS_CHECKED = '2026-11-21';
  const READINESS_LENSES = { SF: { name: 'Strategic fit', max: 30 }, OV: { name: 'Opportunity value', max: 10 }, D: { name: 'Desirability', max: 40 }, V: { name: 'Viability', max: 20 }, F: { name: 'Feasibility', max: 30 }, A: { name: 'Adaptability', max: 40 } };
  const RR_LENSES = ['D', 'V', 'F', 'A'];
  const READINESS_ITEMS = [
    { code: 'SF1', lens: 'SF', label: 'Institutional mandate', action: 'Check your institution\'s priority areas and write one line on how this project fits.' },
    { code: 'SF2', lens: 'SF', label: 'Innovation guidance', action: 'Read your institution\'s technology transfer policy and confirm this project follows it.' },
    { code: 'SF3', lens: 'SF', label: 'Leadership support', action: 'Ask one senior sponsor (a dean, director, or technology transfer head) to back the project in writing.' },
    { code: 'OV', lens: 'OV', label: 'Opportunity value', action: 'Estimate the size of the prize: how many users or buyers, at what price, and the public benefit if it works.' },
    { code: 'D1', lens: 'D', label: 'Customer segment', action: 'Interview 5 people in your target group about the problem you solve.' },
    { code: 'D2', lens: 'D', label: 'Value proposition', action: 'Show the idea to those people and note whether they say they would use it.' },
    { code: 'D3', lens: 'D', label: 'Channels', action: 'Find out how users or buyers would actually get it (distributor, hospital purchasing, direct sale) and test one route.' },
    { code: 'D4', lens: 'D', label: 'Customer relationship', action: 'Stay in touch with early users or buyers and record who comes back or asks for more.' },
    { code: 'V1', lens: 'V', label: 'Revenues', action: 'Ask likely buyers what they would pay and how; try to get a letter of intent.' },
    { code: 'V2', lens: 'V', label: 'Costs', action: 'List the cost to make and deliver one unit or service, with supplier quotes.' },
    { code: 'F1', lens: 'F', label: 'Key resources', action: 'List the equipment, materials, and know-how you still lack to make it at the size you intend.' },
    { code: 'F2', lens: 'F', label: 'Key activities', action: 'Name the critical steps (making, testing, regulatory filing) and who will do each.' },
    { code: 'F3', lens: 'F', label: 'Key partners', action: 'Talk to a manufacturer, hospital, or licensee who may work with you and get a written expression of interest.' },
    { code: 'A1', lens: 'A', label: 'Industry forces', action: 'Compare with 3 existing products or patents and write why yours wins.' },
    { code: 'A2', lens: 'A', label: 'Market forces', action: 'Note known market shifts (prices, buyers, procurement rules) and how your plan responds.' },
    { code: 'A3', lens: 'A', label: 'Key trends', action: 'List the technology, regulatory, and social trends that help or hurt you.' },
    { code: 'A4', lens: 'A', label: 'Macroeconomic forces', action: 'Check costs, exchange rates, and infrastructure (power, cold chain, internet) where it will be used.' }
  ];
  const QUADRANTS = {
    rising_star: { name: 'Rising Star', advice: 'High potential, strong evidence. Accelerate the commercialisation pathway now.' },
    promising_concept: { name: 'Promising Concept', advice: 'High potential, weak evidence. Invest in testing and validation before you commit to a pathway.' },
    safe_play: { name: 'Safe Play', advice: 'Modest potential, solid evidence. Optimise the current pathway and do not over-invest.' },
    niche: { name: 'Niche Opportunity', advice: 'Limited potential, weak evidence. Reconsider the fit, explore alternatives, or retire the project.' }
  };

  // One score: a whole number 0 to 10, typed as a number or as 1 to 2 digits. Anything else counts as not answered.
  function scoreOf(v) {
    if (typeof v === 'string') v = /^\s*\d{1,2}\s*$/.test(v) ? Number(v) : NaN;
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10 ? v : null;
  }
  function ovBand(ov) { return ov === null || ov === undefined ? null : ov >= 7 ? 'high' : ov >= 4 ? 'mid' : 'low'; }
  function rrBand(rr) { return rr === null || rr === undefined ? null : rr >= 85 ? 'high' : rr >= 45 ? 'mid' : 'low'; }

  function readiness(scores) {
    const src = scores && typeof scores === 'object' ? scores : {};
    const items = {};
    for (const it of READINESS_ITEMS) items[it.code] = Object.prototype.hasOwnProperty.call(src, it.code) ? scoreOf(src[it.code]) : null;
    const lens = {};
    for (const key of Object.keys(READINESS_LENSES)) {
      const codes = READINESS_ITEMS.filter((i) => i.lens === key).map((i) => i.code);
      const given = codes.filter((c) => items[c] !== null);
      const got = given.reduce((s, c) => s + items[c], 0);
      lens[key] = { name: READINESS_LENSES[key].name, max: READINESS_LENSES[key].max, got, answered: given.length, of: codes.length, done: given.length === codes.length };
    }
    const answered = READINESS_ITEMS.filter((i) => items[i.code] !== null).length;
    const rrDone = RR_LENSES.every((k) => lens[k].done);
    const rr = rrDone ? RR_LENSES.reduce((s, k) => s + lens[k].got, 0) : null;
    const ov = items.OV;
    const ovB = ovBand(ov), rrB = rrBand(rr);
    let quadrant = null;
    if (ovB && rrB) quadrant = ovB === 'high' ? (rrB === 'high' ? 'rising_star' : 'promising_concept') : (rrB === 'high' ? 'safe_play' : 'niche');
    // Evidence gaps: Risk Reduction items scored 4 or less, lowest first; then items not yet answered.
    const rrItems = READINESS_ITEMS.filter((i) => RR_LENSES.includes(i.lens));
    const gaps = rrItems.filter((i) => items[i.code] !== null && items[i.code] <= 4).sort((a, b) => items[a.code] - items[b.code]).map((i) => ({ code: i.code, label: i.label, score: items[i.code], action: i.action }));
    const unanswered = rrItems.filter((i) => items[i.code] === null).map((i) => ({ code: i.code, label: i.label }));
    return { items, lens, answered, of: READINESS_ITEMS.length, complete: answered === READINESS_ITEMS.length, strategicFit: lens.SF.done ? lens.SF.got : null, ov, ovBand: ovB, rr, rrMax: 130, rrBand: rrB, quadrant, quadrantName: quadrant ? QUADRANTS[quadrant].name : '', advice: quadrant ? QUADRANTS[quadrant].advice : '', gaps, unanswered };
  }

  const api = { READINESS_LENSES, READINESS_ITEMS, scoreOf, ovBand, rrBand, readiness };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
