// Ported from myqcloud/client.py (bvdcode/myqcloud, MIT) — doors, gates and
// standalone lights only. Camera/Tend, push, history and opener-settings
// endpoints from the original are not part of this port yet.
import { CookieSession, RequestCooldown } from './http.js';
import {
  ACCOUNTS_BASE_URL, APP_VERSION, BRAND_ID, DEVICES_BASE_URL, GARAGE_DEVICES_BASE_URL,
  LIGHT_DEVICES_BASE_URL, USER_AGENT,
} from './constants.js';
import { MyQApiError, MyQAuthenticationError, MyQForbiddenError, MyQUnsupportedDeviceError } from './errors.js';
import { parseGarageDoor, parseLight, type GarageDoor, type MyQAccount, type MyQDevices, type MyQLight } from './models.js';
import type { MyQAuth } from './oauth.js';

const ACCOUNT_DISCOVERY_MS = 15 * 60 * 1000;

export class MyQClient {
  private accounts: MyQAccount[] | null = null;
  private accountsUpdatedAt = 0;
  private cooldown = new RequestCooldown();

  constructor(private session: CookieSession, private auth: MyQAuth) {}

  async getAccounts(): Promise<MyQAccount[]> {
    if (this.accounts !== null && Date.now() - this.accountsUpdatedAt < ACCOUNT_DISCOVERY_MS) {
      return this.accounts;
    }
    const payload = await this.requestJson('GET', `${ACCOUNTS_BASE_URL}/api/v6.0/accounts`);
    const raw = payload['accounts'];
    if (!Array.isArray(raw)) {
      throw new MyQApiError('MyQ account discovery returned no account list');
    }
    const accounts: MyQAccount[] = raw.map((entry) => {
      const account = entry as Record<string, unknown>;
      const id = account['id'];
      if (typeof id !== 'string') {
        throw new MyQApiError('MyQ returned an account without an ID');
      }
      const name = account['name'];
      return { accountId: id, name: typeof name === 'string' ? name : id };
    });
    this.accounts = accounts;
    this.accountsUpdatedAt = Date.now();
    return accounts;
  }

  async getDevices(): Promise<MyQDevices> {
    const accounts = await this.getAccounts();
    const groups = await Promise.all(accounts.map((a) => this.getAccountDevices(a)));
    return {
      doors: groups.flatMap((g) => g.doors),
      lights: groups.flatMap((g) => g.lights),
    };
  }

  private async getAccountDevices(account: MyQAccount): Promise<MyQDevices> {
    const payload = await this.requestJson(
      'GET', `${DEVICES_BASE_URL}/api/v6.2/Accounts/${account.accountId}/Devices`);
    const items = payload['items'];
    if (!Array.isArray(items)) {
      throw new MyQApiError('MyQ device discovery returned no item list');
    }
    const doors: GarageDoor[] = [];
    const lights: MyQLight[] = [];
    for (const entry of items) {
      const item = entry as Record<string, unknown>;
      const family = item['device_family'];
      if (family === 'garagedoor') {
        doors.push(parseGarageDoor(account.accountId, item));
      } else if (family === 'lamp') {
        lights.push(parseLight(account.accountId, item));
      }
      // Cameras and other families are ignored in this port.
    }
    return { doors, lights };
  }

  async openDoor(door: GarageDoor): Promise<void> {
    await this.request('PUT', openerUrl(door, 'open'));
  }

  async closeDoor(door: GarageDoor): Promise<void> {
    await this.request('PUT', openerUrl(door, 'close'));
  }

  async turnOnLight(light: MyQLight): Promise<void> {
    await this.lightCommand(light, 'on');
  }

  async turnOffLight(light: MyQLight): Promise<void> {
    await this.lightCommand(light, 'off');
  }

  private async lightCommand(light: MyQLight, command: 'on' | 'off'): Promise<void> {
    const url = `${LIGHT_DEVICES_BASE_URL}/api/v6.0/accounts/${encodeURIComponent(light.accountId)}/` +
      `lamps/${encodeURIComponent(light.serialNumber)}/${command}`;
    await this.request('PUT', url);
  }

  private async requestJson(method: string, url: string): Promise<Record<string, unknown>> {
    const body = await this.request(method, url);
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(body));
    } catch {
      throw new MyQApiError('MyQ returned an invalid JSON response');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new MyQApiError('MyQ returned an unexpected JSON response');
    }
    return parsed as Record<string, unknown>;
  }

  private async request(method: string, url: string): Promise<Uint8Array> {
    this.cooldown.check(url);
    const accessToken = await this.auth.accessToken();
    this.cooldown.check(url);
    const response = await this.session.fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        'App-Version': APP_VERSION,
        Authorization: `Bearer ${accessToken}`,
        BrandId: BRAND_ID,
        'User-Agent': USER_AGENT,
      },
      redirect: 'follow',
    });
    const body = new Uint8Array(await response.arrayBuffer());
    this.cooldown.checkResponse(url, response.status, response.headers);
    if (response.status >= 400) {
      raiseApiError(response.status, body);
    }
    return body;
  }
}

function raiseApiError(status: number, body: Uint8Array): never {
  if (status === 400) {
    try {
      const problem = JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
      if (problem['code'] === '400.003') {
        throw new MyQUnsupportedDeviceError('Device does not support this operation');
      }
    } catch (e) {
      if (e instanceof MyQUnsupportedDeviceError) {
        throw e;
      }
    }
  }
  if (status === 401) {
    throw new MyQAuthenticationError('MyQ returned HTTP 401');
  }
  if (status === 403) {
    throw new MyQForbiddenError('MyQ returned HTTP 403');
  }
  throw new MyQApiError(`MyQ returned HTTP ${status}`);
}

function openerUrl(door: GarageDoor, path: string): string {
  return `${GARAGE_DEVICES_BASE_URL}/api/v6.0/accounts/${encodeURIComponent(door.accountId)}/` +
    `door_openers/${encodeURIComponent(door.serialNumber)}/${path}`;
}
