import { api } from "../../../api/axios";
import type { User } from "../../../contexts/AuthContext";
import type { PortalRole } from "../schemas/authSchemas";

export interface LoginPayload {
  email: string;
  password: string;
  role: PortalRole;
}

export interface RegisterPayload {
  email: string;
  password: string;
  name: string;
  phone?: string;
  role: PortalRole;
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  data: {
    tokens: {
      accessToken: string;
    };
    user: User;
  };
}

export const authApi = {
  login: async (payload: LoginPayload): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>("/auth/login", payload);
    return response.data;
  },
  
  register: async (payload: RegisterPayload): Promise<AuthResponse> => {
    const response = await api.post<AuthResponse>("/auth/register", payload);
    return response.data;
  },

  getMe: async (): Promise<{ success: boolean; data: User }> => {
    const response = await api.get<{ success: boolean; data: User }>("/auth/me");
    return response.data;
  }
};
