import { registerDataHandlers } from './data';
import { registerFileHandlers } from './files';
import { registerImporterHandlers } from './importer';
import { registerInvitationHandlers } from './invitation';
import { registerBeritaAcaraHandlers } from './beritaAcara';
import { registerNumberingHandlers } from './numbering';
import { registerPpkHandlers } from './ppk';
import { registerSettingsHandlers } from './settings';
import { registerWhatsAppHandlers } from './whatsapp';
import { registerZoomHandlers } from './zoom';
import { registerSidHandlers } from './sid';
import { registerWebHandlers } from './web';

export function registerIpc() {
  registerDataHandlers();
  registerFileHandlers();
  registerSettingsHandlers();
  registerImporterHandlers();
  registerInvitationHandlers();
  registerBeritaAcaraHandlers();
  registerNumberingHandlers();
  registerPpkHandlers();
  registerWhatsAppHandlers();
  registerZoomHandlers();
  registerSidHandlers();
  registerWebHandlers(); // terakhir: memakai semua handler yang sudah terdaftar
}
