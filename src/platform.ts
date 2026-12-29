import { join } from 'node:path';
import type {
  API, DynamicPlatformPlugin, Logger, PlatformAccessory, PlatformConfig,
} from 'homebridge';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';
import { CookieSession } from './myq/http.js';
import { MyQAuth } from './myq/oauth.js';
import { MyQClient } from './myq/client.js';
import { MyQLoginSession } from './myq/login.js';
import { loadTokens, saveTokens } from './myq/tokenStore.js';
import { MFA_METHOD_EMAIL } from './myq/constants.js';
import { MyQDoorAccessory, MyQLightAccessory } from './platformAccessory.js';

interface MyQConfig extends PlatformConfig {
  email?: string;
  password?: string;
  mfaMethod?: string;
  tokensFile?: string;
  pollingInterval?: number; // seconds
}

const DEFAULT_POLL_SECONDS = 120;
const COMMAND_POLL_TIMEOUT_MS = 60_000;

export class MyQPlatform implements DynamicPlatformPlugin {
  public client!: MyQClient;
  private doors = new Map<string, MyQDoorAccessory>();
  private lights = new Map<string, MyQLightAccessory>();
  private accessoriesByUuid = new Map<string, PlatformAccessory>();
  private pollTimer: NodeJS.Timeout | null = null;
  private commandPollTimer: NodeJS.Timeout | null = null;
  private commandPollDeadline = 0;
  private polling = false;

  constructor(
    public readonly log: Logger,
    public readonly config: MyQConfig,
    public readonly api: API,
  ) {
    this.api.on('didFinishLaunching', () => {
      this.start().catch((e) => this.log.error(`MyQ startup failed: ${(e as Error).message}`));
    });
    this.api.on('shutdown', () => {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
      }
      if (this.commandPollTimer) {
        clearTimeout(this.commandPollTimer);
      }
    });
  }

  configureAccessory(accessory: PlatformAccessory): void {
    this.accessoriesByUuid.set(accessory.UUID, accessory);
  }

  private tokensPath(): string {
    return this.config.tokensFile ?? join(this.api.user.storagePath(), 'myq-tokens.json');
  }

  private async start(): Promise<void> {
    const session = new CookieSession();
    const tokensPath = this.tokensPath();
    let tokens = loadTokens(tokensPath);

    if (!tokens) {
      if (!this.config.email || !this.config.password) {
        this.log.error(
          `No MyQ tokens found at ${tokensPath}. Run "npx homebridge-myq-auth" once to sign in ` +
          '(handles email/SMS verification and browser sign-in), or set email and password in the config.');
        return;
      }
      this.log.info('Signing in to MyQ with the configured email and password…');
      const login = new MyQLoginSession(session);
      tokens = await login.start(
        this.config.email, this.config.password, this.config.mfaMethod ?? MFA_METHOD_EMAIL);
      if (!tokens) {
        this.log.error(
          'MyQ asked for an email/SMS verification code. Homebridge cannot complete that step ' +
          'interactively — run "npx homebridge-myq-auth" once to sign in and save tokens, then restart.');
        return;
      }
      saveTokens(tokensPath, tokens);
      this.log.info(`Saved MyQ tokens to ${tokensPath}`);
    }

    const auth = new MyQAuth(session, tokens, (updated) => {
      try {
        saveTokens(tokensPath, updated);
      } catch (e) {
        this.log.warn(`Could not persist refreshed MyQ tokens: ${(e as Error).message}`);
      }
    });
    this.client = new MyQClient(session, auth);

    await this.refresh();
    const intervalSeconds = Math.max(30, this.config.pollingInterval ?? DEFAULT_POLL_SECONDS);
    this.pollTimer = setInterval(() => {
      this.refresh().catch((e) => this.log.warn(`MyQ poll failed: ${(e as Error).message}`));
    }, intervalSeconds * 1000);
    this.log.info(`MyQ polling every ${intervalSeconds}s`);
  }

  /** Fast follow-up polling after a command, like the HA integration (1s, then 5s, up to 60s). */
  scheduleCommandPolling(): void {
    this.commandPollDeadline = Date.now() + COMMAND_POLL_TIMEOUT_MS;
    if (this.commandPollTimer) {
      return;
    }
    const step = (delay: number) => {
      this.commandPollTimer = setTimeout(async () => {
        this.commandPollTimer = null;
        await this.refresh().catch((e) => this.log.debug(`Command poll failed: ${(e as Error).message}`));
        if (Date.now() < this.commandPollDeadline) {
          step(5000);
        }
      }, delay);
    };
    step(1000);
  }

  private async refresh(): Promise<void> {
    if (this.polling || !this.client) {
      return;
    }
    this.polling = true;
    try {
      const devices = await this.client.getDevices();
      const seen = new Set<string>();
      for (const door of devices.doors) {
        seen.add(door.serialNumber);
        const existing = this.doors.get(door.serialNumber);
        if (existing) {
          existing.update(door);
        } else {
          const accessory = this.getOrCreateAccessory(door.serialNumber, door.name);
          this.doors.set(door.serialNumber, new MyQDoorAccessory(this, accessory, door));
        }
      }
      for (const light of devices.lights) {
        seen.add(light.serialNumber);
        const existing = this.lights.get(light.serialNumber);
        if (existing) {
          existing.update(light);
        } else {
          const accessory = this.getOrCreateAccessory(light.serialNumber, light.name);
          this.lights.set(light.serialNumber, new MyQLightAccessory(this, accessory, light));
        }
      }
      this.log.debug(`MyQ refresh: ${devices.doors.length} doors/gates, ${devices.lights.length} lights`);
    } finally {
      this.polling = false;
    }
  }

  private getOrCreateAccessory(serial: string, name: string): PlatformAccessory {
    const uuid = this.api.hap.uuid.generate(`myq:${serial}`);
    let accessory = this.accessoriesByUuid.get(uuid);
    if (!accessory) {
      accessory = new this.api.platformAccessory(name, uuid);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      this.accessoriesByUuid.set(uuid, accessory);
    }
    return accessory;
  }
}
