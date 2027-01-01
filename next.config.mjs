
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

    // Client router cache for dynamic (force-dynamic) pages. Next.js defaults
    // `dynamic` to 0 — every client-side navigation re-ran the whole server
    // round trip (auth + queries), which read as "navigation is slow". With a
    // 30 s window, revisiting a page (back navigation, sidebar links) paints
    // instantly from the router cache; data freshness on those revisits is
    // bounded by the same 30 s. Fresh data always loads on hard reloads and
    // after 30 s, so progress/status updates still appear.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },

  webpack: (config) => {
    // react-pdf pulls canvas for Node rendering; the browser never needs it.
    config.resolve.alias.canvas = false;
    return config;
  },
};

export default nextConfig;
