function grayscale(red: number, green: number, blue: number) {
  return Math.round(0.2126 * red + 0.7152 * green + 0.0722 * blue);
}

export function desaturate(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(desaturate);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, desaturate(item)]));
  }
  if (typeof value !== "string") return value;

  const hex = /^#([a-f\d]{3}|[a-f\d]{6})$/i.exec(value)?.[1];
  if (hex) {
    const rgb = (hex.length === 3 ? hex.replace(/./g, "$&$&") : hex).match(/../g)!;
    const [red, green, blue] = rgb.map((channel) => parseInt(channel, 16));
    const gray = grayscale(red, green, blue);
    return `rgb(${gray}, ${gray}, ${gray})`;
  }

  const rgb = /^rgba?\(([^)]+)\)$/.exec(value)?.[1];
  if (rgb) {
    const [red, green, blue, alpha] = rgb.split(",").map(Number);
    const gray = grayscale(red, green, blue);
    return alpha === undefined ? `rgb(${gray}, ${gray}, ${gray})` : `rgba(${gray}, ${gray}, ${gray}, ${alpha})`;
  }
  return value.replace(/^(hsla?\(\s*[^,]+,)\s*[^,]+,/, "$1 0%,");
}
