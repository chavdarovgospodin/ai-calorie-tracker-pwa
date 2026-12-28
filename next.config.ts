import type { NextConfig } from 'next';
import withPWAInit from '@ducanh2912/next-pwa';

const withPWA = withPWAInit({
  dest: 'public',
  register: true,
  // skipWaiting / clientsClaim are on by default (workboxOptions) in next-pwa v10.
  disable: process.env.NODE_ENV === 'development',
});

const nextConfig: NextConfig = {
  turbopack: {},
  images: { remotePatterns: [{ protocol: 'https', hostname: '**' }] },
};

export default withPWA(nextConfig);
