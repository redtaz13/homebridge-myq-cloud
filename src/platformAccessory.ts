import type { CharacteristicValue, PlatformAccessory, Service } from 'homebridge';
import type { MyQPlatform } from './platform.js';
import type { GarageDoor, MyQLight } from './myq/models.js';

export class MyQDoorAccessory {
  private service: Service;
  private currentState: number;
  private targetState: number;

  constructor(
    private platform: MyQPlatform,
    private accessory: PlatformAccessory,
    public door: GarageDoor,
  ) {
    const { Characteristic, Service } = platform.api.hap;
    accessory.getService(Service.AccessoryInformation)!
      .setCharacteristic(Characteristic.Manufacturer, 'Chamberlain Group')
      .setCharacteristic(Characteristic.Model, door.deviceModel ?? (door.isGate ? 'MyQ Gate' : 'MyQ Garage Door'))
      .setCharacteristic(Characteristic.SerialNumber, door.serialNumber);

    this.service = accessory.getService(Service.GarageDoorOpener) ??
      accessory.addService(Service.GarageDoorOpener, door.name);
    this.service.setCharacteristic(Characteristic.Name, door.name);

    this.currentState = this.mapCurrent(door.doorState);
    this.targetState = this.currentState === Characteristic.CurrentDoorState.OPEN ||
      this.currentState === Characteristic.CurrentDoorState.OPENING
      ? Characteristic.TargetDoorState.OPEN : Characteristic.TargetDoorState.CLOSED;

    this.service.getCharacteristic(Characteristic.CurrentDoorState)
      .onGet(() => this.currentState);
    this.service.getCharacteristic(Characteristic.TargetDoorState)
      .onGet(() => this.targetState)
      .onSet((value) => this.setTarget(value));
    this.service.getCharacteristic(Characteristic.ObstructionDetected)
      .onGet(() => this.door.activeFaultCodes.length > 0);
  }

  private mapCurrent(state: string | null): number {
    const { Characteristic } = this.platform.api.hap;
    switch (state) {
      case 'open': return Characteristic.CurrentDoorState.OPEN;
      case 'opening': return Characteristic.CurrentDoorState.OPENING;
      case 'closing': return Characteristic.CurrentDoorState.CLOSING;
      case 'closed': return Characteristic.CurrentDoorState.CLOSED;
      default: return Characteristic.CurrentDoorState.STOPPED;
    }
  }

  private async setTarget(value: CharacteristicValue): Promise<void> {
    const { Characteristic } = this.platform.api.hap;
    const open = value === Characteristic.TargetDoorState.OPEN;
    this.targetState = open ? Characteristic.TargetDoorState.OPEN : Characteristic.TargetDoorState.CLOSED;
    this.platform.log.info(`${open ? 'Opening' : 'Closing'} ${this.door.name}…`);
    if (open) {
      await this.platform.client.openDoor(this.door);
    } else {
      await this.platform.client.closeDoor(this.door);
    }
    this.currentState = open
      ? Characteristic.CurrentDoorState.OPENING : Characteristic.CurrentDoorState.CLOSING;
    this.service.updateCharacteristic(Characteristic.CurrentDoorState, this.currentState);
    this.platform.scheduleCommandPolling();
  }

  update(door: GarageDoor): void {
    this.door = door;
    const { Characteristic } = this.platform.api.hap;
    const mapped = this.mapCurrent(door.doorState);
    if (door.doorState !== null && door.doorState !== 'unknown') {
      this.currentState = mapped;
    }
    if (this.currentState === Characteristic.CurrentDoorState.OPEN) {
      this.targetState = Characteristic.TargetDoorState.OPEN;
    } else if (this.currentState === Characteristic.CurrentDoorState.CLOSED) {
      this.targetState = Characteristic.TargetDoorState.CLOSED;
    }
    this.service.updateCharacteristic(Characteristic.CurrentDoorState, this.currentState);
    this.service.updateCharacteristic(Characteristic.TargetDoorState, this.targetState);
    this.service.updateCharacteristic(Characteristic.ObstructionDetected, door.activeFaultCodes.length > 0);
  }
}

export class MyQLightAccessory {
  private service: Service;

  constructor(
    private platform: MyQPlatform,
    private accessory: PlatformAccessory,
    public light: MyQLight,
  ) {
    const { Characteristic, Service } = platform.api.hap;
    accessory.getService(Service.AccessoryInformation)!
      .setCharacteristic(Characteristic.Manufacturer, 'Chamberlain Group')
      .setCharacteristic(Characteristic.Model, light.deviceModel ?? 'MyQ Light')
      .setCharacteristic(Characteristic.SerialNumber, light.serialNumber);

    this.service = accessory.getService(Service.Lightbulb) ??
      accessory.addService(Service.Lightbulb, light.name);
    this.service.setCharacteristic(Characteristic.Name, light.name);
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.light.lampState === 'on')
      .onSet((value) => this.setOn(value));
  }

  private async setOn(value: CharacteristicValue): Promise<void> {
    if (value) {
      await this.platform.client.turnOnLight(this.light);
    } else {
      await this.platform.client.turnOffLight(this.light);
    }
    this.light = { ...this.light, lampState: value ? 'on' : 'off' };
    this.platform.scheduleCommandPolling();
  }

  update(light: MyQLight): void {
    this.light = light;
    const { Characteristic } = this.platform.api.hap;
    if (light.lampState === 'on' || light.lampState === 'off') {
      this.service.updateCharacteristic(Characteristic.On, light.lampState === 'on');
    }
  }
}
