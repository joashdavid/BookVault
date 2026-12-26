/** @type {import('next').NextConfig} */
const nextConfig = {
  // react-pdf / epubjs ship ESM+CJS mixes that need transpiling inside Next.
  transpilePackages: ['react-pdf', 'epubjs'],
  // pdfjs-dist is only used server-side (text extraction) — keep it external
  // so its optional native deps (canvas) are never bundled.
  experimental: {
    serverComponentsExternalPackages: ['pdfjs-dist'],
  },
  webpack: (config) => {
    // react-pdf pulls `canvas` for Node rendering; the browser never needs it.
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
