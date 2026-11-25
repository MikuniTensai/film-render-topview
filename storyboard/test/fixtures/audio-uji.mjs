// Audio uji buatan sendiri (nada 440 Hz), bukan hasil Topview dan bukan rekaman orang.

/** WAV PCM 8 bit mono, dibuat di memori. */
export function wavBytes(seconds, rate = 8000) {
  const samples = Math.round(seconds * rate);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16); // panjang blok fmt
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate, 28); // byte per detik
  header.writeUInt16LE(1, 32); // byte per sampel
  header.writeUInt16LE(8, 34); // bit per sampel
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(samples, 40);
  const data = Buffer.from(Array.from({ length: samples }, (_, index) => 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * index) / rate))));
  return Buffer.concat([header, data]);
}
