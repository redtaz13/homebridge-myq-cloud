// Ported from myqcloud/models.py + discovery.py (bvdcode/myqcloud, MIT).
export interface MyQAccount {
  accountId: string;
  name: string;
}

export interface GarageDoor {
  accountId: string;
  serialNumber: string;
  name: string;
  deviceModel: string | null;
  doorState: string | null;
  online: boolean | null;
  isGate: boolean;
  inVacationMode: boolean | null;
  attachedWorklightOn: boolean | null;
  activeFaultCodes: string[];
}

export interface MyQLight {
  accountId: string;
  serialNumber: string;
  name: string;
  deviceModel: string | null;
  lampState: string | null;
  online: boolean | null;
}

export interface MyQDevices {
  doors: GarageDoor[];
  lights: MyQLight[];
}

type Raw = Record<string, unknown>;

function asString(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}
function asBool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}
function stateOf(item: Raw): Raw {
  const s = item['state'];
  return (typeof s === 'object' && s !== null ? s : {}) as Raw;
}

export function parseGarageDoor(accountId: string, item: Raw): GarageDoor {
  const serial = item['serial_number'];
  if (typeof serial !== 'string') {
    throw new Error('MyQ returned a garage door without a serial number');
  }
  const state = stateOf(item);
  const faults = state['active_fault_codes'];
  const deviceType = asString(item['device_type']);
  return {
    accountId,
    serialNumber: serial,
    name: asString(item['name']) ?? serial,
    deviceModel: asString(item['device_model']),
    doorState: asString(state['door_state']),
    online: asBool(state['online']),
    isGate: deviceType !== null && deviceType.toLowerCase() === 'gate',
    inVacationMode: asBool(state['in_vacation_mode']),
    attachedWorklightOn: asBool(state['attached_worklight_on']),
    activeFaultCodes: Array.isArray(faults) ? faults.filter((c): c is string => typeof c === 'string') : [],
  };
}

export function parseLight(accountId: string, item: Raw): MyQLight {
  const serial = item['serial_number'];
  if (typeof serial !== 'string' || !serial) {
    throw new Error('MyQ returned a light without a serial number');
  }
  const state = stateOf(item);
  const lamp = asString(state['lamp_state']);
  const name = asString(item['name']);
  return {
    accountId,
    serialNumber: serial,
    name: name ? name : serial,
    deviceModel: asString(item['device_model']),
    lampState: lamp !== null ? lamp.toLowerCase() : null,
    online: asBool(state['online']),
  };
}
