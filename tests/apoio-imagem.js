const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Imagens de teste para o Marketplace (logo e foto de espaço): JPEG gerado
// pelo FFmpeg com um EXIF "de celular" injetado à mão — orientação, marca e
// modelo do aparelho e GPS —, e PNG com transparência. Nada vem de foto real.

// Sem FFmpeg na máquina, os testes que recodificam imagem são pulados (o
// mesmo arranjo de tests/ffmpeg-normalizar.test.js). O CI instala o FFmpeg.
let temFfmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
} catch {
  temFfmpeg = false;
}

const MARCA = 'MarcaTesteCam';
const MODELO = 'ModeloTeste X9';

function gerar(args, ext) {
  const destino = path.join(os.tmpdir(), `teste-img-${randomUUID()}.${ext}`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, '-frames:v', '1', destino]);
  const b = fs.readFileSync(destino);
  fs.rmSync(destino, { force: true });
  return b;
}

// TIFF (little-endian) com IFD0 = Make, Model, Orientation, ponteiro do GPS;
// IFD do GPS = latitude e longitude (Sul/Oeste, Matão).
function tiffExif(orientacao) {
  const partes = [];
  const marca = Buffer.from(`${MARCA}\0`, 'latin1');
  const modelo = Buffer.from(`${MODELO}\0`, 'latin1');
  const n0 = 4;
  const ifd0 = 8;
  const fimIfd0 = ifd0 + 2 + n0 * 12 + 4;
  const offMarca = fimIfd0;
  const offModelo = offMarca + marca.length;
  const gps = offModelo + modelo.length + ((offModelo + modelo.length) % 2);
  const nGps = 4;
  const fimGps = gps + 2 + nGps * 12 + 4;
  const offLat = fimGps;
  const offLon = offLat + 24;
  const total = offLon + 24;
  const b = Buffer.alloc(total);
  b.write('II', 0, 'latin1');
  b.writeUInt16LE(42, 2);
  b.writeUInt32LE(ifd0, 4);
  const entrada = (base, i, tag, tipo, qtd, valor) => {
    const o = base + 2 + i * 12;
    b.writeUInt16LE(tag, o);
    b.writeUInt16LE(tipo, o + 2);
    b.writeUInt32LE(qtd, o + 4);
    if (tipo === 3 && qtd === 1) b.writeUInt16LE(valor, o + 8);
    else if (tipo === 2 && qtd <= 4) Buffer.from(valor, 'latin1').copy(b, o + 8);
    else b.writeUInt32LE(valor, o + 8);
  };
  b.writeUInt16LE(n0, ifd0);
  entrada(ifd0, 0, 0x010f, 2, marca.length, offMarca);
  entrada(ifd0, 1, 0x0110, 2, modelo.length, offModelo);
  entrada(ifd0, 2, 0x0112, 3, 1, orientacao);
  entrada(ifd0, 3, 0x8825, 4, 1, gps);
  marca.copy(b, offMarca);
  modelo.copy(b, offModelo);
  b.writeUInt16LE(nGps, gps);
  entrada(gps, 0, 0x0001, 2, 2, 'S\0');
  entrada(gps, 1, 0x0002, 5, 3, offLat);
  entrada(gps, 2, 0x0003, 2, 2, 'W\0');
  entrada(gps, 3, 0x0004, 5, 3, offLon);
  const racional = (o, graus, min, seg) => {
    for (const [i, v] of [graus, min, seg].entries()) {
      b.writeUInt32LE(v, o + i * 8);
      b.writeUInt32LE(1, o + i * 8 + 4);
    }
  };
  racional(offLat, 21, 36, 12);
  racional(offLon, 48, 21, 58);
  partes.push(b);
  return Buffer.concat(partes);
}

// JPEG largura x altura (nos BYTES) com EXIF: orientação 6 = "gire 90° no
// sentido horário para ver em pé" (o normal de foto de celular em pé).
function jpegComExif({ largura = 2400, altura = 1200, orientacao = 6 } = {}) {
  const jpeg = gerar(['-f', 'lavfi', '-i', `testsrc2=size=${largura}x${altura}`], 'jpg');
  const tiff = tiffExif(orientacao);
  const corpo = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(corpo.length + 2, 2);
  // Logo depois do SOI (FFD8): o FFmpeg grava um APP0/JFIF ali; o EXIF entra antes.
  return Buffer.concat([jpeg.subarray(0, 2), app1, corpo, jpeg.subarray(2)]);
}

function pngComTransparencia({ largura = 1000, altura = 800 } = {}) {
  return gerar(['-f', 'lavfi', '-i', `color=c=red@0.5:size=${largura}x${altura},format=rgba`], 'png');
}

// Largura e altura de uma imagem pelo ffprobe.
function dimensoes(buffer) {
  const arq = path.join(os.tmpdir(), `teste-img-${randomUUID()}`);
  fs.writeFileSync(arq, buffer);
  try {
    const saida = execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'json',
      arq,
    ]).toString();
    const { width, height } = JSON.parse(saida).streams[0];
    return { largura: width, altura: height };
  } finally {
    fs.rmSync(arq, { force: true });
  }
}

// Algum metadado identificável sobrou nos bytes?
const temMetadado = (buffer) => {
  const t = buffer.toString('latin1');
  return /Exif\0\0|MarcaTesteCam|ModeloTeste|Lavc|Lavf|XMP|tEXt|iTXt|zTXt|eXIf/.test(t);
};

module.exports = { temFfmpeg, jpegComExif, pngComTransparencia, dimensoes, temMetadado, MARCA, MODELO };
