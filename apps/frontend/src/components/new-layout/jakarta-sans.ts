import localFont from 'next/font/local';

// QAI Studio UI font — Manrope (self-hosted OFL variable), matching qai-consulting.com.
// Export name kept as `jakartaSans` so the root layout's body className is unchanged.
export const jakartaSans = localFont({
  src: [
    {
      path: '../../../public/fonts/Manrope-VariableFont_wght.ttf',
      style: 'normal',
      weight: '200 800',
    },
  ],
  display: 'swap',
});
