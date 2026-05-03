import { z } from "zod";
import { USER_ROLES } from "@/lib/constants";

const normalizedEmail = z
  .string()
  .trim()
  .min(1, "Email is required")
  .transform((value) => value.toLowerCase())
  .pipe(z.string().email("Use a valid email address (example: you@gmail.com)"));

export const signupSchema = z.object({
  fullName: z.string().min(2),
  email: normalizedEmail,
  password: z.string().min(8),
  role: z.enum([USER_ROLES.ADMIN, USER_ROLES.FAMILY, USER_ROLES.GUEST]),
  guestExpiryDate: z.string().optional().nullable(),
});

export const loginSchema = z.object({
  email: normalizedEmail,
  password: z.string().min(8),
});
