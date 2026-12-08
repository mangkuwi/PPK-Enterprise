import { AsyncLocalStorage } from 'node:async_hooks';
import type { Actor } from '@shared/numbering';

/** Sesi satu browser (HP/laptop lain) di mode web. Di aplikasi desktop tidak ada konteks ini. */
/** pw = sidik kata sandi saat masuk; bila kata sandi diganti/di-reset, sesi browser lain otomatis keluar. */
export interface WebCtx { actor: Actor | null; server: Actor | null; pw?: string }
export const webStore = new AsyncLocalStorage<WebCtx>();
export const webCtx = () => webStore.getStore();
