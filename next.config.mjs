/** @type {import('next').NextConfig} */
const nextConfig = {
  // import d'un CV en PDF (1 Mo par défaut ; Vercel refuse au-delà de 4,5 Mo)
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  serverExternalPackages: ["postgres", "@google-cloud/storage", "@google-cloud/bigquery"],
};
export default nextConfig;
