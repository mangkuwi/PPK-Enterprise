import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';

export const INKS = [['Hitam', '#111111'], ['Biru', '#1d3fbf']] as const;

/** Potong kanvas ke kotak tinta (+ sedikit ruang) agar tanda tangan pas di kolomnya. null bila belum ada coretan. */
function cropped(c: HTMLCanvasElement): string | null {
  const { width: w, height: h } = c; const px = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 32) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0 || x1 - x0 < 20) return null; // titik/goresan kecil bukan tanda tangan
  const pad = 8; const out = document.createElement('canvas');
  const sx = Math.max(0, x0 - pad), sy = Math.max(0, y0 - pad);
  out.width = Math.min(w, x1 + pad) - sx; out.height = Math.min(h, y1 + pad) - sy;
  out.getContext('2d')!.drawImage(c, sx, sy, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** Kotak tanda tangan: digambar dengan mouse atau jari (pointer events), tinta hitam/biru. onChange menerima PNG terpotong atau null. */
export function SignaturePad({ onChange, className }: { onChange: (dataUrl: string | null) => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ink, setInk] = useState<string>(INKS[0][1]);
  const drawing = useRef(false);

  // Ukuran kanvas mengikuti ukuran tampil saat mulai menggambar: panel bisa dibuka dalam keadaan tersembunyi (lembar HP).
  // Mengubah ukuran mengosongkan kanvas, jadi hanya terjadi bila tata letak berubah.
  const fit = (c: HTMLCanvasElement) => {
    const r = c.getBoundingClientRect(); const d = window.devicePixelRatio || 1;
    if (c.width === Math.round(r.width * d) && c.height === Math.round(r.height * d)) return;
    c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
    const x = c.getContext('2d')!; x.scale(d, d); x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = 2.4;
  };
  useEffect(() => { fit(ref.current!); }, []);

  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const clear = () => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); onChange(null); };

  return (
    <div className={className}>
      <div className="relative rounded-xl border-2 border-dashed border-amber-300/80 bg-white">
        <canvas ref={ref} aria-label="Kotak tanda tangan: gambar dengan mouse atau jari" className="block h-40 w-full cursor-crosshair touch-none rounded-xl sm:h-36"
          onPointerDown={(e) => { fit(e.currentTarget); drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const x = e.currentTarget.getContext('2d')!; x.strokeStyle = ink; x.beginPath(); x.moveTo(...at(e)); }}
          onPointerMove={(e) => { if (!drawing.current) return; const x = e.currentTarget.getContext('2d')!; x.lineTo(...at(e)); x.stroke(); }}
          onPointerUp={(e) => { if (!drawing.current) return; drawing.current = false; onChange(cropped(e.currentTarget)); }} />
        <div className="pointer-events-none absolute inset-x-4 bottom-7 border-b border-slate-200" />
        <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center text-[11px] text-amber-700/70">Tanda tangan di sini dengan mouse atau jari</div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        Tinta
        {INKS.map(([label, color]) => (
          <button key={color} type="button" onClick={() => setInk(color)} aria-pressed={ink === color}
            className={cn('inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 font-semibold text-slate-800', ink === color ? 'border-amber-500 ring-2 ring-amber-300/60' : 'border-slate-200')}>
            <span className="h-3.5 w-3.5 rounded-full" style={{ background: color }} />{label}
          </button>))}
        <button type="button" onClick={clear} className="ml-auto inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-800"><RotateCcw size={13} />Ulangi</button>
      </div>
    </div>
  );
}
