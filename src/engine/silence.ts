export function trimLeadingSilence(left: Float32Array, right: Float32Array, sampleRate: number): { left: Float32Array; right: Float32Array } {
  const threshold = 0.002;
  const length = Math.min(left.length, right.length);
  let first = length;
  for (let index = 0; index < length; index += 1) {
    if (Math.abs(left[index] ?? 0) >= threshold || Math.abs(right[index] ?? 0) >= threshold) {
      first = index;
      break;
    }
  }
  if (first === length) return { left, right };
  const start = Math.max(0, first - Math.floor(sampleRate * 0.02));
  if (start < Math.floor(sampleRate * 0.05)) return { left, right };
  return { left: left.subarray(start), right: right.subarray(start) };
}
