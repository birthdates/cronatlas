const BLOCKS = [' ', '▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

export function sparkline(values: number[]): string {
  const max = Math.max(1, ...values);
  return values
    .map((v) => {
      if (v <= 0) return BLOCKS[0]!;
      const idx = Math.min(BLOCKS.length - 1, Math.max(1, Math.round((v / max) * (BLOCKS.length - 1))));
      return BLOCKS[idx]!;
    })
    .join('');
}

export function hourlyProfile(buckets: Array<{ count: number }>, hours: number): number[] {
  const result: number[] = [];
  for (let h = 0; h < hours; h++) {
    let maxInHour = 0;
    for (let m = 0; m < 60; m++) {
      const idx = h * 60 + m;
      if (idx < buckets.length && buckets[idx]!.count > maxInHour) {
        maxInHour = buckets[idx]!.count;
      }
    }
    result.push(maxInHour);
  }
  return result;
}

export function padRight(text: string, width: number): string {
  return text.length >= width ? text.slice(0, width) : text + ' '.repeat(width - text.length);
}
