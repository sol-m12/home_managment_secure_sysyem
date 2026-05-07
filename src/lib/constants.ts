export const USER_ROLES = {
  ADMIN: "ADMIN",
  FAMILY: "FAMILY",
  GUEST: "GUEST",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const DEVICE_TYPES = ["LIGHT", "DOOR", "WINDOW", "SENSOR", "ACTUATOR", "CUSTOM"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const CONTROL_KEYS = [
  "LIGHT_1",
  "LIGHT_2",
  "LIGHT_3",
  "DOOR",
  "WINDOW",
  "FAN",
] as const;

export type ControlKey = (typeof CONTROL_KEYS)[number];
