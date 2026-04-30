export const USER_ROLES = {
  ADMIN: "admin",
  FAMILY: "family",
  GUEST: "guest",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const DEVICE_TYPES = ["light", "fan", "door", "window"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];
