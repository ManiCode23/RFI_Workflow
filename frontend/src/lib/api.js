import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api';

export const TOKEN_STORAGE_KEY = 'rfi_jwt_token';

export const api = axios.create({
  baseURL,
  headers: {
    'Content-Type': 'application/json',
  },
});

let tokenProvider = () => localStorage.getItem(TOKEN_STORAGE_KEY);

export function registerTokenProvider(getToken) {
  tokenProvider = getToken;
}

api.interceptors.request.use((config) => {
  const token = tokenProvider ? tokenProvider() : localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function extractApiError(err) {
  if (!err?.response) {
    return `Cannot reach the backend API at ${baseURL}. Please make sure the backend server is running on port 4000.`;
  }
  return (
    err?.response?.data?.error?.message ||
    err?.response?.data?.message ||
    err?.message ||
    'Request failed'
  );
}
