import { z } from "zod";
import { USER_ROLES } from "@/lib/constants";

export const signupSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum([USER_ROLES.ADMIN, USER_ROLES.FAMILY, USER_ROLES.GUEST]),
  guestExpiryDate: z.string().optional().nullable(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});
