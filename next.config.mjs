
/** @type {import('next').NextConfig} */
const nextConfig = {
  // react-pdf / epubjs ship ESM+CJS mixes that need transpiling inside Next.
  transpilePackages: ['react-pdf', 'epubjs'],

  experimental: {
    // Keep pdfjs-dist external on the server.
    serverComponentsExternalPackages: ['pdfjs-dist'],

    // Include the PDF.js worker in the Vercel API function.
    outputFileTracingIncludes: {
      '/api/*': [
        './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      ],
    },
  },

  webpack: (config) => {
    // react-pdf pulls canvas for Node rendering; the browser never needs it.
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
