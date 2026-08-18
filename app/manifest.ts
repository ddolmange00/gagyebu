import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "모니 P",
    short_name: "모니 P",
    description: "Money Private — 개인 사업 자금과 가계를 한곳에서",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f6f3",
    theme_color: "#ff6f3d",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
