import type { ImportedTemplate } from '@shared/types';
import { convertDocx } from './docx-import';
import { Zip } from './ooxml/zip';

export function importDocxBuffer(buf: Buffer, fileName: string): ImportedTemplate {
  // Zip internal membatasi hasil dekompresi sebenarnya (bukan ukuran yang ditulis di header), jadi aman dari zip bomb.
  let zip: Zip;
  try { zip = Zip.read(buf); } catch (e) {
    if (e instanceof Error && /terlalu besar/.test(e.message)) throw new Error('Isi berkas Word terlalu besar untuk diimpor.');
    throw new Error('Berkas tidak dapat dibaca sebagai dokumen Word (.docx). Berkas mungkin rusak atau dilindungi sandi.');
  }
  if (!zip.has('word/document.xml')) {
    throw new Error('Bukan berkas .docx yang valid. Format .doc lama tidak didukung — buka di Word lalu "Simpan sebagai" .docx.');
  }
  const text = (p: string) => zip.text(p);
  const r = convertDocx({
    document: text('word/document.xml') as string,
    styles: text('word/styles.xml'), numbering: text('word/numbering.xml'), rels: text('word/_rels/document.xml.rels'),
    theme: text('word/theme/theme1.xml'), part: text, media: (p) => zip.data(p)
  });
  const name = fileName.replace(/\.(docx|dotx)$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Template dari Word';
  return { name, description: `Diimpor dari berkas Word: ${fileName}`, ...r };
}
