import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3001';

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

// Response interceptor: surface error messages from the API body
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const message: string =
      err.response?.data?.message ?? err.message ?? 'Unknown error';
    return Promise.reject(new Error(message));
  }
);

export default api;

// Prevent the older local server from silently ignoring line counts and status changes.
export async function checkLineSupport() {
  const { data } = await api.get('/health');
  if (!data.numberedLines) throw new Error('Restart the backend to enable numbered lines before saving.');
}
