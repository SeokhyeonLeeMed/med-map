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
      borderRadius: { DEFAULT: '0.5rem', sm: '0.3125rem', md: '0.4375rem', lg: '0.75rem', xl: '1rem' },
      boxShadow: {
        sm: '0 1px 2px rgba(20, 40, 34, 0.07)',
        float: '0 1px 2px rgba(20, 40, 34, 0.08), 0 4px 14px rgba(20, 40, 34, 0.09)',
        panel: '0 8px 30px rgba(20, 40, 34, 0.14)',
      },
    },
  },
  plugins: [],
}
