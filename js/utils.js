export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const fixed = (value) => value.toFixed(1);
export const signed = (value) => Math.abs(value) < .05 ? '0.0' : (value < 0 ? '−' : '+') + fixed(Math.abs(value));
