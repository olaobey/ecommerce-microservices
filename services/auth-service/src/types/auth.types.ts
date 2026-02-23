export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
  role?: 'USER' | 'ADMIN';
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface VerifyEmailInput {
  email: string;
  code: string;
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ResetPasswordInput {
  email: string;
  code: string;
  newPassword: string;
}

export interface UserQueryParams {
  page?: number;
  limit?: number;
  role?: 'USER' | 'ADMIN';
  isVerified?: boolean;
}
