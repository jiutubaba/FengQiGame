import { z } from "zod";

export const playerUidSchema = z.string().trim().min(1).max(128);
