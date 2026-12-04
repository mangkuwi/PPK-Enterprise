import { useEffect, useRef, type ReactNode } from 'react';
import Lenis from 'lenis';
import { m } from 'motion/react';
import { cn } from '@/lib/utils';

/** Wadah gulir halaman: muncul memudar saat pindah menu, dan gulir roda mouse dihaluskan (Lenis). */
export const Page = ({ children, className }: { children: ReactNode; className?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // naiveDimensions: tinggi isi dibaca langsung karena wadah = isi (data dimuat setelah halaman tampil).
    // Sentuh (HP) tetap gulir bawaan browser; tidak dipasang bila pengguna memilih kurangi gerakan.
    if (!ref.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lenis = new Lenis({ wrapper: ref.current, content: ref.current, naiveDimensions: true, autoRaf: true, lerp: 0.12, allowNestedScroll: true });
    return () => lenis.destroy();
  }, []);
  // Hanya opacity (tanpa transform) agar elemen `fixed` di dalam halaman tetap menempel ke layar.
  return <m.div ref={ref} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} className={cn('h-full overflow-auto p-3 sm:p-6', className)}>{children}</m.div>;
};
