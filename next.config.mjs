/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["postgres", "@google-cloud/storage", "@google-cloud/bigquery"],
};
export default nextConfig;
