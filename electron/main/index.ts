import { app, BrowserWindow, Menu, dialog, safeStorage, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { dataDir, defaultBackupDir, getDb, initDatabase } from './database';
import { restoreFullFile } from './backup';
import { backupPassword } from './backupKey';
import { AUTO_DIR, runAutoBackup } from './autoBackup';
import { refreshJisdor } from './jisdor';
import { autoServerBackup } from './ppk/server';
import { getSettings } from './repo';
import { log } from './logger';
import { createMainWindow, getMainWindow } from './window';
import { registerIpc } from '../ipc';
import { startServerMode } from '../ipc/web';
import { currentActor, needsSetup } from './numbering/session';
import { setPin } from './numbering/users';
import { applySecretKey } from './secretKey';

/** `--server`: tanpa jendela, hanya melayani browser (uji coba di laptop, nanti VPS). `--port=8080`, `--host=0.0.0.0`. */
const SERVER = process.argv.includes('--server');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

// Mode portable: simpan data di samping berkas .exe agar bisa dipindahkan.
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  app.setPath('userData', path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'NaskahDinasAI-Data'));
}

process.on('uncaughtException', (e) => log('error', 'uncaughtException', e));
process.on('unhandledRejection', (e) => log('error', 'unhandledRejection', e));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Aplikasi desktop dibuka saat server berjalan: data yang sama sedang dipakai server, jadi buka lewat browser.
    if (SERVER) { void shell.openExternal(`http://localhost:${arg('port') ?? 8080}`); return; }
    const w = getMainWindow();
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('id.naskahdinas.ai');
    if (SERVER) await restoreDropped();
    try {
      initDatabase();
    } catch (e) {
      log('error', 'Gagal membuka database', e);
      dialog.showErrorBox('PPK Management', `Database tidak dapat dibuka:\n${e instanceof Error ? e.message : e}\n\nLokasi data: ${app.getPath('userData')}`);
      app.quit();
      return;
    }
    registerIpc();
    // macOS butuh menu aplikasi agar Cmd+C/V/X/Z/A/Q/W berfungsi; di Windows menu disembunyikan.
    if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { label: 'Tampilan', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] }, { role: 'windowMenu' }]));
    else if (app.isPackaged) Menu.setApplicationMenu(null);
    if (SERVER) void serve(); else createMainWindow();
    // Cek backup otomatis 1 menit setelah mulai lalu tiap jam; backup dibuat bila yang terakhir sudah lewat 24 jam.
    const tick = () => autoBackup().catch((e) => log('error', 'Backup otomatis', e));
    setTimeout(tick, 60_000); setInterval(tick, 3600_000);
    // Kurs JISDOR (BI terbit tiap hari kerja ±10.00 WIB): ambil 2 menit setelah mulai lalu tiap 3 jam.
    const kurs = () => void refreshJisdor(getDb());
    setTimeout(kurs, 120_000); setInterval(kurs, 3 * 3600_000);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
  });

  // Mode server tetap hidup walau jendela tersembunyi (cetak PDF) ditutup; berhenti dengan Ctrl+C.
  app.on('window-all-closed', () => { if (!SERVER && process.platform !== 'darwin') app.quit(); });
}

/**
 * Mode server: backup penuh bernama pulihkan.zip di folder data dipulihkan saat start (pindah data laptop → VPS,
 * bisa diulang kapan saja). Berkas lalu diganti nama agar tidak dipulihkan lagi pada start berikutnya.
 */
async function restoreDropped() {
  const zip = path.join(app.getPath('userData'), 'pulihkan.zip');
  if (!fs.existsSync(zip)) return;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  try {
    const safety = await restoreFullFile(zip, path.join(dataDir(), 'naskahdinas.db'), defaultBackupDir(), path.join(dataDir(), 'tmp'), backupPassword(null));
    fs.renameSync(zip, path.join(app.getPath('userData'), `pulihkan-selesai-${stamp}.zip`));
    console.log(`\nData dari pulihkan.zip berhasil dipulihkan.${safety ? ` Data sebelumnya disimpan di ${safety}` : ''}\n`);
    log('info', `Restore pulihkan.zip berhasil; pengaman: ${safety ?? '-'}`);
  } catch (e) {
    fs.renameSync(zip, path.join(app.getPath('userData'), `pulihkan-gagal-${stamp}.zip`));
    console.error(`\nPULIHKAN GAGAL, data lama tetap dipakai: ${e instanceof Error ? e.message : e}\n`);
    log('error', 'Restore pulihkan.zip', e);
  }
}

