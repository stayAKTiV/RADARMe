export interface DeviceCapabilities {
  softwareWebGL: boolean;
  deviceMemory?: number;
  hardwareConcurrency?: number;
}

export function isLowEndDevice({
  softwareWebGL,
  deviceMemory,
  hardwareConcurrency,
}: DeviceCapabilities): boolean {
  return (
    softwareWebGL ||
    (deviceMemory !== undefined && deviceMemory <= 4) ||
    (hardwareConcurrency !== undefined && hardwareConcurrency <= 4)
  );
}
