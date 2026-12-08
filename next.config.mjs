/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["postgres", "@google-cloud/storage"],
};
export default nextConfig;
