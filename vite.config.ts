/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 배포마다 바뀌는 값. 자료(JSON)·경계·로고 주소 뒤에 ?v= 로 붙여, 새 앱이 브라우저에 남은 옛 자료를 쓰지 않게 한다.
// (GitHub Pages 는 모든 파일을 10분 동안 캐시하므로, 이 값이 없으면 새 앱 + 옛 자료가 섞여 로고 주소가 어긋난다.)
const BUILD_ID = (process.env.GITHUB_SHA ?? '').slice(0, 8) || Date.now().toString(36)

// GitHub Pages 의 프로젝트 사이트는 /<repo>/ 아래에 놓이므로 base 를 환경변수로 받는다.
export default defineConfig({
  base: process.env.MEDMAP_BASE ?? '/',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
})
