
/** @type {import('next').NextConfig} */
const nextConfig = {
  // react-pdf / epubjs ship ESM+CJS mixes that need transpiling inside Next.
  transpilePackages: ['react-pdf', 'epubjs'],

  // pdfjs-dist is only used server-side (text extraction).
  experimental: {
    serverComponentsExternalPackages: ['pdfjs-dist'],
  },

  // Ensure the PDF.js worker is included in Vercel serverless functions.
  outputFileTracingIncludes: {
    '/api/*': [
      './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
    ],
  },

  webpack: (config) => {
    // react-pdf pulls `canvas` for Node rendering; the browser never needs it.
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
