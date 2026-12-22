/** the order brick types are listed in, and the ones sold by the foot instead of by the piece */
export const BRICK_ORDER = ["১ নং ইট", "২ নং ইট", "পিকেট", "১ নং আদলা", "২ নং আদলা", "মিক্সার আদলা", "অন্যান্য"];
export const ADLA_NAMES = new Set(["১ নং আদলা", "২ নং আদলা", "মিক্সার আদলা"]);
export const OTHERS_NAME = "অন্যান্য";

export const sortBricks = <T extends { name: string }>(list: T[]) =>
  [...list].sort((a, b) => {
    const at = (n: string) => { const i = BRICK_ORDER.indexOf(n); return i === -1 ? BRICK_ORDER.length : i; };
    return at(a.name) - at(b.name) || a.name.localeCompare(b.name);
  });
