export const SEARCH_FILTER_HASH_COUNT = 4;

function getHashPair(value) {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x85ebca6b) >>> 0;
  }
  return [first, (second | 1) >>> 0];
}

export function createSearchFilter(text) {
  const characters = Array.from(text.toLocaleLowerCase());
  const grams = new Set();
  for (const width of [2, 3]) {
    for (let index = 0; index <= characters.length - width; index += 1) {
      grams.add(characters.slice(index, index + width).join(''));
    }
  }

  const bitCount = Math.max(256, Math.ceil(grams.size * 6 / 8) * 8);
  const bytes = Buffer.alloc(bitCount / 8);
  for (const gram of grams) {
    const [first, step] = getHashPair(gram);
    for (let index = 0; index < SEARCH_FILTER_HASH_COUNT; index += 1) {
      const position = (first + index * step) % bitCount;
      bytes[position >> 3] |= 1 << (position & 7);
    }
  }
  return { bitCount, bloom: bytes.toString('base64') };
}
