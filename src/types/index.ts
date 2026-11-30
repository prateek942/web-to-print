export * from "./database";

import type { ProfileRow, UserRole } from "./database";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  profile: ProfileRow;
}
