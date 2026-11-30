import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// Same security headers as production (deploy/nginx/hrms360-security.conf), so problems show up in development.
const SECURITY_HEADERS = {
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(self), payment=(), usb=()",
}

// The ERPNext/Frappe site the dev server talks to. The live site is served over HTTPS on its domain (the old
// http://45.195.159.86:8280 address is closed). Point at another site with:  $env:HRMS_BACKEND="https://…"; npm run dev
const BACKEND = process.env.HRMS_BACKEND || 'https://hr.ethxsoftcon.com'

// Proxies a path to the site so session cookies + CSRF work without CORS. The site's cookies are scoped to its own
// domain and marked Secure (it is HTTPS); they are rewritten so the browser keeps them for http://localhost:5180.
const toBackend = () => ({
  target: BACKEND,
  changeOrigin: true,
  secure: true,
  cookieDomainRewrite: 'localhost',
  configure: (proxy) => {
    proxy.on('proxyRes', (res) => {
      const cookies = res.headers['set-cookie']
      if (cookies) res.headers['set-cookie'] = cookies.map((c) => c.replace(/;\s*Secure/gi, '').replace(/;\s*SameSite=None/gi, '; SameSite=Lax'))
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: { headers: SECURITY_HEADERS },
  server: {
    headers: SECURITY_HEADERS,
    // Fixed port so it never silently jumps to 5174/5175 when something
    // else is already using 5173. If 5180 is busy, Vite will error out
    // instead of switching - close whatever's on it and retry.
    port: 5180,
    strictPort: true,
    proxy: {
      '/api': toBackend(),
      // Uploaded files (policies, letters, bills) are served by ERPNext from /files and /private
      '/files': toBackend(),
      '/private': toBackend(),
      // Server-rendered pages the client reads the CSRF token from (see refreshCsrfToken).
      '/app': toBackend(),
      '/me': toBackend(),
    },
  },
})
