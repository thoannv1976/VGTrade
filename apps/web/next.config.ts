import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Self-contained server bundle for the Cloud Run container (GĐ 10).
  output: 'standalone',
  // Trace workspace packages from the monorepo root.
  outputFileTracingRoot: path.join(process.cwd(), '../../'),
  poweredByHeader: false,
  turbopack: {
    root: path.join(process.cwd(), '../../'),
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
