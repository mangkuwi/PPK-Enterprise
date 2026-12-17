/**
 * Asisten AI di Custom PDF: AI hanya MENGUSULKAN teks baru per paragraf; staf yang menerapkan.
 * Yang dikirim hanya teks paragraf halaman yang dipilih + perintah staf, bukan berkas PDF.
 */
export const PDF_AI_SYSTEM = [
  'Anda membantu staf mengedit surat dinas pemerintahan Indonesia yang sudah berbentuk PDF.',
  'Anda menerima daftar paragraf bernomor dan satu perintah. Ubah HANYA paragraf yang perlu diubah untuk menjalankan perintah itu.',
  'Gunakan bahasa Indonesia baku (PUEBI) dan gaya naskah dinas. Jangan mengubah nomor surat, nama atau jabatan pejabat, dan jangan mengarang tanggal, angka, nilai uang, atau dasar hukum yang tidak ada di perintah atau di teks.',
  'Pertahankan susunan tiap paragraf (tanda titik dua, singkatan) kecuali perintah memintanya.',
  'Jawab HANYA dengan JSON array, tanpa penjelasan lain: [{"id": <nomor paragraf>, "baru": "<teks paragraf lengkap setelah diubah>", "alasan": "<alasan singkat>"}]. Bila tidak ada yang perlu diubah, jawab [].'
].join(' ');

export interface AiParagraph { id: number; text: string }
export interface AiProposal { id: number; baru: string; alasan: string }

export const buildPdfAiPrompt = (instruction: string, paragraphs: AiParagraph[]) =>
  `Perintah: ${instruction.trim()}\n\nParagraf:\n${paragraphs.map((p) => `[${p.id}] ${p.text}`).join('\n')}`;

/** Baca jawaban AI (boleh berpagar ```json): hanya id yang ada, teks yang benar-benar berubah, satu usulan per paragraf. */
export function parsePdfAi(out: string, paragraphs: AiParagraph[]): AiProposal[] {
  const s = out.indexOf('['); const e = out.lastIndexOf(']');
  if (s < 0 || e < s) throw new Error('Jawaban AI tidak berisi daftar usulan. Coba ulangi perintahnya.');
  let raw: unknown;
  try { raw = JSON.parse(out.slice(s, e + 1)); } catch { throw new Error('Jawaban AI tidak dapat dibaca. Coba ulangi perintahnya.'); }
  if (!Array.isArray(raw)) return [];
  const byId = new Map(paragraphs.map((p) => [p.id, p.text])); const seen = new Set<number>();
  return raw.flatMap((r) => {
    const id = Number((r as AiProposal)?.id); const baru = String((r as AiProposal)?.baru ?? '').replace(/\s+/g, ' ').trim();
    if (!byId.has(id) || seen.has(id) || !baru || baru === byId.get(id)) return [];
    seen.add(id);
    return [{ id, baru: baru.slice(0, 4000), alasan: String((r as AiProposal)?.alasan ?? '').slice(0, 300) }];
  });
}

/** Angka di teks baru yang tidak ada di teks lama maupun di perintah: tanda untuk diperiksa staf. */
export function newNumbers(lama: string, instruction: string, baru: string): string[] {
  const nums = (s: string) => new Set(s.match(/\d+/g) ?? []);
  const known = new Set([...nums(lama), ...nums(instruction)]);
  return [...nums(baru)].filter((n) => !known.has(n));
}
