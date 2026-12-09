/**
 * What: Reduces a long equity curve to what a chart can show.
 * Why: Keeping each bucket's lowest and highest point means no loss disappears.
 * Every bucket keeps two points, so evenly spaced points still mean even time.
 */
export function thinCurve<T extends { equity: number }>(points: T[], limit = 600): T[] {
  if (points.length <= limit) {
    return points;
  }
  const buckets = Math.floor(limit / 2) - 1;
  const kept = new Set([0, points.length - 1]);
  for (let bucket = 0; bucket < buckets; bucket++) {
    const from = Math.floor((bucket * points.length) / buckets);
    const to = Math.floor(((bucket + 1) * points.length) / buckets);
    let low = from;
    let high = from;
    for (let index = from; index < to; index++) {
      if (points[index].equity < points[low].equity) low = index;
      if (points[index].equity > points[high].equity) high = index;
    }
    if (low === high) {
      low = from;
      high = to - 1;
    }
    kept.add(low).add(high);
  }
  return [...kept].sort((a, b) => a - b).map((index) => points[index]);
}
