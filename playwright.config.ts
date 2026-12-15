import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.MEDMAP_E2E_PORT ?? 5181)

export default defineConfig({
  testDir: './e2e',
  // 개발 서버를 새로 띄운 첫 쪽은 모듈 변환에 40초 넘게 걸린다(2026-12-15 측정 44초). 첫 테스트가 그 시간을 넘지 않게 넉넉히 둔다.
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // 로컬 Chrome 을 쓴다. 별도 브라우저를 내려받지 않아도 된다.
    channel: 'chrome',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
