// Find the fewest lines that fit. Of those layouts, prefer similar line widths
// so the bubble can hug the longest line without leaving a large blank corner.
export function balanceSpeech(line, available, measure) {
  if (measure(line) <= available) return [line];
  const words = line.split(' ');
  let best = null;
  function fit(start, rows) {
    if (best && rows.length >= best.rows.length) return;
    for (let end = start + 1; end <= words.length; end++) {
      const text = words.slice(start, end).join(' ');
      const width = measure(text);
      if (width > available && end > start + 1) break;
      const next = [...rows, { text, width }];
      if (end < words.length) {
        fit(end, next);
        continue;
      }
      const widest = Math.max(...next.map(row => row.width));
      const whitespace = next.reduce((total, row) => total + (widest - row.width) ** 2, 0);
      if (!best || next.length < best.rows.length || (next.length === best.rows.length && whitespace < best.whitespace)) {
        best = { rows: next, whitespace };
      }
    }
  }
  fit(0, []);
  return best.rows.map(row => row.text);
}
