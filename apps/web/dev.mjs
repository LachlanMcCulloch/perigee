import { spawn } from 'node:child_process'
import { createServer } from 'vite'

process.env.PERIGEE_API_TARGET = 'http://127.0.0.1:4318'
const server = await createServer({
  root: 'apps/web',
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
await server.listen()
const api = spawn(process.execPath, ['--watch', 'apps/server/main.ts'], {
  stdio: 'inherit',
  env: { ...process.env, PERIGEE_API_ONLY: '1' },
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => api.kill('SIGTERM'))
}
api.once('exit', async code => {
  await server.close()
  process.exitCode = code ?? 0
})
console.log('Perigee development at http://localhost:5173/sign-in')
