import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { PERIGEE_API_TARGET = 'http://localhost:3000' } = loadEnv(mode, process.cwd(), 'PERIGEE_')
  return {
    server: { proxy: { '/api': PERIGEE_API_TARGET } },
    preview: { proxy: { '/api': PERIGEE_API_TARGET } },
  }
})
