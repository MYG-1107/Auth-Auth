import { Request } from 'express';
import { UserRole } from './schemas/user.schema';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isEmailVerified: boolean;
}

export interface AuthenticatedSession {
  sessionId: string;
  user: PublicUser;
}

export interface AuthenticatedRequest extends Request {
  cookies?: Record<string, string | undefined>;
  authenticated?: AuthenticatedSession;
}
