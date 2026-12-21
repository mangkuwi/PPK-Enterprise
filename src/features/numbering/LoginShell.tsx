import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { BrandLogos } from '@/components/layout/Brand';
import { cn } from '@/lib/utils';

/** Bingkai layar Masuk yang minimalis: latar lembut, satu kartu, logo BAKTI KOMDIGI di atas. */
export function LoginShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-gradient-to-br from-slate-50 via-slate-100 to-navy-50 p-4">
      <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-navy-200/40 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 -right-20 h-80 w-80 rounded-full bg-red-200/30 blur-3xl" />
      <main className="relative w-full max-w-md animate-rise rounded-3xl border border-white/70 bg-white/90 px-6 py-8 shadow-xl shadow-slate-300/50 backdrop-blur sm:px-10">
        <BrandLogos className="mx-auto max-w-[240px] px-0 py-0 shadow-none" />
        <h1 className="mt-6 text-center text-2xl font-bold tracking-tight text-navy-900">Selamat Datang</h1>
        <p className="mt-1 text-center text-sm text-slate-500">Masuk ke akun PPK Management Anda.</p>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}

const box = 'h-11 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-100';

/** Isian dengan ikon di kiri; kata sandi mendapat tombol tampil/sembunyi. Placeholder juga jadi aria-label. */
export const IconInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { icon: LucideIcon }>(
  ({ icon: Icon, type, className, ...p }, ref) => {
    const [show, setShow] = useState(false);
    const pw = type === 'password';
    return (
      <div className="relative">
        <Icon size={18} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input ref={ref} type={pw && show ? 'text' : type} aria-label={p.placeholder} className={cn(box, pw && 'pr-11', className)} {...p} />
        {pw && (
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:text-navy-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-300">
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
    );
  });
IconInput.displayName = 'IconInput';

export const loginButton = 'h-11 w-full justify-between rounded-xl px-5 text-sm font-semibold';
export const loginSelect = cn(box, 'appearance-auto pr-8');
