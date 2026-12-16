import { pinyin } from "pinyin-pro";
const norm = (s: string) => s.normalize("NFKC").toLowerCase();
const words = new Map<string, string>();
function romanize(value: string) {
  const prev = words.get(value);
  if (prev !== undefined) return prev;
  if (words.size > 32000) words.clear();
  const result = pinyin(value, {
    toneType: "none",
    type: "array",
    nonZh: "consecutive",
  });
  const text = result.join("") + " " + result.map((s) => s[0]).join("");
  words.set(value, text);
  return text;
}
function fuzzy(q: string, hay: string) {
  let i = 0;
  for (const c of hay) if (q[i] === c && ++i === q.length) return true;
  return false;
}
export function findNodes<T extends { name: string; path: string }>(
  nodes: Iterable<T>,
  input: string,
  limit: number,
  terms?: Map<T, { name: string; path: string }>,
) {
  const q = norm(input).trim().replace(/\\/g, "/"),
    parts = q.split(/\s+/);
  const levels: T[][] = Array.from({ length: 6 }, () => []);
  for (const n of nodes) {
    const { name, path } = terms?.get(n) ?? {
      name: norm(n.name),
      path: norm(n.path),
    };
    let rank =
      name === q || path === q
        ? 0
        : name.startsWith(q)
          ? 1
          : name.includes(q)
            ? 2
            : parts.every((p) => path.includes(p))
              ? 3
              : -1;
    if (
      rank < 0 &&
      /^[a-z]+$/.test(q) &&
      /[\u3400-\u9fff]/.test(name) &&
      romanize(name).includes(q)
    )
      rank = 4;
    if (rank < 0 && q.length >= 2 && fuzzy(q, name)) rank = 5;
    if (rank >= 0 && levels[rank].length < limit) levels[rank].push(n);
    if (!q && levels[1].length === limit) break;
  }
  return levels.flat().slice(0, limit);
}
