/**
 * MediaRecorder writes WebM without a Duration field, so players report an
 * unknown length and seeking breaks. This adds Duration to the Info element.
 * The Segment uses an unknown size, so its children can grow in place.
 */

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_DURATION = 0x4489;
const ID_TIMECODE_SCALE = 0x2ad7b1;

interface ElementId {
  id: number;
  length: number;
}

interface ElementSize {
  value: number;
  length: number;
  unknown: boolean;
}

function readId(data: Uint8Array, pos: number): ElementId | null {
  if (pos < 0 || pos >= data.length) return null;
  const first = data[pos];
  let length = 1;
  while (length <= 4 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 4 || pos + length > data.length) return null;

  let id = 0;
  for (let i = 0; i < length; i++) id = id * 256 + data[pos + i];
  return { id, length };
}

function readSize(data: Uint8Array, pos: number): ElementSize | null {
  if (pos < 0 || pos >= data.length) return null;
  const first = data[pos];
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || pos + length > data.length) return null;

  let value = first & (0xff >> length);
  let unknown = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + data[pos + i];
    if (data[pos + i] !== 0xff) unknown = false;
  }
  return { value, length, unknown };
}

/** Shortest byte length that can hold the value without looking "unknown". */
function sizeLengthFor(value: number): number {
  for (let length = 1; length <= 8; length++) {
    if (value < Math.pow(2, 7 * length) - 1) return length;
  }
  return 8;
}

function encodeSize(value: number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let rest = value;
  for (let i = length - 1; i >= 0; i--) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  bytes[0] |= 0x80 >> (length - 1);
  return bytes;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Duration element: id, 8-byte float size, then the value in timecode units. */
function buildDuration(units: number): Uint8Array {
  const bytes = new Uint8Array(11);
  bytes[0] = (ID_DURATION >> 8) & 0xff;
  bytes[1] = ID_DURATION & 0xff;
  bytes[2] = 0x88;
  new DataView(bytes.buffer).setFloat64(3, units);
  return bytes;
}

function readTimecodeScale(data: Uint8Array, bodyStart: number, bodyEnd: number): number {
  let cursor = bodyStart;
  while (cursor < bodyEnd) {
    const id = readId(data, cursor);
    if (!id) break;
    const size = readSize(data, cursor + id.length);
    if (!size || size.unknown) break;
    const childBody = cursor + id.length + size.length;
    if (id.id === ID_TIMECODE_SCALE) {
      let value = 0;
      for (let i = 0; i < size.value && childBody + i < bodyEnd; i++) {
        value = value * 256 + data[childBody + i];
      }
      if (value > 0) return value;
    }
    cursor = childBody + size.value;
  }
  return 1_000_000;
}

/**
 * Return a copy of the WebM with a Duration of `durationMs` in its Info element.
 * Falls back to the input bytes if the layout is not what we expect.
 */
export function withWebmDuration(input: ArrayBuffer, durationMs: number): Uint8Array {
  const data = new Uint8Array(input);
  const duration = Math.max(1, Math.round(durationMs));

  const ebmlId = readId(data, 0);
  if (!ebmlId || ebmlId.id !== ID_EBML) return data;
  const ebmlSize = readSize(data, ebmlId.length);
  if (!ebmlSize || ebmlSize.unknown) return data;

  const segmentAt = ebmlId.length + ebmlSize.length + ebmlSize.value;
  const segmentId = readId(data, segmentAt);
  if (!segmentId || segmentId.id !== ID_SEGMENT) return data;
  const segmentSize = readSize(data, segmentAt + segmentId.length);
  // A Segment with a known size would break when Info grows; MediaRecorder uses an unknown size.
  if (!segmentSize || !segmentSize.unknown) return data;

  let cursor = segmentAt + segmentId.length + segmentSize.length;
  while (cursor < data.length) {
    const id = readId(data, cursor);
    if (!id) return data;
    const size = readSize(data, cursor + id.length);
    if (!size || size.unknown) return data;

    const bodyStart = cursor + id.length + size.length;
    const bodyEnd = bodyStart + size.value;
    if (bodyEnd > data.length) return data;

    if (id.id === ID_INFO) {
      return replaceInfo(data, cursor, id.length, size.length, bodyStart, bodyEnd, duration);
    }
    cursor = bodyEnd;
  }

  return data;
}

function replaceInfo(
  data: Uint8Array,
  idStart: number,
  idLength: number,
  sizeLength: number,
  bodyStart: number,
  bodyEnd: number,
  durationMs: number,
): Uint8Array {
  const timecodeScale = readTimecodeScale(data, bodyStart, bodyEnd);
  const units = (durationMs * 1_000_000) / timecodeScale;

  // Keep every Info child except an old Duration.
  const kept: Uint8Array[] = [];
  let keptLength = 0;
  let cursor = bodyStart;
  while (cursor < bodyEnd) {
    const id = readId(data, cursor);
    if (!id) break;
    const size = readSize(data, cursor + id.length);
    if (!size || size.unknown) break;
    const childEnd = cursor + id.length + size.length + size.value;
    if (childEnd > bodyEnd) break;

    if (id.id !== ID_DURATION) {
      const slice = data.subarray(cursor, childEnd);
      kept.push(slice);
      keptLength += slice.length;
    }
    cursor = childEnd;
  }

  const durationElement = buildDuration(units);
  const newBodyLength = keptLength + durationElement.length;
  const newSizeLength = Math.max(sizeLength, sizeLengthFor(newBodyLength));

  return concat([
    data.subarray(0, idStart + idLength),
    encodeSize(newBodyLength, newSizeLength),
    ...kept,
    durationElement,
    data.subarray(bodyEnd),
  ]);
}
