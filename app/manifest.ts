import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FarmHack AI",
    short_name: "FarmHack AI",
    description: "Ask questions about the health of your crops.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#236b45",
    icons: [192, 512].map((size) => ({
      src: `/brand/icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
