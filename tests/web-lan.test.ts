import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, safeStorage: {}, dialog: {}, shell: {}, BrowserWindow: class {} }));
import { lanUrls } from '../electron/ipc/web';

const v4 = (address: string) => ({ address, family: 'IPv4', internal: false, netmask: '255.255.255.0', mac: '', cidr: null }) as never;

describe('lanUrls', () => {
  it('membuang adaptor virtual & 169.254, Wi-Fi didahulukan', () => {
    expect(lanUrls(8080, {
      'vEthernet (WSL)': [v4('172.20.16.1')],
      'Ethernet 2': [v4('169.254.10.2')],
      Ethernet: [v4('10.0.0.5')],
      'Wi-Fi': [v4('192.168.1.25')],
      'VirtualBox Host-Only Network': [v4('192.168.56.1')]
    })).toEqual(['http://192.168.1.25:8080', 'http://10.0.0.5:8080']);
  });
});
