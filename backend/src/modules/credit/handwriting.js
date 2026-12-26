import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { asDigits } from './ocr-parser.js';
import { validCpf } from './import.service.js';

// TrOCR treinado para caligrafia (IAM), quantizado e executado 100% em CPU
const MODEL = 'Xenova/trocr-small-handwritten';
const cacheDir = path.resolve(process.cwd(), 'data', 'ocr', 'hf');
let pipelinePromise;

async function getTranscriber() {
  if (!pipelinePromise) {
    pipelinePromise = import('@huggingface/transformers')
      .then(({ pipeline, env }) => {
        env.cacheDir = cacheDir;
        return pipeline('image-to-text', MODEL, { dtype: 'q8', device: 'cpu' });
      })
      .catch((e) => { pipelinePromise = null; throw e; });
  }
  return pipelinePromise;
}

function lineGroups(words) {
  const list = [...(words ?? [])].sort((a, b) => (a.top - b.top) || (a.left - b.left));
  const heights = list.map((w) => w.height || 30).sort((a, b) => a - b);
  const tol = Math.max(14, (heights[Math.floor(heights.length / 2)] ?? 30) * 0.75);
  const lines = [];
  for (const w of list) {
    const line = lines.find((l) => Math.abs(l.top - w.top) <= tol);
    if (line) line.words.push(w);
    else lines.push({ top: w.top, words: [w] });
  }
  return lines.map((l) => ({ ...l, words: l.words.sort((a, b) => a.left - b.left) }))
    .sort((a, b) => a.top - b.top);
}

const cleanText = (s) => String(s ?? '').replace(/_{2,}/g, '').replace(/\s+/g, ' ').trim();

async function readCrop(transcriber, image, box, tag) {
  const meta = await sharp(image).metadata();
  const left = Math.max(0, Math.round(box.left));
  const top = Math.max(0, Math.round(box.top));
  const width = Math.min(meta.width - left, Math.round(box.width));
  const height = Math.min(meta.height - top, Math.round(box.height));
  if (width < 20 || height < 12) return null;
  const file = path.join(tmpdir(), `hf-${tag}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  try {
    const cropped = await sharp(image).extract({ left, top, width, height }).png().toBuffer();
    const trimmed = await sharp(cropped).trim({ threshold: 35 }).png().toBuffer();
    const tm = await sharp(trimmed).metadata();
    if (tm.width < 15 || tm.height < 10) return null;
    const zoom = Math.min(4, Math.max(1, 600 / tm.width));
    await sharp(trimmed).resize({ width: Math.round(tm.width * zoom), kernel: 'lanczos3' }).png().toFile(file);
    const result = await transcriber(file);
    return cleanText(result?.[0]?.generated_text);
  } catch {
    return null;
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}

function formatCpf(c) {
  return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
}

// usa TrOCR apenas nas linhas manuscriptadas que o Tesseract não conseguiu ler
export async function enhanceHandwriting(image, raw, words, notes) {
  const lines = lineGroups(words);
  const targets = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const upper = line.words.map((w) => w.text.toUpperCase()).join(' ');
    const label = line.words.find((w) => /^(CPF|NOME|OBJETO)[:：]/i.test(w.text.trim())
      || /^(CPF|NOME|OBJETO)[:：]?$/i.test(w.text.trim()));
    if (!label) continue;
    const values = [...line.words.slice(line.words.indexOf(label) + 1)];
    const inline = label.text.match(/^(CPF|NOME|OBJETO)[:：](.+)$/i);
    if (inline) {
      const ratio = (label.text.length - inline[2].length) / label.text.length;
      values.unshift({ text: inline[2], left: label.left + label.width * ratio, right: label.right, top: label.top, bottom: label.bottom });
    }
    if (!values.length) continue;
    const box = {
      left: values[0].left - 3,
      top: Math.min(...values.map((w) => w.top)) - 3,
      width: Math.max(...values.map((w) => w.right)) - values[0].left + 6,
      height: Math.max(...values.map((w) => w.bottom)) - Math.min(...values.map((w) => w.top)) + 6,
    };
    const kind = /CPF/i.test(label.text) ? 'cpf' : /NOME/i.test(label.text) ? 'name' : 'object';
    targets.push({ kind, box, text: upper });
    // "Nome: Ingndy Morais" pode continuar na linha seguinte ("de Faitas")
    if (kind === 'name' && lines[i + 1] && !lines[i + 1].words.some((w) => /[A-Z]+:/.test(w.text))) {
      const next = lines[i + 1];
      const vals = next.words;
      targets.push({
        kind: 'name_extra',
        box: {
          left: vals[0].left - 3,
          top: Math.min(...vals.map((w) => w.top)) - 3,
          width: Math.max(...vals.map((w) => w.right)) - vals[0].left + 6,
          height: Math.max(...vals.map((w) => w.bottom)) - Math.min(...vals.map((w) => w.top)) + 6,
        },
        text: '',
      });
    }
  }
  if (!targets.length) return raw;

  let transcriber;
  try {
    transcriber = await getTranscriber();
  } catch (e) {
    notes.push(`Modelo local de caligrafia indisponível (${e.message}): revise os campos manuscritos`);
    return raw;
  }

  const out = structuredClone(raw);
  const extra = [];
  for (const t of targets.slice(0, 6)) {
    const text = await readCrop(transcriber, image, t.box, t.kind);
    if (!text) continue;
    extra.push(text);
    if (t.kind === 'cpf') {
      const c = asDigits(text);
      if (validCpf(c) && !validCpf(String(out.customer.cpf ?? '').replace(/\D/g, ''))) {
        out.customer.cpf = formatCpf(c);
      }
    } else if (t.kind === 'name' || t.kind === 'name_extra') {
      const clean = cleanText(text).replace(/[^A-Za-zÀ-ÿ\s'-]/g, '').trim();
      if (clean.length < 3) continue;
      if (t.kind === 'name') {
        if (String(out.customer.full_name ?? '').replace(/[^A-Za-zÀ-ÿ]/g, '').length < 4) {
          out.customer.full_name = clean;
        }
      } else if (String(out.customer.full_name ?? '').replace(/[^A-Za-zÀ-ÿ]/g, '').length < 4
        && !String(out.customer.full_name ?? '').toUpperCase().includes(clean.split(/\s+/)[0].toUpperCase())) {
        out.customer.full_name = [out.customer.full_name, clean].filter(Boolean).join(' ');
      }
    } else if (t.kind === 'object') {
      if (!cleanText(out.sheet.description)) out.sheet.description = text;
    }
  }
  if (extra.length) {
    out.ocr_text = `${out.ocr_text ?? ''}\n[caligrafia] ${extra.join(' | ')}`.trim();
    notes.push('Campos manuscritos lidos por modelo local de caligrafia: confira antes de salvar');
  }
  return out;
}
