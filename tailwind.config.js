/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#14211d', soft: '#3b4a45', mute: '#64736d', faint: '#94a19b' },
        paper: { DEFAULT: '#f5f7f5', raised: '#ffffff', sunk: '#eef1ee' },
        line: { DEFAULT: '#e4e8e4', strong: '#cdd4cf' },
        brand: { DEFAULT: '#1f5f4f', dark: '#164539', soft: '#e6f1ed', tint: '#f2f8f5' },
        hosp: '#1f5f4f',
        school: '#8a5a1f',
        dental: '#2b5d8f',
        dentalSchool: '#5b4a8f',
        alert: '#a8342a',
        // 수련 탭 도표 색. 색 검사기로 확인한 짝(바탕 대비 3:1 이상, 색약 모의 구별 ΔE 8 이상).
        resident: '#0b7a5a',
        intern: '#c2710c',
        up: '#c4402f',
        down: '#2a62a8',
        // 나라별 강조색. 의료 체계 도식에서 나라를 구별한다.
        kr: '#1f5f4f',
        jp: '#b4432f',
        cn: '#b7791f',
        us: '#2b5d8f',
      },
      fontFamily: {
        sans: ['Pretendard Variable', 'Pretendard', '-apple-system', 'Malgun Gothic', 'sans-serif'],
        num: ['Pretendard Variable', 'Pretendard', '-apple-system', 'Malgun Gothic', 'sans-serif'],
      },
      fontSize: { '2xs': ['0.6875rem', '1rem'] },
      // 모서리는 작게: 둥근 카드 느낌 대신 선과 여백으로 나눈다.
      borderRadius: { DEFAULT: '0.375rem', sm: '0.25rem', md: '0.3125rem', lg: '0.4375rem', xl: '0.625rem' },
      boxShadow: {
        sm: '0 1px 2px rgba(20, 40, 34, 0.07)',
        // 지도 위에 뜬 단추·창에만 쓴다. 본문 영역은 그림자 없이 선으로 나눈다.
        float: '0 1px 2px rgba(20, 40, 34, 0.10), 0 2px 8px rgba(20, 40, 34, 0.08)',
        panel: '0 6px 24px rgba(20, 40, 34, 0.14)',
      },
    },
  },
  plugins: [],
}
