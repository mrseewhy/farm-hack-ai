import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FarmHack AI",
    short_name: "FarmHack AI",
    description: "Get initial AI guidance on crop problems in English, Yoruba, Hausa or Igbo.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#106445",
    icons: [192, 512].map((size) => ({
      src: `/brand/icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
