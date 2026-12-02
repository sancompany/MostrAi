// O tipo REAL de uma imagem enviada, pelos primeiros bytes (assinatura do
// formato) — nunca pelo nome do arquivo nem pelo Content-Type que o
// navegador declarou. O bucket é público: um .html renomeado para .jpg não
// pode ir para lá. Só os três formatos que os navegadores mostram em
// qualquer card: JPEG, PNG e WebP. `null` = não é uma imagem aceita.
function tipoDaImagem(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const EXTENSAO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// A orientação EXIF (tag 0x0112) de um JPEG — 1 a 8; 1 quando não há (ou o
// cabeçalho não se lê). A foto de celular sai "deitada" nos bytes, com a
// orientação só no EXIF: ao tirar o EXIF (que leva junto GPS e o aparelho),
// a rotação precisa ser aplicada nos pixels antes — senão a foto aparece de
// lado na vitrine. Leitura defensiva: todo deslocamento é conferido contra o
// tamanho do buffer (o arquivo vem de fora).
function orientacaoExif(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer[0] !== 0xff || buffer[1] !== 0xd8) return 1;
  let p = 2;
  while (p + 4 <= buffer.length && buffer[p] === 0xff) {
    const marcador = buffer[p + 1];
    if (marcador === 0xda || marcador === 0xd9) break; // começo da imagem / fim
    const tamanho = buffer.readUInt16BE(p + 2);
    if (tamanho < 2) break;
    const inicio = p + 4;
    if (
      marcador === 0xe1 &&
      inicio + 14 <= buffer.length &&
      buffer.toString('latin1', inicio, inicio + 6) === 'Exif\0\0'
    ) {
      const tiff = inicio + 6;
      const ordem = buffer.toString('latin1', tiff, tiff + 2);
      if (ordem !== 'II' && ordem !== 'MM') return 1;
      const le = ordem === 'II';
      const u16 = (o) => (o + 2 <= buffer.length ? (le ? buffer.readUInt16LE(o) : buffer.readUInt16BE(o)) : null);
      const u32 = (o) => (o + 4 <= buffer.length ? (le ? buffer.readUInt32LE(o) : buffer.readUInt32BE(o)) : null);
      const ifd = u32(tiff + 4);
      if (ifd === null) return 1;
      const entradas = u16(tiff + ifd);
      if (entradas === null) return 1;
      for (let i = 0; i < Math.min(entradas, 512); i++) {
        const e = tiff + ifd + 2 + i * 12;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    p = inicio + tamanho - 2;
  }
  return 1;
}

module.exports = { tipoDaImagem, EXTENSAO, orientacaoExif };
