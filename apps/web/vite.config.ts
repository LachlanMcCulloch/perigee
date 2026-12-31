import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { PERIGEE_API_TARGET = 'http://localhost:3000' } = loadEnv(mode, process.cwd(), 'PERIGEE_')
  return {
    plugins: [react()],
    server: { proxy: { '/api/': PERIGEE_API_TARGET, '/health': PERIGEE_API_TARGET, '/wordnet-license': PERIGEE_API_TARGET } },
    preview: { proxy: { '/api/': PERIGEE_API_TARGET, '/health': PERIGEE_API_TARGET, '/wordnet-license': PERIGEE_API_TARGET } },
  }
})