async function serve() {
  const port = Number(arg('port') ?? process.env.PPK_PORT ?? 8080);
  const host = arg('host') ?? process.env.PPK_HOST ?? '0.0.0.0';
  try {
    // Linux tanpa keyring (VPS/Docker, --password-store=basic): token/kunci API tetap bisa disimpan.
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
      safeStorage.setUsePlainTextEncryption(true);
      const key = process.env.PPK_SECRET_KEY ?? '';
      if (key.length >= 16) {
        try {
          const r = applySecretKey(safeStorage, getDb(), key);
          log('info', `PPK_SECRET_KEY aktif; ${r.converted} rahasia lama dienkripsi ulang${r.failed.length ? `, gagal dibuka (isi ulang di Pengaturan): ${r.failed.join(', ')}` : ''}`);
        } catch (e) { log('error', 'PPK_SECRET_KEY', e); console.error(`\nPPK_SECRET_KEY gagal dipakai: ${e instanceof Error ? e.message : e}\n`); }
      } else console.warn(`\nPERINGATAN: PPK_SECRET_KEY ${key ? 'kurang dari 16 karakter' : 'belum diisi'} di .env. Token/kunci API hanya dikaburkan, tidak dienkripsi.\n`);
    }
    // VPS tidak punya aplikasi desktop untuk membuat kata sandi administrator pertama: ambil dari PPK_ADMIN_PASSWORD sekali.
    const pw = process.env.PPK_ADMIN_PASSWORD;
    if (pw && needsSetup(getDb())) {
      const admin = currentActor(getDb());
      setPin(getDb(), admin, admin.id, pw);
      console.log(`Kata sandi administrator "${admin.name}" dibuat dari PPK_ADMIN_PASSWORD. Hapus variabel itu dari .env.`);
    }
    const urls = await startServerMode({ port, host });
    const [local, ...lan] = urls;
    console.log(`\nPPK Management (mode server) berjalan. Data: ${app.getPath('userData')}\n` +
      `Di laptop ini saja: ${local}\n` +
      (lan.length ? `Bagikan ke rekan kerja (Wi-Fi/LAN kantor yang sama):\n${lan.map((u) => `  ${u}`).join('\n')}\n`
        : host === '0.0.0.0' ? 'Laptop ini belum tersambung ke Wi-Fi/LAN, rekan kerja belum bisa membuka.\n' : `Hanya bisa dibuka dari komputer ini atau lewat reverse proxy HTTPS (--host=${host}).\n`) +
      'Jangan bagikan alamat "localhost": di perangkat lain alamat itu menunjuk ke perangkat itu sendiri.\nTekan Ctrl+C untuk berhenti.\n');
  } catch (e) {
    console.error(`\nServer tidak bisa dinyalakan: ${e instanceof Error ? e.message : e}\n`);
    log('error', 'Mode server', e);
    app.exit(1);
  }
}

async function autoBackup() {
  const s = getSettings(getDb());
  if (s.auto_backup !== 'true' && !SERVER) return; // server selalu backup harian
  const dir = s.backup_dir && fs.existsSync(s.backup_dir) ? s.backup_dir : defaultBackupDir();
  const r = await runAutoBackup(getDb(), dir, Number(s.auto_backup_keep) || 14, new Date(), backupPassword(getDb()));
  if (r) log('info', `Backup otomatis: ${r.path}${r.pruned.length ? `, dihapus ${r.pruned.length} lama` : ''}`);
  // Mode server: data PPK ada di server, jadi server juga di-backup (tiap komputer yang membuka aplikasi, sekali sehari).
  const sr = await autoServerBackup(getDb(), path.join(dir, AUTO_DIR), Number(s.auto_backup_keep) || 14);
  if (sr) log('info', `Backup server PPK otomatis: ${sr.path}`);
}
